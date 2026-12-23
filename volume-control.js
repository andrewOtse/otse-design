// Otse.design: the "– Volume +" chip shared by the video player and the voice message player. ES module, no side
// effects on import: video-player.js and voice-recorder.js call setupVolumeControl for their own markup.

export const VOLUME_STEP = 0.1; // per –/+ click and per arrow key on the volume slider

// Volume the user hears, 0..1: 0 while muted. Drives the khaki fill and the slider value.
export function volumeLevel(volume, muted) {
  if (muted) return 0;
  const level = Number(volume);
  return Number.isFinite(level) ? Math.min(1, Math.max(0, level)) : 0;
}

// Volume under the pointer: its position across the chip, 0..1, rounded to 1%.
export function volumeAtPosition(clientX, left, width) {
  if (!(width > 0)) return 0;
  const ratio = (clientX - left) / width;
  return Math.round(Math.min(1, Math.max(0, ratio)) * 100) / 100;
}

// Volume one step from the current level: exactly ±step, clamped to 0..1 and rounded to 1% so repeated steps do not
// drift (0.45 - 0.1 is 0.35, not 0.34999...). Not snapped to the 10% grid: a level set by the slider keeps its 1%.
export function steppedVolume(current, step) {
  const level = Number.isFinite(Number(current)) ? Number(current) : 0;
  const next = Math.round((level + step) * 100) / 100;
  return Math.min(1, Math.max(0, next));
}

// iOS keeps media volume read-only (the hardware buttons own it); there only mute works.
export function canChangeVolume(media) {
  const before = media.volume;
  try {
    media.volume = before === 0.5 ? 0.4 : 0.5;
  } catch {
    return false;
  }
  const changed = media.volume !== before;
  media.volume = before;
  return changed;
}

// Wires the chip to an <audio> or <video>.
// parts: root (gets mod--muted), group (the chip, gets the level custom property), slider (role="slider" layer under
// the whole chip), down, up (the –/+ buttons), mute (optional iOS fallback button; without it the chip is just
// hidden where the volume cannot change), status (role="status" for the
// announcements of the –/+ buttons), levelProperty (custom property name, 0..1, for the khaki fill width).
// The slider gets mod--pointer while it was focused by a click or tap rather than the keyboard.
export function setupVolumeControl(media, { root, group, slider, down, up, mute, status, levelProperty }) {
  const volumeWorks = canChangeVolume(media);
  group.hidden = !volumeWorks;
  if (mute) mute.hidden = volumeWorks;

  // Runs on every volumechange, whatever changed the volume: buttons, slider, keyboard, fullscreen, the browser.
  function sync() {
    const level = volumeLevel(media.volume, media.muted); // iOS: always 1, so 100% unmuted and 0% muted
    const percent = Math.round(level * 100);
    group.style.setProperty(levelProperty, level.toFixed(3));
    slider.setAttribute('aria-valuenow', String(percent));
    slider.setAttribute('aria-valuetext', percent + '%');
    // aria-disabled (not disabled) at a limit: focus stays on the button, so a held Enter/Space cannot
    // jump to the other button and reverse the direction; stepVolume ignores activations at the limit.
    down.setAttribute('aria-disabled', String(level <= 0));
    up.setAttribute('aria-disabled', String(level >= 1));
    if (mute) mute.setAttribute('aria-pressed', String(media.muted));
    root.classList.toggle('mod--muted', level <= 0);
  }

  // Any volume the user picks is meant to be heard, so it also lifts a mute (otherwise the fill would stay at 0).
  function setVolume(value) {
    media.volume = Math.min(1, Math.max(0, value));
    if (media.muted && media.volume > 0) media.muted = false;
  }

  function stepVolume(direction) {
    const button = direction < 0 ? down : up;
    if (button.getAttribute('aria-disabled') === 'true') return;
    const current = volumeLevel(media.volume, media.muted);
    setVolume(steppedVolume(current, direction * VOLUME_STEP));
    status.textContent = 'Volume ' + Math.round(media.volume * 100) + '%';
  }

  down.addEventListener('click', () => stepVolume(-1));
  up.addEventListener('click', () => stepVolume(1));

  // Click or drag anywhere on the chip outside the buttons. The slider covers the whole chip, so the position is
  // measured on the chip. touch-action: none in the CSS keeps a horizontal drag from scrolling the page.
  const volumeAt = (event) => {
    const rect = group.getBoundingClientRect();
    return volumeAtPosition(event.clientX, rect.left, rect.width);
  };
  let pointer = null;
  slider.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    pointer = event.pointerId;
    try { slider.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    setVolume(volumeAt(event));
    event.preventDefault(); // stops text selection; focus is moved by hand below
    // A programmatic focus() matches :focus-visible, so a click would show the keyboard ring. focusVisible: false
    // stops that where it is supported; mod--pointer hides the ring in the other browsers until a key is pressed.
    slider.classList.add('mod--pointer');
    slider.focus({ preventScroll: true, focusVisible: false });
  });
  slider.addEventListener('blur', () => slider.classList.remove('mod--pointer'));
  slider.addEventListener('pointermove', (event) => {
    if (event.pointerId === pointer) setVolume(volumeAt(event));
  });
  const endDrag = (event) => { if (event.pointerId === pointer) pointer = null; };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => slider.addEventListener(type, endDrag));

  slider.addEventListener('keydown', (event) => {
    slider.classList.remove('mod--pointer'); // keyboard use: show the focus ring again
    const current = volumeLevel(media.volume, media.muted);
    const moves = {
      ArrowRight: steppedVolume(current, VOLUME_STEP), ArrowUp: steppedVolume(current, VOLUME_STEP),
      ArrowLeft: steppedVolume(current, -VOLUME_STEP), ArrowDown: steppedVolume(current, -VOLUME_STEP),
      Home: 0, End: 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    setVolume(moves[event.key]); // screen readers read the new aria-valuetext themselves
  });
  if (mute) mute.addEventListener('click', () => { media.muted = !media.muted; });
  media.addEventListener('volumechange', sync);
  sync();
  return { sync };
}
