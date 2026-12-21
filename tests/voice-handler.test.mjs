import { test } from 'node:test';
import assert from 'node:assert/strict';
import { handleVoiceMessage } from '../netlify/lib/voice-handler.mjs';

const ORIGIN = 'https://otse.design';
const URL_ = 'https://otse.design/api/voice-message';
const ID = '3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e';
const FULL_ENV = { RESEND_API_KEY: 're_test', VOICE_EMAIL_FROM: 'Studio <voice@example.com>', VOICE_EMAIL_TO: 'a@example.com, b@example.com' };
const PRODUCTION = { deploy: { context: 'production' } };
const PREVIEW = { deploy: { context: 'deploy-preview' } };

const audioBytes = (head = [0x1a, 0x45, 0xdf, 0xa3], size = 4096) => {
  const bytes = new Uint8Array(size);
  bytes.set(head);
  return bytes;
};

// Serialise the form to plain bytes first. A FormData/Blob-backed Request body
// makes Node's undici throw when the handler stops reading it early.
async function encode(form) {
  const encoded = new Response(form);
  return { bytes: new Uint8Array(await encoded.arrayBuffer()), contentType: encoded.headers.get('content-type') };
}

async function makeRequest({ fields = {}, audio = audioBytes(), audioType = 'audio/webm;codecs=opus', method = 'POST', origin = ORIGIN, headers = {}, raw } = {}) {
  const form = new FormData();
  const all = { contact: '@some_user', duration: '42', id: ID, website: '', ...fields };
  for (const [name, value] of Object.entries(all)) if (value !== undefined) form.set(name, value);
  if (audio) form.set('audio', new Blob([audio], { type: audioType }), 'whatever.exe');
  const init = { method, headers: { ...(origin ? { Origin: origin } : {}) } };
  if (method !== 'GET' && method !== 'HEAD') {
    const { bytes, contentType } = await encode(form);
    init.body = raw ?? bytes;
    init.headers['Content-Type'] = contentType;
  }
  Object.assign(init.headers, headers);
  return new Request(URL_, init);
}

function setup({ env = FULL_ENV, resendStatus = 200, resendThrows = false, storeThrows = false } = {}) {
  const writes = [];
  const emails = [];
  const stores = [];
  return {
    writes, emails, stores,
    deps: {
      env,
      now: () => new Date('2026-01-02T03:04:05.000Z'),
      getStore: ({ name }) => {
        stores.push(name);
        return {
          set: async (key, data, options) => {
            if (storeThrows) throw new Error('boom');
            writes.push({ name, key, size: data.byteLength, options });
          },
        };
      },
      fetch: async (url, init) => {
        if (resendThrows) throw new Error('network');
        emails.push({ url, init, body: JSON.parse(init.body) });
        return new Response(JSON.stringify({ id: 'x' }), { status: resendStatus });
      },
    },
  };
}

async function call(request, context, deps) {
  const response = await handleVoiceMessage(request, context, deps);
  const text = await response.text();
  return { response, body: text ? JSON.parse(text) : null };
}

const quiet = () => {
  const originals = { error: console.error, warn: console.warn };
  const lines = [];
  console.error = (line) => lines.push(line);
  console.warn = (line) => lines.push(line);
  return { lines, restore: () => Object.assign(console, originals) };
};

test('success: stores first, emails with the audio attached', async () => {
  const { deps, writes, emails } = setup();
  const { response, body } = await call(await makeRequest(), PRODUCTION, deps);
  assert.equal(response.status, 200);
  assert.deepEqual(body, { ok: true, emailed: true });
  assert.equal(response.headers.get('access-control-allow-origin'), ORIGIN);
  assert.equal(response.headers.get('vary'), 'Origin');

  assert.equal(writes.length, 1);
  assert.equal(writes[0].name, 'voice-messages');
  assert.equal(writes[0].key, `${ID}.webm`);
  assert.deepEqual(writes[0].options.metadata, {
    contact: '@some_user', duration: 42, contentType: 'audio/webm', createdAt: '2026-01-02T03:04:05.000Z',
  });

  assert.equal(emails.length, 1);
  const { url, init, body: payload } = emails[0];
  assert.equal(url, 'https://api.resend.com/emails');
  assert.equal(init.headers.Authorization, 'Bearer re_test');
  assert.match(init.headers['Idempotency-Key'], /^voice-3f2b8c1e-[0-9a-f-]+-[0-9a-f]{32}$/);
  assert.ok(init.signal, 'request has a timeout signal');
  assert.deepEqual(payload.to, ['a@example.com', 'b@example.com']);
  assert.equal(payload.subject, 'Voice message from @some_user (0:42)');
  assert.equal(payload.attachments[0].filename, 'voice-message.webm');
  assert.equal(payload.attachments[0].content_type, 'audio/webm');
  assert.equal(Buffer.from(payload.attachments[0].content, 'base64').length, 4096);
  assert.equal('reply_to' in payload, false);
});

test('retry with the same id overwrites the blob and reuses the idempotency key', async () => {
  const first = setup();
  const second = setup();
  await call(await makeRequest(), PRODUCTION, first.deps);
  await call(await makeRequest(), PRODUCTION, second.deps);
  assert.equal(first.writes[0].key, second.writes[0].key);
  assert.equal(first.emails[0].init.headers['Idempotency-Key'], second.emails[0].init.headers['Idempotency-Key']);
});

test('mp4 is attached as .m4a and an email contact becomes reply_to', async () => {
  const { deps, writes, emails } = setup();
  const mp4 = audioBytes([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70]);
  const { body } = await call(await makeRequest({ audio: mp4, audioType: 'audio/mp4', fields: { contact: 'Me@Example.com' } }), PRODUCTION, deps);
  assert.equal(body.ok, true);
  assert.equal(writes[0].key, `${ID}.m4a`);
  assert.equal(emails[0].body.attachments[0].filename, 'voice-message.m4a');
  assert.equal(emails[0].body.attachments[0].content_type, 'audio/mp4');
  assert.equal(emails[0].body.reply_to, 'me@example.com');
});

test('the container comes from the bytes, not from the declared type', async () => {
  const { deps, writes } = setup();
  const ogg = audioBytes([0x4f, 0x67, 0x67, 0x53]);
  await call(await makeRequest({ audio: ogg, audioType: 'audio/webm' }), PRODUCTION, deps);
  assert.equal(writes[0].key, `${ID}.ogg`);
});

test('non-production contexts use the test store', async () => {
  for (const context of [PREVIEW, { deploy: { context: 'dev' } }, {}, undefined]) {
    const { deps, stores } = setup();
    await call(await makeRequest(), context, deps);
    assert.deepEqual(stores, ['voice-messages-test']);
  }
});

test('honeypot: looks successful, does nothing', async () => {
  const { deps, writes, emails } = setup();
  const { response, body } = await call(await makeRequest({ fields: { website: 'http://spam.example' } }), PRODUCTION, deps);
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(writes.length + emails.length, 0);
});

test('origin: missing and foreign origins are rejected before any work', async () => {
  for (const origin of [null, 'https://evil.com', 'null']) {
    const { deps, writes } = setup();
    const { response, body } = await call(await makeRequest({ origin }), PRODUCTION, deps);
    assert.equal(response.status, 403);
    assert.deepEqual(body, { ok: false, error: 'forbidden_origin' });
    assert.equal(response.headers.get('access-control-allow-origin'), null);
    assert.equal(writes.length, 0);
  }
});

test('origin: same host as the request is allowed', async () => {
  const { deps } = setup({ env: {} });
  const request = new Request('http://localhost:8888/api/voice-message', {
    method: 'POST', headers: { Origin: 'http://localhost:8888' }, body: (() => {
      const form = new FormData();
      form.set('contact', '@some_user'); form.set('duration', '5'); form.set('id', ID); form.set('website', '');
      form.set('audio', new Blob([audioBytes()], { type: 'audio/webm' }), 'a.webm');
      return form;
    })(),
  });
  const { response } = await call(request, { deploy: { context: 'dev' } }, deps);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('access-control-allow-origin'), 'http://localhost:8888');
});

test('OPTIONS preflight and wrong methods', async () => {
  const { deps } = setup();
  const preflight = await call(await makeRequest({ method: 'OPTIONS' }), PRODUCTION, deps);
  assert.equal(preflight.response.status, 204);
  assert.equal(preflight.response.headers.get('access-control-allow-origin'), ORIGIN);
  assert.match(preflight.response.headers.get('access-control-allow-methods'), /POST/);
  assert.equal(preflight.response.headers.get('vary'), 'Origin');

  const foreign = await call(await makeRequest({ method: 'OPTIONS', origin: 'https://evil.com' }), PRODUCTION, deps);
  assert.equal(foreign.response.status, 403);

  for (const method of ['GET', 'PUT', 'DELETE']) {
    const { response, body } = await call(await makeRequest({ method }), PRODUCTION, deps);
    assert.equal(response.status, 405, method);
    assert.deepEqual(body, { ok: false, error: 'method_not_allowed' });
    assert.match(response.headers.get('allow'), /POST/);
  }
});

test('invalid_request: bad body, id, duration, missing audio', async () => {
  const cases = [
    { raw: '{"json":true}', headers: { 'Content-Type': 'application/json' }, audio: null },
    { raw: 'garbage', headers: { 'Content-Type': 'multipart/form-data; boundary=x' }, audio: null },
    { fields: { id: 'not-a-uuid' } },
    { fields: { id: undefined } },
    { fields: { duration: 'abc' } },
    { fields: { duration: '-5' } },
    { fields: { duration: '186' } },
    { fields: { duration: undefined } },
    { audio: null },
  ];
  for (const options of cases) {
    const { deps, writes } = setup();
    const { response, body } = await call(await makeRequest(options), PRODUCTION, deps);
    assert.equal(response.status, 400, JSON.stringify(options));
    assert.deepEqual(body, { ok: false, error: 'invalid_request' });
    assert.equal(writes.length, 0);
  }
});

test('duration accepts the 3 minute limit', async () => {
  const { deps } = setup();
  const { response } = await call(await makeRequest({ fields: { duration: '180.4' } }), PRODUCTION, deps);
  assert.equal(response.status, 200);
});

test('invalid_contact: 422 and nothing stored', async () => {
  for (const contact of ['', 'hello world', 'a@b', '@abc', '12345']) {
    const { deps, writes } = setup();
    const { response, body } = await call(await makeRequest({ fields: { contact } }), PRODUCTION, deps);
    assert.equal(response.status, 422, contact);
    assert.deepEqual(body, { ok: false, error: 'invalid_contact' });
    assert.equal(writes.length, 0);
  }
});

test('invalid_audio: wrong magic bytes, wrong declared type, tiny file', async () => {
  const cases = [
    { audio: audioBytes([0x52, 0x49, 0x46, 0x46]) },
    { audio: audioBytes([0x4d, 0x5a, 0x90, 0x00]), audioType: 'audio/webm' },
    { audioType: 'text/html' },
    { audioType: '' },
    { audio: audioBytes([0x1a, 0x45, 0xdf, 0xa3], 100) },
  ];
  for (const options of cases) {
    const { deps, writes } = setup();
    const { response, body } = await call(await makeRequest(options), PRODUCTION, deps);
    assert.equal(response.status, 415, JSON.stringify(Object.keys(options)));
    assert.deepEqual(body, { ok: false, error: 'invalid_audio' });
    assert.equal(writes.length, 0);
  }
});

test('too_large: by Content-Length without reading, and by real size', async () => {
  const { deps, writes } = setup();
  const declared = await makeRequest({ headers: { 'Content-Length': String(10 * 1024 * 1024) } });
  const first = await call(declared, PRODUCTION, deps);
  assert.equal(first.response.status, 413);
  assert.deepEqual(first.body, { ok: false, error: 'too_large' });

  const big = await makeRequest({ audio: audioBytes([0x1a, 0x45, 0xdf, 0xa3], 4 * 1024 * 1024 + 1) });
  const second = await call(big, PRODUCTION, deps);
  assert.equal(second.response.status, 413);

  const huge = await makeRequest({ audio: audioBytes([0x1a, 0x45, 0xdf, 0xa3], 5 * 1024 * 1024) });
  const third = await call(huge, PRODUCTION, deps);
  assert.equal(third.response.status, 413);
  assert.equal(writes.length, 0);

  const exact = await makeRequest({ audio: audioBytes([0x1a, 0x45, 0xdf, 0xa3], 4 * 1024 * 1024) });
  assert.equal((await call(exact, PRODUCTION, deps)).response.status, 200);
});

test('not_configured: production stores, logs and answers 503', async () => {
  const logs = quiet();
  try {
    for (const env of [{}, { RESEND_API_KEY: 'k', VOICE_EMAIL_FROM: 'f@example.com' }, { ...FULL_ENV, VOICE_EMAIL_TO: ' , ' }]) {
      const { deps, writes, emails } = setup({ env });
      const { response, body } = await call(await makeRequest(), PRODUCTION, deps);
      assert.equal(response.status, 503);
      assert.deepEqual(body, { ok: false, error: 'not_configured' });
      assert.equal(writes.length, 1, 'the lead is still stored');
      assert.equal(emails.length, 0);
    }
    assert.ok(logs.lines.some((line) => /not configured/i.test(line)));
  } finally {
    logs.restore();
  }
});

test('outside production, missing env still answers 200 with emailed:false', async () => {
  const logs = quiet();
  try {
    const { deps, writes, emails } = setup({ env: {} });
    const { response, body } = await call(await makeRequest(), PREVIEW, deps);
    assert.equal(response.status, 200);
    assert.deepEqual(body, { ok: true, emailed: false });
    assert.equal(writes[0].name, 'voice-messages-test');
    assert.equal(emails.length, 0);
  } finally {
    logs.restore();
  }
});

test('storage_failed: 502 and no email is sent', async () => {
  const logs = quiet();
  try {
    const { deps, emails } = setup({ storeThrows: true });
    const { response, body } = await call(await makeRequest(), PRODUCTION, deps);
    assert.equal(response.status, 502);
    assert.deepEqual(body, { ok: false, error: 'storage_failed' });
    assert.equal(emails.length, 0);
  } finally {
    logs.restore();
  }
});

test('email_failed: Resend error or network failure gives 502, the blob is kept', async () => {
  const logs = quiet();
  try {
    for (const options of [{ resendStatus: 422 }, { resendStatus: 500 }, { resendStatus: 429 }, { resendThrows: true }]) {
      const { deps, writes } = setup(options);
      const { response, body } = await call(await makeRequest(), PRODUCTION, deps);
      assert.equal(response.status, 502, JSON.stringify(options));
      assert.deepEqual(body, { ok: false, error: 'email_failed' });
      assert.equal(writes.length, 1);
    }
  } finally {
    logs.restore();
  }
});

test('logs never contain the contact, the key or the audio', async () => {
  const logs = quiet();
  try {
    const secret = 'secret.person@example.com';
    for (const options of [{ env: {} }, { storeThrows: true }, { resendStatus: 500 }, { resendThrows: true }]) {
      const { deps } = setup(options);
      await call(await makeRequest({ fields: { contact: secret } }), PRODUCTION, deps);
    }
    const everything = logs.lines.join('\n');
    assert.ok(everything.length > 0);
    assert.doesNotMatch(everything, /secret\.person|3f2b8c1e|webm/);
  } finally {
    logs.restore();
  }
});

test('error responses carry no internals', async () => {
  const { deps } = setup({ storeThrows: true });
  const logs = quiet();
  try {
    const { response, body } = await call(await makeRequest(), PRODUCTION, deps);
    assert.deepEqual(Object.keys(body).sort(), ['error', 'ok']);
    assert.equal(response.headers.get('content-type'), 'application/json; charset=utf-8');
  } finally {
    logs.restore();
  }
});
