// Pure helpers for the voice-message function. They live outside
// netlify/functions/ on purpose: every file in that folder is deployed as its
// own function.

export const MAX_AUDIO_BYTES = 4 * 1024 * 1024; // Netlify's 6 MB body limit shrinks to ~4.5 MB after base64
export const MIN_AUDIO_BYTES = 1024;
export const MAX_FIELDS_BYTES = 64 * 1024; // room for multipart framing and the small text fields
export const MAX_DURATION_SECONDS = 185; // 3 minutes plus slack for client timers

const ALLOWED_ORIGINS = new Set([
  'https://otse.design',
  'https://www.otse.design',
  'https://otse-design.webflow.io',
  'https://otse-design.netlify.app',
]);
// Branch deploys and deploy previews: https://<branch>--otse-design.netlify.app
const PREVIEW_ORIGIN = /^https:\/\/[a-z0-9][a-z0-9-]*--otse-design\.netlify\.app$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value) {
  return typeof value === 'string' && UUID.test(value);
}

/** Returns the origin to echo in CORS headers, or null when the request is not allowed. */
export function resolveAllowedOrigin(origin, requestUrl) {
  if (!origin) return null;
  if (ALLOWED_ORIGINS.has(origin) || PREVIEW_ORIGIN.test(origin)) return origin;
  // Same host as the request itself: local server and tunnels.
  try {
    const parsed = new URL(origin);
    if (parsed.origin === origin && parsed.host === new URL(requestUrl).host) return origin;
  } catch {
    // "null" and other malformed origins fall through
  }
  return null;
}

/** Looks at the real bytes, never at the client's filename or content type. */
export function detectContainer(bytes) {
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return { ext: 'webm', contentType: 'audio/webm' };
  }
  if (bytes.length >= 8 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp') {
    return { ext: 'm4a', contentType: 'audio/mp4' };
  }
  if (bytes.length >= 4 && String.fromCharCode(...bytes.subarray(0, 4)) === 'OggS') {
    return { ext: 'ogg', contentType: 'audio/ogg' };
  }
  return null;
}

const DECLARED_AUDIO_TYPES = new Set([
  'audio/webm', 'video/webm',
  'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'video/mp4',
  'audio/ogg', 'application/ogg',
]);

/** "audio/webm;codecs=opus" -> true. Codec parameters are ignored. */
export function isAllowedDeclaredType(type) {
  return DECLARED_AUDIO_TYPES.has(String(type).split(';')[0].trim().toLowerCase());
}

const CONTROL_CHARS = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;
// Deliberately narrower than RFC 5322: the address ends up in a mailto: link.
const EMAIL = /^[a-z0-9](?:[a-z0-9._+'-]{0,62}[a-z0-9])?@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+(?:[a-z]{2,24}|xn--[a-z0-9-]{2,59})$/;
const TELEGRAM_LINK = /^(?:https?:\/\/)?(?:www\.)?(?:t|telegram)\.me\//i;
const TELEGRAM_USERNAME = /^[A-Za-z][A-Za-z0-9_]{4,31}$/;
const PHONE_CHARS = /^\+?[\d\s\-()]+$/;

/**
 * Accepts an email, a Telegram handle (@name, name, t.me/name) or a phone number.
 * Returns { type, value, href } with a normalised value, or null.
 */
export function parseContact(input) {
  if (typeof input !== 'string') return null;
  const text = input.trim();
  if (!text || text.length > 254 || CONTROL_CHARS.test(text)) return null;

  const email = text.toLowerCase();
  if (email.includes('@') && !email.startsWith('@')) {
    if (!EMAIL.test(email) || email.includes('..')) return null;
    return { type: 'email', value: email, href: `mailto:${email}` };
  }

  if (PHONE_CHARS.test(text)) {
    const digits = text.replace(/\D/g, '');
    const opens = text.split('(').length;
    const closes = text.split(')').length;
    if (digits.length < 9 || digits.length > 15 || opens !== closes) return null;
    const value = (text.startsWith('+') ? '+' : '') + digits;
    return { type: 'phone', value, href: `tel:${value}` };
  }

  const handle = text
    .replace(TELEGRAM_LINK, '')
    .replace(/[?#].*$/, '')
    .replace(/\/$/, '')
    .replace(/^@/, '');
  if (!TELEGRAM_USERNAME.test(handle)) return null;
  const username = handle.toLowerCase();
  return { type: 'telegram', value: `@${username}`, href: `https://t.me/${username}` };
}

export function formatDuration(seconds) {
  const whole = Math.max(0, Math.round(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]
  ));
}

/**
 * Builds the Resend payload. It must stay deterministic (no timestamps):
 * Resend rejects a reused Idempotency-Key that comes with a different payload.
 */
export function buildEmailPayload({ from, to, contact, duration, storeName, key, audio, container }) {
  const length = formatDuration(duration);
  const text = [
    'New voice message from the website.',
    '',
    `Contact: ${contact.value} (${contact.href})`,
    `Duration: ${length}`,
    `Stored in Netlify Blobs: ${storeName} / ${key}`,
    '',
    'The recording is attached.',
  ].join('\n');
  const html = [
    '<p>New voice message from the website.</p>',
    '<p>',
    `Contact: <a href="${escapeHtml(contact.href)}">${escapeHtml(contact.value)}</a><br>`,
    `Duration: ${escapeHtml(length)}<br>`,
    `Stored in Netlify Blobs: ${escapeHtml(storeName)} / ${escapeHtml(key)}`,
    '</p>',
    '<p>The recording is attached.</p>',
  ].join('\n');

  const payload = {
    from,
    to,
    subject: `Voice message from ${contact.value} (${length})`,
    html,
    text,
    attachments: [{
      filename: `voice-message.${container.ext}`,
      content: Buffer.from(audio).toString('base64'),
      content_type: container.contentType,
    }],
  };
  if (contact.type === 'email') payload.reply_to = contact.value;
  return payload;
}
