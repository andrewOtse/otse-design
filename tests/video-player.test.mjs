import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeVideoUrl, formatTime, waveHeights, isTestHost, TEST_VIDEO_URL, volumeLevel, volumeAtPosition, steppedVolume,
} from '../video-player.js';

test('normalizeVideoUrl: direct https links stay as they are', () => {
  assert.equal(normalizeVideoUrl('https://cdn.example.com/video/clip.mp4'), 'https://cdn.example.com/video/clip.mp4');
  assert.equal(normalizeVideoUrl('  https://cdn.example.com/a b.mp4?x=1#t=5 '), 'https://cdn.example.com/a%20b.mp4?x=1#t=5');
});

test('normalizeVideoUrl: current Dropbox share links keep rlkey and go to the direct host', () => {
  assert.equal(
    normalizeVideoUrl('https://www.dropbox.com/scl/fi/abc123xyz/studio-visit.mp4?rlkey=k3y456&dl=0'),
    'https://dl.dropboxusercontent.com/scl/fi/abc123xyz/studio-visit.mp4?rlkey=k3y456',
  );
  assert.equal(
    normalizeVideoUrl('https://www.dropbox.com/scl/fi/abc123xyz/studio-visit.mp4?rlkey=k3y456&st=ab12cd&dl=1'),
    'https://dl.dropboxusercontent.com/scl/fi/abc123xyz/studio-visit.mp4?rlkey=k3y456&st=ab12cd',
  );
  assert.equal(
    normalizeVideoUrl('https://dropbox.com/scl/fi/abc123xyz/clip.mp4?dl=0&rlkey=k3y456&raw=1'),
    'https://dl.dropboxusercontent.com/scl/fi/abc123xyz/clip.mp4?rlkey=k3y456',
  );
  assert.equal(
    normalizeVideoUrl('https://WWW.DROPBOX.COM/scl/fi/abc/clip.mp4?rlkey=k#preview'),
    'https://dl.dropboxusercontent.com/scl/fi/abc/clip.mp4?rlkey=k',
  );
});

test('normalizeVideoUrl: old Dropbox share links', () => {
  assert.equal(
    normalizeVideoUrl('https://www.dropbox.com/s/abc123xyz/clip.mp4?dl=0'),
    'https://dl.dropboxusercontent.com/s/abc123xyz/clip.mp4',
  );
  assert.equal(
    normalizeVideoUrl('https://dl.dropboxusercontent.com/s/abc123xyz/clip.mp4?dl=0'),
    'https://dl.dropboxusercontent.com/s/abc123xyz/clip.mp4',
  );
});

test('normalizeVideoUrl: Dropbox folders and pages cannot play', () => {
  for (const link of [
    'https://www.dropbox.com/sh/abc123/AAAbbb?dl=0',
    'https://www.dropbox.com/scl/fo/abc123/xyz?rlkey=k&dl=0',
    'https://www.dropbox.com/home',
    'https://www.dropbox.com/scl/fi/abc123',
  ]) {
    assert.equal(normalizeVideoUrl(link), null, link);
  }
});

test('normalizeVideoUrl: rejects empty and non-https values', () => {
  for (const value of [undefined, null, '', '   ', 'http://example.com/clip.mp4', 'javascript:alert(1)', 'JaVaScRiPt:alert(1)',
    'data:video/mp4;base64,AAAA', 'blob:https://example.com/123', 'ftp://example.com/clip.mp4', '//example.com/clip.mp4',
    'clip.mp4', '/videos/clip.mp4', 'https://user:pass@example.com/clip.mp4', 'http://www.dropbox.com/s/abc/clip.mp4?dl=0']) {
    assert.equal(normalizeVideoUrl(value), null, String(value));
  }
});

test('formatTime', () => {
  assert.equal(formatTime(0), '0:00');
  assert.equal(formatTime(40.9), '0:40');
  assert.equal(formatTime(100), '1:40');
  assert.equal(formatTime(3725), '1:02:05');
  assert.equal(formatTime(NaN), '0:00');
  assert.equal(formatTime(Infinity), '0:00');
  assert.equal(formatTime(-3), '0:00');
});

test('waveHeights: stable, in range, depends on the seed', () => {
  const first = waveHeights(300, 'https://example.com/a.mp4');
  assert.equal(first.length, 300);
  assert.deepEqual(first, waveHeights(300, 'https://example.com/a.mp4'));
  assert.notDeepEqual(first, waveHeights(300, 'https://example.com/b.mp4'));
  assert.ok(first.every((height) => height >= 0.1 && height <= 1));
});

test('isTestHost: staging, this project\'s Netlify previews and branch deploys, localhost', () => {
  for (const host of ['otse-design.webflow.io', 'OTSE-DESIGN.WEBFLOW.IO', 'deploy-preview-4--otse-design.netlify.app',
    'updates-2-0--otse-design.netlify.app', 'localhost', '127.0.0.1', '[::1]']) {
    assert.equal(isTestHost(host), true, host);
  }
});

test('isTestHost: production and look-alike hosts are not test hosts', () => {
  for (const host of [undefined, null, '', 'otse.design', 'www.otse.design', 'otse-design.netlify.app',
    'otsedesign.netlify.app', 'deploy-preview-4--otsedesign.netlify.app', 'evilwebflow.io', 'webflow.io',
    'a.b.webflow.io', 'otse-design.webflow.io.evil.com', 'otse-design.netlify.app.evil.com',
    'deploy-preview-4--otse-design.netlify.app.evil.com', 'evil.com/otse-design.webflow.io', 'x--otse-design.netlify.app:8888',
    'localhost.evil.com', '127.0.0.1.nip.io', 'otse-design.webflow.io.', ' localhost']) {
    assert.equal(isTestHost(host), false, String(host));
  }
});

test('TEST_VIDEO_URL is a direct https link the player accepts', () => {
  assert.equal(normalizeVideoUrl(TEST_VIDEO_URL), TEST_VIDEO_URL);
});

test('volumeLevel: the volume heard, 0 while muted (iOS: 1 or 0)', () => {
  assert.equal(volumeLevel(0.5, false), 0.5);
  assert.equal(volumeLevel(1, false), 1);
  assert.equal(volumeLevel(0, false), 0);
  assert.equal(volumeLevel(0.7, true), 0);
  assert.equal(volumeLevel(1, true), 0);
  assert.equal(volumeLevel(1.5, false), 1);
  assert.equal(volumeLevel(-0.2, false), 0);
  assert.equal(volumeLevel(NaN, false), 0);
  assert.equal(volumeLevel(undefined, false), 0);
});

test('volumeAtPosition: position across the chip, clamped, rounded to 1%', () => {
  assert.equal(volumeAtPosition(100, 100, 200), 0);
  assert.equal(volumeAtPosition(300, 100, 200), 1);
  assert.equal(volumeAtPosition(166, 100, 200), 0.33);
  assert.equal(volumeAtPosition(50, 100, 200), 0);
  assert.equal(volumeAtPosition(900, 100, 200), 1);
  assert.equal(volumeAtPosition(150, 100, 0), 0);
  assert.equal(volumeAtPosition(150, 100, NaN), 0);
});

test('steppedVolume: exactly one step from any level, clamped, no drift', () => {
  assert.equal(steppedVolume(0.45, -0.1), 0.35);
  assert.equal(steppedVolume(0.45, 0.1), 0.55);
  assert.equal(steppedVolume(0.25, 0.1), 0.35);
  assert.equal(steppedVolume(0.25, -0.1), 0.15);
  assert.equal(steppedVolume(0.33, 0.1), 0.43);
  assert.equal(steppedVolume(0.33, -0.1), 0.23);
  assert.equal(steppedVolume(0.67, 0.1), 0.77);
  assert.equal(steppedVolume(0.67, -0.1), 0.57);
  assert.equal(steppedVolume(0.7, 0.1), 0.8);
  assert.equal(steppedVolume(0.95, 0.1), 1);
  assert.equal(steppedVolume(0.05, -0.1), 0);
  assert.equal(steppedVolume(1, 0.1), 1);
  assert.equal(steppedVolume(0, -0.1), 0);
  assert.equal(steppedVolume(NaN, 0.1), 0.1);
  let level = 0;
  for (let i = 0; i < 10; i += 1) level = steppedVolume(level, 0.1);
  assert.equal(level, 1);
  for (let i = 0; i < 3; i += 1) level = steppedVolume(level, -0.1);
  assert.equal(level, 0.7);
});
