// Otse.design: custom video player. ES module, loaded by custom.js when the page has [data-video-player].
// Markup contract and settings are described in README.md ("Відеоплеєр").

const TAG = '[video-player]';
const SEEK_STEP = 5; // seconds per arrow key
const PAGE_STEP = 10; // seconds per Page Up / Page Down
const VOLUME_STEP = 0.1; // per –/+ click and per arrow key on the volume slider
const BAR_STEP_REM = 0.1727; // 2.763px in the 1920 mockup, gap included
const MIN_BAR_STEP = 3; // px; thinner bars look uneven
const RAISE_GAP = 4; // px between the current time and the buttons before it moves up a row

const DROPBOX_HOSTS = ['dropbox.com', 'www.dropbox.com'];
const DROPBOX_DIRECT_HOST = 'dl.dropboxusercontent.com';

// Played on test hosts when data-video-src is empty, so the player can be tested before the real video exists.
// Big Buck Bunny (c) Blender Foundation, CC BY 3.0. 9:56, H.264 Constrained Baseline + AAC, 640x360, 62 MB; Internet
// Archive serves it as video/mp4 with range requests, so only the watched part is downloaded.
export const TEST_VIDEO_URL = 'https://archive.org/download/BigBuckBunny_124/Content/big_buck_bunny_720p_surround.mp4';

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];
// Whole-name matches only: Webflow staging (<site>.webflow.io) and this project's Netlify deploy previews and
// branch deploys (deploy-preview-<n>--otse-design.netlify.app, <branch>--otse-design.netlify.app).
const TEST_HOST_PATTERNS = [
  /^[a-z0-9-]+\.webflow\.io$/,
  /^[a-z0-9-]+--otse-design\.netlify\.app$/,
];

// True where an empty data-video-src may fall back to TEST_VIDEO_URL. Never true for otse.design or other hosts.
export function isTestHost(hostname) {
  const host = String(hostname ?? '').toLowerCase();
  if (LOCAL_HOSTS.includes(host)) return true;
  return TEST_HOST_PATTERNS.some((pattern) => pattern.test(host));
}

let testVideoLogged = false;

// Turns what the owner pastes into data-video-src into a URL the <video> can stream.
// Returns null for anything that must not be requested: empty, not https, a Dropbox folder.
export function normalizeVideoUrl(value) {
  const text = String(value ?? '').trim();
  if (!text) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:') return null;
  if (url.username || url.password) return null;

  const host = url.hostname.toLowerCase();
  if (DROPBOX_HOSTS.includes(host)) {
    // Share links: /scl/fi/<id>/<name>?rlkey=... (current) and /s/<id>/<name> (old). Folders (/sh/, /scl/fo/) cannot play.
    if (!/^\/(scl\/fi|s)\/[^/]+\/[^/]+/.test(url.pathname)) return null;
    url.hostname = DROPBOX_DIRECT_HOST;
    url.searchParams.delete('dl');
    url.searchParams.delete('raw');
    url.hash = '';
    return url.href;
  }
  if (host === DROPBOX_DIRECT_HOST) {
    url.searchParams.delete('dl');
    return url.href;
  }
  return url.href;
}

export function formatTime(totalSeconds) {
  const seconds = Number.isFinite(totalSeconds) && totalSeconds > 0 ? Math.floor(totalSeconds) : 0;
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  return hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + rest : minutes + ':' + rest;
}

// Stable pseudo-random bar heights (0..1): the same seed always gives the same waveform.
export function waveHeights(count, seed) {
  let state = 2166136261;
  for (const char of String(seed)) state = Math.imul(state ^ char.charCodeAt(0), 16777619);
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const heights = [];
  let level = 0.45;
  for (let index = 0; index < count; index += 1) {
    level += (random() - 0.5) * 0.18; // slow drift, like loudness over a phrase
    level = Math.min(0.7, Math.max(0.25, level));
    const jitter = (random() - 0.5) * 0.2;
    const peak = random() < 0.06 ? random() * 0.35 : 0;
    heights.push(Math.min(1, Math.max(0.1, level + jitter + peak)));
  }
  return heights;
}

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

const players = new Set();

function createElement(tag, className, attributes) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  Object.entries(attributes || {}).forEach(([name, value]) => element.setAttribute(name, value));
  return element;
}

const ARROW_SVG = '<svg class="video-player__arrow" viewBox="0 0 14.8421 10.3095" aria-hidden="true" focusable="false">'
  + '<path d="M0 5.15477V5.85477H14.1421V5.15477V4.45477H0V5.15477ZM14.6371 5.64975C14.9105 5.37638 14.9105 4.93317 14.6371 '
  + '4.6598L10.1823 0.205025C9.90897 -0.0683417 9.46576 -0.0683417 9.19239 0.205025C8.91902 0.478393 8.91902 0.921608 '
  + '9.19239 1.19497L13.1522 5.15477L9.19239 9.11457C8.91902 9.38794 8.91902 9.83115 9.19239 10.1045C9.46576 10.3779 '
  + '9.90897 10.3779 10.1823 10.1045L14.6371 5.64975Z" fill="currentColor"/></svg>';

function canChangeVolume(video) {
  const before = video.volume;
  try {
    video.volume = before === 0.5 ? 0.4 : 0.5;
  } catch {
    return false;
  }
  const changed = video.volume !== before;
  video.volume = before;
  return changed;
}

function setupPlayer(root) {
  if (root.dataset.videoPlayerReady) return;
  root.dataset.videoPlayerReady = '';

  const poster = root.querySelector('[data-video-poster]');
  const rawSource = root.dataset.videoSrc || '';
  // Only an empty link falls back to the test video; a wrong link stays disabled so the mistake is visible.
  const useTestVideo = !rawSource.trim() && isTestHost(window.location.hostname);
  const source = useTestVideo ? TEST_VIDEO_URL : normalizeVideoUrl(rawSource);
  if (useTestVideo && !testVideoLogged) {
    testVideoLogged = true;
    console.info(TAG, 'Test video: no link in data-video-src, playing', TEST_VIDEO_URL, '(test hosts only).');
  }

  let lastWarning = '';
  const warn = (message, detail) => {
    if (message === lastWarning) return;
    lastWarning = message;
    if (detail === undefined) console.warn(TAG, message);
    else console.warn(TAG, message, detail);
  };

  // ---------- Markup ----------
  const screen = createElement('div', 'video-player__screen');
  const video = createElement('video', 'video-player__video', { playsinline: '', 'webkit-playsinline': '', preload: 'metadata' });
  video.disablePictureInPicture = true;
  const overlay = createElement('div', 'video-player__overlay');
  const currentTime = createElement('span', 'video-player__chip video-player__current', { 'aria-hidden': 'true' });
  currentTime.textContent = '0:00';
  const actions = createElement('div', 'video-player__actions');

  const volumeGroup = createElement('div', 'video-player__chip video-player__volume', { role: 'group', 'aria-label': 'Volume' });
  // The slider lies under the whole chip, behind the buttons and the label. It is a sibling of the buttons, not their
  // parent: a slider's children are presentational, so buttons inside it would be lost to screen readers, and a click
  // on a button never reaches the slider.
  const volumeSlider = createElement('span', 'video-player__volume-slider', {
    role: 'slider', tabindex: '0', 'aria-label': 'Volume',
    'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '100', 'aria-valuetext': '100%',
  });
  volumeSlider.append(createElement('span', 'video-player__volume-fill', { 'aria-hidden': 'true' }));
  const volumeDown = createElement('button', 'video-player__volume-button', { type: 'button', 'aria-label': 'Volume down' });
  volumeDown.textContent = '–';
  const volumeLabel = createElement('span', 'video-player__volume-label', { 'aria-hidden': 'true' });
  volumeLabel.textContent = 'Volume';
  const volumeUp = createElement('button', 'video-player__volume-button', { type: 'button', 'aria-label': 'Volume up' });
  volumeUp.textContent = '+';
  volumeGroup.append(volumeSlider, volumeDown, volumeLabel, volumeUp);

  const muteButton = createElement('button', 'video-player__chip video-player__mute', { type: 'button', 'aria-pressed': 'false' });
  muteButton.textContent = 'Mute';

  const fullButton = createElement('button', 'video-player__chip video-player__full', { type: 'button' });
  const fullLabel = createElement('span', 'video-player__full-label');
  fullLabel.textContent = 'Open full';
  fullButton.append(fullLabel);
  fullButton.insertAdjacentHTML('beforeend', ARROW_SVG);

  const status = createElement('span', 'video-player__status', { role: 'status' });

  const bar = createElement('div', 'video-player__bar');
  const playButton = createElement('button', 'video-player__play', { type: 'button', 'aria-label': 'Play' });
  playButton.append(createElement('span', 'video-player__play-icon', { 'aria-hidden': 'true' }));
  const wave = createElement('div', 'video-player__wave');
  const track = createElement('div', 'video-player__track', {
    role: 'slider', tabindex: '0', 'aria-label': 'Playback position',
    'aria-valuemin': '0', 'aria-valuemax': '0', 'aria-valuenow': '0', 'aria-valuetext': '0:00 of 0:00',
  });
  const barsIdle = createElement('div', 'video-player__bars', { 'aria-hidden': 'true' });
  const barsPlayed = createElement('div', 'video-player__bars mod--played', { 'aria-hidden': 'true' });
  const playhead = createElement('span', 'video-player__playhead', { 'aria-hidden': 'true' });
  const durationText = createElement('span', 'video-player__duration', { 'aria-hidden': 'true' });
  durationText.textContent = '0:00';

  track.append(barsIdle, barsPlayed, playhead);
  wave.append(track, durationText);
  bar.append(playButton, wave);
  actions.append(volumeGroup, muteButton, fullButton);
  overlay.append(currentTime, actions);
  if (poster) screen.append(poster);
  screen.append(video, overlay);
  root.append(screen, bar, status);
  root.classList.add('mod--ready');

  // ---------- Waveform ----------
  let drawnBars = 0;
  function drawWave() {
    const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const step = Math.max(MIN_BAR_STEP, BAR_STEP_REM * rootSize);
    const count = Math.max(1, Math.floor(track.clientWidth / step));
    if (count === drawnBars) return;
    drawnBars = count;
    const heights = waveHeights(count, rawSource || 'otse');
    [barsIdle, barsPlayed].forEach((layer) => {
      layer.replaceChildren(...heights.map((height) => {
        const item = document.createElement('span');
        item.className = 'video-player__wave-bar';
        item.style.setProperty('--video-player-level', height.toFixed(3));
        return item;
      }));
    });
  }

  let onResize = drawWave;
  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => onResize());
    observer.observe(root);
    observer.observe(actions); // web fonts can change the button widths after start
  } else window.addEventListener('resize', () => onResize());

  // ---------- Disabled state: no source, nothing is requested ----------
  function disable() {
    root.classList.add('mod--disabled');
    [playButton, volumeDown, volumeUp, muteButton, fullButton].forEach((button) => { button.disabled = true; });
    [track, volumeSlider].forEach((slider) => {
      slider.setAttribute('aria-disabled', 'true');
      slider.setAttribute('tabindex', '-1');
    });
    // No video, no volume: an empty chip instead of a full khaki fill that reads as "volume at maximum".
    volumeGroup.style.setProperty('--video-player-volume', '0');
    volumeSlider.setAttribute('aria-valuenow', '0');
    volumeSlider.setAttribute('aria-valuetext', 'Unavailable');
  }

  if (!source) {
    volumeUp.disabled = true;
    muteButton.hidden = true;
    disable();
    drawWave();
    if (!rawSource.trim()) warn('No video link in data-video-src; the player is disabled.', root);
    else warn('The video link is not a direct https file link; the player is disabled:', rawSource);
    return;
  }

  video.src = source;
  players.add(video);

  // ---------- Time and progress ----------
  let duration = 0;
  let dragSeconds = null; // position under the finger while dragging
  let frame = 0;
  let lastShownSecond = -1;
  let layout = null; // cached sizes; cleared when the player resizes
  let chipWidth = 0;

  const knownDuration = () => (Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0);

  function updateDuration() {
    duration = knownDuration();
    durationText.textContent = formatTime(duration);
    track.setAttribute('aria-valuemax', String(Math.floor(duration)));
    lastShownSecond = -1;
    render();
  }

  function render() {
    const seconds = dragSeconds ?? video.currentTime;
    const progress = duration ? Math.min(1, Math.max(0, seconds / duration)) : 0;
    root.style.setProperty('--video-player-progress', progress.toFixed(5));

    const whole = Math.floor(seconds);
    if (whole !== lastShownSecond) {
      lastShownSecond = whole;
      currentTime.textContent = formatTime(seconds);
      chipWidth = 0;
      track.setAttribute('aria-valuenow', String(Math.min(whole, Math.floor(duration))));
      track.setAttribute('aria-valuetext', formatTime(seconds) + ' of ' + formatTime(duration));
    }
    placeCurrentTime(progress);
  }

  // The current time sits at the playhead, inside the row; it moves up a row instead of covering the buttons.
  function placeCurrentTime(progress) {
    if (!layout) {
      layout = {
        rowWidth: overlay.clientWidth,
        trackLeft: track.getBoundingClientRect().left - overlay.getBoundingClientRect().left,
        trackWidth: track.clientWidth,
        actionsLeft: actions.offsetLeft,
      };
    }
    if (!chipWidth) chipWidth = currentTime.offsetWidth; // the text changes once a second
    const left = Math.min(Math.max(0, layout.trackLeft + progress * layout.trackWidth), layout.rowWidth - chipWidth);
    currentTime.style.setProperty('--video-player-time-x', left.toFixed(1) + 'px');
    currentTime.classList.toggle('mod--raised', left + chipWidth + RAISE_GAP > layout.actionsLeft);
  }

  function loop() {
    render();
    frame = video.paused ? 0 : requestAnimationFrame(loop);
  }

  function startLoop() {
    if (!frame) frame = requestAnimationFrame(loop);
  }

  // ---------- Playback ----------
  function syncPlayState() {
    const playing = !video.paused && !video.ended;
    playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    root.classList.toggle('mod--playing', playing);
  }

  function play() {
    players.forEach((other) => { if (other !== video && !other.paused) other.pause(); });
    let attempt;
    try {
      attempt = video.play();
    } catch (error) {
      warn('Playback failed:', error);
      syncPlayState();
      return;
    }
    if (attempt && attempt.catch) {
      attempt.catch((error) => {
        if (error.name === 'AbortError') return;
        if (!video.error) warn('Playback failed:', error); // a load error is reported by the error event
        syncPlayState();
      });
    }
  }

  function togglePlayback() {
    if (video.paused || video.ended) play();
    else video.pause();
  }

  video.addEventListener('play', () => {
    players.forEach((other) => { if (other !== video && !other.paused) other.pause(); });
    syncPlayState();
    startLoop();
  });
  // The poster stays until the first frame is on screen.
  video.addEventListener('playing', () => root.classList.add('mod--started'));
  video.addEventListener('pause', () => { syncPlayState(); render(); });
  video.addEventListener('ended', () => { syncPlayState(); render(); });
  video.addEventListener('loadedmetadata', updateDuration);
  video.addEventListener('durationchange', updateDuration);
  video.addEventListener('timeupdate', () => { if (video.paused) render(); });
  video.addEventListener('error', () => {
    const error = video.error;
    root.classList.add('mod--error');
    root.classList.remove('mod--playing');
    playButton.setAttribute('aria-label', 'Play');
    warn('The video could not be loaded or played' + (error ? ' (code ' + error.code + ')' : '') + ':', source);
  });

  playButton.addEventListener('click', togglePlayback);
  screen.addEventListener('click', (event) => {
    if (overlay.contains(event.target) && event.target !== overlay) return;
    togglePlayback();
  });

  // ---------- Seeking ----------
  function seekTo(seconds) {
    if (!duration) return;
    const target = Math.min(duration, Math.max(0, seconds));
    try {
      video.currentTime = target;
    } catch (error) {
      warn('Seeking failed:', error);
    }
    lastShownSecond = -1;
    render();
  }

  function secondsAt(clientX) {
    const rect = track.getBoundingClientRect();
    const ratio = rect.width ? (clientX - rect.left) / rect.width : 0;
    return Math.min(1, Math.max(0, ratio)) * duration;
  }

  let dragPointer = null;
  track.addEventListener('pointerdown', (event) => {
    if (!duration || event.button > 0) return;
    dragPointer = event.pointerId;
    try { track.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    root.classList.add('mod--seeking');
    dragSeconds = secondsAt(event.clientX);
    lastShownSecond = -1;
    render();
    event.preventDefault(); // keeps focus on the slider and stops text selection
    track.focus({ preventScroll: true });
  });
  track.addEventListener('pointermove', (event) => {
    if (event.pointerId !== dragPointer) return;
    dragSeconds = secondsAt(event.clientX);
    lastShownSecond = -1;
    render();
  });
  const endDrag = (event, commit) => {
    if (event.pointerId !== dragPointer) return;
    dragPointer = null;
    root.classList.remove('mod--seeking');
    const target = dragSeconds;
    dragSeconds = null;
    if (commit && target !== null) seekTo(target);
    else render();
  };
  track.addEventListener('pointerup', (event) => endDrag(event, true));
  track.addEventListener('pointercancel', (event) => endDrag(event, false));
  track.addEventListener('lostpointercapture', (event) => endDrag(event, true));

  track.addEventListener('keydown', (event) => {
    if (!duration) return;
    const now = video.currentTime;
    const moves = {
      ArrowRight: now + SEEK_STEP, ArrowUp: now + SEEK_STEP,
      ArrowLeft: now - SEEK_STEP, ArrowDown: now - SEEK_STEP,
      PageUp: now + PAGE_STEP, PageDown: now - PAGE_STEP,
      Home: 0, End: duration,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    seekTo(moves[event.key]);
  });

  // ---------- Volume ----------
  const volumeWorks = canChangeVolume(video);
  volumeGroup.hidden = !volumeWorks;
  muteButton.hidden = volumeWorks; // iOS: volume is read-only, only mute works

  // Runs on every volumechange, whatever changed the volume: buttons, slider, keyboard, fullscreen, the browser.
  function syncVolume() {
    const level = volumeLevel(video.volume, video.muted); // iOS: always 1, so 100% unmuted and 0% muted
    const percent = Math.round(level * 100);
    volumeGroup.style.setProperty('--video-player-volume', level.toFixed(3));
    volumeSlider.setAttribute('aria-valuenow', String(percent));
    volumeSlider.setAttribute('aria-valuetext', percent + '%');
    // aria-disabled (not disabled) at a limit: focus stays on the button, so a held Enter/Space cannot
    // jump to the other button and reverse the direction; stepVolume ignores activations at the limit.
    volumeDown.setAttribute('aria-disabled', String(level <= 0));
    volumeUp.setAttribute('aria-disabled', String(level >= 1));
    muteButton.setAttribute('aria-pressed', String(video.muted));
    root.classList.toggle('mod--muted', level <= 0);
  }

  // Any volume the user picks is meant to be heard, so it also lifts a mute (otherwise the fill would stay at 0).
  function setVolume(value) {
    video.volume = Math.min(1, Math.max(0, value));
    if (video.muted && video.volume > 0) video.muted = false;
  }

  function stepVolume(direction) {
    const button = direction < 0 ? volumeDown : volumeUp;
    if (button.getAttribute('aria-disabled') === 'true') return;
    const current = volumeLevel(video.volume, video.muted);
    setVolume(steppedVolume(current, direction * VOLUME_STEP));
    status.textContent = 'Volume ' + Math.round(video.volume * 100) + '%';
  }

  volumeDown.addEventListener('click', () => stepVolume(-1));
  volumeUp.addEventListener('click', () => stepVolume(1));

  // Click or drag anywhere on the chip outside the buttons. The slider covers the whole chip, so the position is
  // measured on the chip. touch-action: none in the CSS keeps a horizontal drag from scrolling the page.
  const volumeAt = (event) => {
    const rect = volumeGroup.getBoundingClientRect();
    return volumeAtPosition(event.clientX, rect.left, rect.width);
  };
  let volumePointer = null;
  volumeSlider.addEventListener('pointerdown', (event) => {
    if (event.button > 0) return;
    volumePointer = event.pointerId;
    try { volumeSlider.setPointerCapture(event.pointerId); } catch { /* the pointer is already gone */ }
    setVolume(volumeAt(event));
    event.preventDefault(); // stops text selection; focus is moved by hand below
    // A programmatic focus() matches :focus-visible, so a click would show the keyboard ring. focusVisible: false
    // stops that where it is supported; mod--pointer hides the ring in the other browsers until a key is pressed.
    volumeSlider.classList.add('mod--pointer');
    volumeSlider.focus({ preventScroll: true, focusVisible: false });
  });
  volumeSlider.addEventListener('blur', () => volumeSlider.classList.remove('mod--pointer'));
  volumeSlider.addEventListener('pointermove', (event) => {
    if (event.pointerId === volumePointer) setVolume(volumeAt(event));
  });
  const endVolumeDrag = (event) => { if (event.pointerId === volumePointer) volumePointer = null; };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => volumeSlider.addEventListener(type, endVolumeDrag));

  volumeSlider.addEventListener('keydown', (event) => {
    volumeSlider.classList.remove('mod--pointer'); // keyboard use: show the focus ring again
    const current = volumeLevel(video.volume, video.muted);
    const moves = {
      ArrowRight: steppedVolume(current, VOLUME_STEP), ArrowUp: steppedVolume(current, VOLUME_STEP),
      ArrowLeft: steppedVolume(current, -VOLUME_STEP), ArrowDown: steppedVolume(current, -VOLUME_STEP),
      Home: 0, End: 1,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    setVolume(moves[event.key]); // screen readers read the new aria-valuetext themselves
  });
  muteButton.addEventListener('click', () => { video.muted = !video.muted; });
  video.addEventListener('volumechange', syncVolume);
  syncVolume();

  // ---------- Fullscreen ----------
  const fullscreenElement = () => document.fullscreenElement || document.webkitFullscreenElement || null;
  const rootFullscreen = (document.fullscreenEnabled || document.webkitFullscreenEnabled)
    && (root.requestFullscreen || root.webkitRequestFullscreen);
  const videoFullscreen = typeof video.webkitEnterFullscreen === 'function';
  if (!rootFullscreen && !videoFullscreen) fullButton.hidden = true;

  function syncFullscreen() {
    const isFull = fullscreenElement() === root;
    root.classList.toggle('mod--fullscreen', isFull);
    fullLabel.textContent = isFull ? 'Exit full' : 'Open full';
    requestAnimationFrame(() => {
      layout = null;
      chipWidth = 0;
      drawWave();
      render();
    });
  }

  function toggleFullscreen() {
    if (fullscreenElement() === root) {
      const exit = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen?.();
      if (exit && exit.catch) exit.catch((error) => warn('Could not leave fullscreen:', error));
      return;
    }
    if (rootFullscreen) {
      try {
        const request = root.requestFullscreen ? root.requestFullscreen() : root.webkitRequestFullscreen();
        if (request && request.catch) request.catch((error) => warn('Could not open fullscreen:', error));
      } catch (error) {
        warn('Could not open fullscreen:', error);
      }
      return;
    }
    // iPhone: only the video element itself can go fullscreen, with the native controls.
    try {
      video.webkitEnterFullscreen();
    } catch (error) {
      warn('Could not open fullscreen:', error);
    }
  }

  fullButton.addEventListener('click', toggleFullscreen);
  document.addEventListener('fullscreenchange', syncFullscreen);
  document.addEventListener('webkitfullscreenchange', syncFullscreen);
  video.addEventListener('webkitendfullscreen', () => { syncPlayState(); render(); });

  // ---------- Size ----------
  onResize = () => {
    layout = null;
    chipWidth = 0;
    drawWave();
    render();
  };

  drawWave();
  updateDuration();
  syncPlayState();
}

if (typeof document !== 'undefined') {
  document.querySelectorAll('[data-video-player]').forEach((root) => {
    try {
      setupPlayer(root);
    } catch (error) {
      console.warn(TAG, 'Could not start the player:', error);
    }
  });
}
