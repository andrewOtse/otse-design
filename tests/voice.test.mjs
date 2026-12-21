import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  parseContact, resolveAllowedOrigin, detectContainer, isAllowedDeclaredType, formatDuration, escapeHtml,
  buildEmailPayload,
} from '../netlify/lib/voice.mjs';

test('parseContact: emails', () => {
  assert.deepEqual(parseContact('  Name@Example.COM '), { type: 'email', value: 'name@example.com', href: 'mailto:name@example.com' });
  assert.equal(parseContact('first.last+tag@sub.example.co.uk').type, 'email');
  for (const bad of ['a@b', '@b.com', 'a@@b.com', 'a b@example.com', 'a..b@example.com', '.a@example.com',
    'a@example.c', 'a@-example.com', 'a?bcc=x@example.com', 'a%0d@example.com', '<a@example.com>']) {
    assert.equal(parseContact(bad), null, bad);
  }
});

test('parseContact: telegram handles and links', () => {
  const expected = { type: 'telegram', value: '@some_user1', href: 'https://t.me/some_user1' };
  for (const input of ['@some_user1', 'some_user1', '@Some_User1', 'https://t.me/some_user1', 'http://t.me/some_user1/',
    't.me/some_user1', 'https://telegram.me/some_user1?start=x', 'https://www.t.me/Some_User1#top']) {
    assert.deepEqual(parseContact(input), expected, input);
  }
  for (const bad of ['@abcd', '@1abcde', '@_abcde', '@ab-cde', `@a${'b'.repeat(32)}`, 'https://t.me/joinchat/AAAA',
    'https://t.me/+abcdefghij', 'https://t.me/', 'https://evil.com/some_user1', 'some user']) {
    assert.equal(parseContact(bad), null, bad);
  }
  assert.equal(parseContact(`@a${'b'.repeat(31)}`).type, 'telegram'); // 32 characters
  assert.equal(parseContact('@abcde').type, 'telegram'); // 5 characters
});

test('parseContact: phone numbers', () => {
  assert.deepEqual(parseContact('+380 (50) 123-45-67'), { type: 'phone', value: '+380501234567', href: 'tel:+380501234567' });
  assert.equal(parseContact('050 123 45 67').value, '0501234567');
  assert.equal(parseContact('+123456789').type, 'phone'); // 9 digits
  assert.equal(parseContact('+123456789012345').type, 'phone'); // 15 digits
  for (const bad of ['+12345678', '+1234567890123456', '12+3456789', '++380501234567', '(050 1234567', '+380-abc-1234567']) {
    assert.equal(parseContact(bad), null, bad);
  }
});

test('parseContact: rejects empty, long, non-string and control characters', () => {
  for (const bad of ['', '   ', undefined, null, 42, {}, 'a@b.com\u0007', '@user\u0000name', 'a\u202e@example.com', 'x'.repeat(255)]) {
    assert.equal(parseContact(bad), null, String(bad));
  }
  assert.equal(parseContact(`${'a'.repeat(250)}@b.com`), null); // local part too long, total > 254
});

test('resolveAllowedOrigin: static list, previews, same host', () => {
  const url = 'https://otse.design/api/voice-message';
  for (const origin of ['https://otse.design', 'https://www.otse.design', 'https://otse-design.webflow.io',
    'https://otse-design.netlify.app', 'https://feat-voice--otse-design.netlify.app',
    'https://deploy-preview-12--otse-design.netlify.app']) {
    assert.equal(resolveAllowedOrigin(origin, url), origin, origin);
  }
  for (const origin of [null, '', 'null', 'https://otse.design.evil.com', 'https://evil.com',
    'https://evil.com/https://otse.design', 'https://otse.design:444', 'https://x--otse-design.netlify.app.evil.com',
    'https://--otse-design.netlify.app', 'https://a.b--otse-design.netlify.app', 'https://evil-otse-design.netlify.app',
    'http://x--otse-design.netlify.app', 'https://x--otse-design.netlify.app/', 'https://x--otse-design.netlify.app:8888']) {
    assert.equal(resolveAllowedOrigin(origin, url), null, String(origin));
  }
  assert.equal(resolveAllowedOrigin('http://localhost:8888', 'http://localhost:8888/api/voice-message'), 'http://localhost:8888');
  assert.equal(resolveAllowedOrigin('https://abc.netlify.live', 'https://abc.netlify.live/api/voice-message'), 'https://abc.netlify.live');
  assert.equal(resolveAllowedOrigin('http://localhost:3000', 'http://localhost:8888/api/voice-message'), null);
});

test('detectContainer: magic bytes decide, not names', () => {
  const pad = (head) => Uint8Array.from([...head, ...new Array(64).fill(0)]);
  assert.deepEqual(detectContainer(pad([0x1a, 0x45, 0xdf, 0xa3])), { ext: 'webm', contentType: 'audio/webm' });
  assert.deepEqual(detectContainer(pad([0, 0, 0, 0x20, 0x66, 0x74, 0x79, 0x70])), { ext: 'm4a', contentType: 'audio/mp4' });
  assert.deepEqual(detectContainer(pad([0x4f, 0x67, 0x67, 0x53])), { ext: 'ogg', contentType: 'audio/ogg' });
  assert.equal(detectContainer(pad([0x52, 0x49, 0x46, 0x46])), null); // RIFF/WAV
  assert.equal(detectContainer(pad([0x4d, 0x5a])), null); // executable
  assert.equal(detectContainer(new Uint8Array([0x1a, 0x45])), null);
  assert.equal(detectContainer(new Uint8Array(0)), null);
  assert.equal(detectContainer(Uint8Array.from([0x66, 0x74, 0x79, 0x70, 0, 0, 0, 0])), null); // ftyp at offset 0, not 4
});

test('isAllowedDeclaredType ignores codec parameters and case', () => {
  assert.equal(isAllowedDeclaredType('audio/webm;codecs=opus'), true);
  assert.equal(isAllowedDeclaredType('Audio/MP4; codecs="mp4a.40.2"'), true);
  assert.equal(isAllowedDeclaredType('audio/ogg;codecs=opus'), true);
  assert.equal(isAllowedDeclaredType('text/html'), false);
  assert.equal(isAllowedDeclaredType(''), false);
  assert.equal(isAllowedDeclaredType('audio/wav'), false);
});

test('formatDuration and escapeHtml', () => {
  assert.equal(formatDuration(42), '0:42');
  assert.equal(formatDuration(180), '3:00');
  assert.equal(formatDuration(59.6), '1:00');
  assert.equal(escapeHtml(`<a href="x">'&`), '&lt;a href=&quot;x&quot;&gt;&#39;&amp;');
});

test('buildEmailPayload: deterministic, escaped, reply_to only for email', () => {
  const base = {
    from: 'Studio <voice@example.com>', to: ['me@example.com'], duration: 42, storeName: 'voice-messages',
    key: 'id.m4a', audio: new Uint8Array([1, 2, 3]), container: { ext: 'm4a', contentType: 'audio/mp4' },
  };
  const email = buildEmailPayload({ ...base, contact: parseContact('visitor@example.com') });
  assert.equal(email.subject, 'Voice message from visitor@example.com (0:42)');
  assert.equal(email.reply_to, 'visitor@example.com');
  assert.match(email.html, /<a href="mailto:visitor@example.com">visitor@example.com<\/a>/);
  assert.deepEqual(email.attachments, [{ filename: 'voice-message.m4a', content: 'AQID', content_type: 'audio/mp4' }]);
  assert.deepEqual(email, buildEmailPayload({ ...base, contact: parseContact('visitor@example.com') }));

  const telegram = buildEmailPayload({ ...base, contact: parseContact('@some_user') });
  assert.equal('reply_to' in telegram, false);
  assert.match(telegram.html, /href="https:\/\/t\.me\/some_user"/);

  const hostile = buildEmailPayload({ ...base, key: '"><script>', contact: parseContact("o'brien@example.com") });
  assert.doesNotMatch(hostile.html, /<script>/);
  assert.match(hostile.html, /o&#39;brien@example\.com/);
});
