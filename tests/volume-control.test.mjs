import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as shared from '../volume-control.js';
import * as videoPlayer from '../video-player.js';

test('volume-control: the video player re-exports the shared helpers unchanged', () => {
  for (const name of ['volumeLevel', 'volumeAtPosition', 'steppedVolume']) {
    assert.equal(videoPlayer[name], shared[name], name);
  }
  assert.equal(shared.VOLUME_STEP, 0.1);
});

test('volume-control: canChangeVolume tells a read-only volume (iOS) from a working one', () => {
  const working = { volume: 1 };
  assert.equal(shared.canChangeVolume(working), true);
  assert.equal(working.volume, 1, 'restores the volume it tried');

  const readOnly = { get volume() { return 1; }, set volume(value) { /* iOS ignores it */ } };
  assert.equal(shared.canChangeVolume(readOnly), false);

  const throwing = { get volume() { return 1; }, set volume(value) { throw new Error('read-only'); } };
  assert.equal(shared.canChangeVolume(throwing), false);
});
