import { createHash } from 'node:crypto';
import {
  MAX_AUDIO_BYTES, MIN_AUDIO_BYTES, MAX_FIELDS_BYTES, MAX_DURATION_SECONDS,
  resolveAllowedOrigin, detectContainer, isAllowedDeclaredType, isUuid,
  parseContact, buildEmailPayload,
} from './voice.mjs';

const MAX_BODY_BYTES = MAX_AUDIO_BYTES + MAX_FIELDS_BYTES;
const RESEND_TIMEOUT_MS = 15000;
const DEFAULT_RESEND_URL = 'https://api.resend.com/emails';

const ERRORS = {
  method_not_allowed: 405,
  forbidden_origin: 403,
  invalid_request: 400,
  invalid_contact: 422,
  invalid_audio: 415,
  too_large: 413,
  not_configured: 503,
  storage_failed: 502,
  email_failed: 502,
  server_error: 500,
};

// Never put the contact, the audio or the storage key in a log line.
const log = (level, message) => console[level](`[voice-message] ${message}`);

class HttpError extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...headers,
    },
  });
}

/** Reads the body but gives up as soon as it exceeds the limit, even without Content-Length. */
async function readBody(req, limit) {
  if (!req.body) throw new HttpError('invalid_request');
  const chunks = [];
  let received = 0;
  for await (const chunk of req.body) {
    received += chunk.length;
    if (received > limit) throw new HttpError('too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function parseForm(req) {
  const contentType = req.headers.get('content-type') || '';
  if (!/^multipart\/form-data\s*;/i.test(contentType)) throw new HttpError('invalid_request');

  const declaredLength = req.headers.get('content-length');
  if (declaredLength !== null && Number(declaredLength) > MAX_BODY_BYTES) throw new HttpError('too_large');

  const body = await readBody(req, MAX_BODY_BYTES);
  try {
    return await new Response(body, { headers: { 'Content-Type': contentType } }).formData();
  } catch {
    throw new HttpError('invalid_request');
  }
}

function readStrictNumber(value) {
  return typeof value === 'string' && /^\d{1,6}(\.\d{1,6})?$/.test(value.trim()) ? Number(value) : NaN;
}

async function sendEmail({ env, payload, idempotencyKey, fetchImpl }) {
  const response = await fetchImpl(env.RESEND_API_URL || DEFAULT_RESEND_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.RESEND_API_KEY}`,
      'Content-Type': 'application/json',
      'Idempotency-Key': idempotencyKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(RESEND_TIMEOUT_MS),
  });
  if (response.ok) return;

  // Resend's error "name" is a safe code; its "message" may echo the visitor's address.
  const details = await response.json().catch(() => ({}));
  log('error', `Resend rejected the email: HTTP ${response.status} ${String(details?.name || '').slice(0, 60)}`);
  throw new HttpError('email_failed');
}

/**
 * deps: { getStore, fetch, env, now } so tests can fake Blobs and the network.
 */
export async function handleVoiceMessage(req, context, deps) {
  const { getStore, env, now = () => new Date() } = deps;
  const fetchImpl = deps.fetch;

  const allowedOrigin = resolveAllowedOrigin(req.headers.get('origin'), req.url);
  const cors = allowedOrigin
    ? {
        'Access-Control-Allow-Origin': allowedOrigin,
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type',
        'Access-Control-Max-Age': '86400',
        Vary: 'Origin',
      }
    : { Vary: 'Origin' };
  const fail = (code) => json(ERRORS[code], { ok: false, error: code }, cors);

  try {
    if (req.method === 'OPTIONS') {
      if (!allowedOrigin) return fail('forbidden_origin');
      return new Response(null, { status: 204, headers: cors });
    }
    if (req.method !== 'POST') {
      return json(405, { ok: false, error: 'method_not_allowed' }, { ...cors, Allow: 'POST, OPTIONS' });
    }
    if (!allowedOrigin) return fail('forbidden_origin');

    const form = await parseForm(req);

    // Honeypot: look successful so bots do not adapt.
    const honeypot = form.get('website');
    if (honeypot !== null && String(honeypot).trim() !== '') {
      return json(200, { ok: true, emailed: true }, cors);
    }

    const id = form.get('id');
    const duration = readStrictNumber(form.get('duration'));
    const audio = form.get('audio');
    if (!isUuid(id) || !(duration <= MAX_DURATION_SECONDS) || !audio || typeof audio === 'string') {
      throw new HttpError('invalid_request');
    }

    const contact = parseContact(form.get('contact'));
    if (!contact) throw new HttpError('invalid_contact');

    if (audio.size > MAX_AUDIO_BYTES) throw new HttpError('too_large');
    if (audio.size < MIN_AUDIO_BYTES || !isAllowedDeclaredType(audio.type)) throw new HttpError('invalid_audio');
    const buffer = await audio.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    const container = detectContainer(bytes);
    if (!container) throw new HttpError('invalid_audio');

    // Tests and previews must never mix with real leads.
    const deployContext = context?.deploy?.context ?? env.CONTEXT;
    const isProduction = deployContext === 'production';
    const storeName = isProduction ? 'voice-messages' : 'voice-messages-test';
    const key = `${id.toLowerCase()}.${container.ext}`;

    // Store first: a lead must survive an email outage or missing configuration.
    try {
      await getStore({ name: storeName }).set(key, buffer, {
        metadata: {
          contact: contact.value,
          duration: Math.round(duration),
          contentType: container.contentType,
          createdAt: now().toISOString(),
        },
      });
    } catch (error) {
      log('error', `Blobs write failed: ${error?.name || 'Error'}`);
      throw new HttpError('storage_failed');
    }

    const recipients = (env.VOICE_EMAIL_TO || '').split(',').map((address) => address.trim()).filter(Boolean);
    if (!env.RESEND_API_KEY || !env.VOICE_EMAIL_FROM || recipients.length === 0) {
      if (isProduction) {
        log('error', 'Email is not configured (RESEND_API_KEY, VOICE_EMAIL_FROM, VOICE_EMAIL_TO). A recording was stored but not emailed.');
        throw new HttpError('not_configured');
      }
      log('warn', 'Email is not configured; the recording was stored only.');
      return json(200, { ok: true, emailed: false }, cors);
    }

    const payload = buildEmailPayload({
      from: env.VOICE_EMAIL_FROM,
      to: recipients,
      contact,
      duration,
      storeName,
      key,
      audio: bytes,
      container,
    });
    // The same payload gives the same key, so a retry cannot send a second email.
    // Hashing the whole payload also avoids Resend's "same key, different payload" error.
    const payloadHash = createHash('sha256').update(JSON.stringify(payload)).digest('hex').slice(0, 32);
    try {
      await sendEmail({ env, payload, idempotencyKey: `voice-${id.toLowerCase()}-${payloadHash}`, fetchImpl });
    } catch (error) {
      if (error instanceof HttpError) throw error;
      log('error', `Resend request failed: ${error?.name || 'Error'}`);
      throw new HttpError('email_failed');
    }
    return json(200, { ok: true, emailed: true }, cors);
  } catch (error) {
    if (error instanceof HttpError) return fail(error.code);
    log('error', `Unexpected failure: ${error?.name || 'Error'}`);
    return fail('server_error');
  }
}
