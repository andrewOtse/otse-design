// Otse.design: voice message block for Webflow. ES module, loaded by custom.js.
// Markup contract and settings are described in README.md ("Голосові повідомлення").

import { setupVolumeControl } from './volume-control.js';

(function () {
  const root = document.querySelector('[data-voice]');
  if (!root) return;

  const TAG = '[voice-recorder]';
  const part = (name) => root.querySelector('[data-voice-' + name + ']');
  const bubble = part('bubble');
  const bubbleShape = part('bubble-shape');
  const label = part('label');
  const time = part('time');
  const status = part('status');
  const toast = part('toast');
  const toastText = part('toast-text');
  const toastClose = part('toast-close');
  const player = part('player');
  const playButton = part('play');
  const seek = part('seek'); // the waveform track, role="slider"
  const wave = part('wave');
  const currentTimeText = part('current');
  const durationText = part('duration');
  const volumeGroup = part('volume');
  const volumeSlider = part('volume-slider');
  const volumeDown = part('volume-down');
  const volumeUp = part('volume-up');
  const review = part('review');
  const contactInput = part('contact');
  const contactError = part('contact-error');
  const honeypot = part('website');
  const sendButton = part('send');
  const sendLabel = part('send-label') || sendButton; // a separate label keeps the arrow icon next to the text
  const deleteButton = part('delete');
  const undoButton = part('undo');

  const required = { bubble, bubbleShape, label, time, status, toast, toastText, toastClose, player, playButton, seek, wave,
    currentTimeText, durationText, volumeGroup, volumeSlider, volumeDown, volumeUp, review, contactInput,
    contactError, sendButton, deleteButton, undoButton };
  const missing = Object.keys(required).filter((name) => !required[name]);
  if (missing.length) {
    console.warn(TAG, 'Missing elements:', missing.join(', '));
    return;
  }

  const endpoint = root.dataset.voiceEndpoint || new URL('/api/voice-message', import.meta.url).href;
  const maxSeconds = Number(root.dataset.voiceMaxSeconds) || 180;
  const maxWaveBars = Number(root.dataset.voiceBars) || 160;

  const WAVE_STEP_REM = 0.1727; // bar plus gap, 2.763px in the 1920 mockup, as in the video player
  const MIN_WAVE_STEP = 3; // px per bar; thinner bars look uneven
  const SEEK_STEP = 1; // seconds per arrow key on the waveform
  const PAGE_STEP = 5; // seconds per Page Up / Page Down
  const MIN_SECONDS = 1;
  const COUNTDOWN_SECONDS = 15;
  const TAP_MS = 400; // a shorter press starts hands-free recording
  const PROMPT_MS = 700; // a longer wait for the mic means the browser showed a prompt
  const READY_MS = 30000; // how long an unused microphone stays open
  const TOAST_MS = 5000;
  const UNDO_MS = 8000;
  const SWAP_GUARD_MS = 700; // longer than a double-click or double-tap
  const SEND_TIMEOUT_MS = 60000;
  const AUDIO_BITS_PER_SECOND = 128000;
  const CONTACT_MESSAGE = 'Enter an email or a Telegram username, like @name.';

  // AAC first: iPhone Mail cannot play WebM attachments.
  const MIME_TYPES = ['audio/mp4;codecs=mp4a.40.2', 'audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'];

  const INTERRUPTED = 'The recording was interrupted. Check it before sending.';

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  let state = '';
  let stream = null;
  let readyTimer = 0;
  let take = null; // recording in progress
  let recording = null; // finished recording: { id, blob, url, seconds, frames }
  let deleted = null; // last deleted recording, kept while its toast is open
  let press = null; // { at, held, duration } of the current pointer press
  let guardUntil = 0; // pointer presses are ignored until then, see guardSwap()

  // ---------- State ----------

  // The message goes to a toast. kind: 'info' closes by itself, 'error' waits for the visitor,
  // 'quiet' is for screen readers only, when the block already shows the same thing.
  function setState(next, message, kind) {
    if (state && sideOf(next) !== sideOf(state)) guardSwap();
    state = next;
    root.dataset.voiceState = next;
    status.textContent = message || '';
    if (message && kind !== 'quiet') showToast(message, { sticky: kind === 'error' });
    else hideToast();

    // The bubble stays in the layout but is hidden by voice-recorder.css while the player is shown in its place.
    const reviewing = next === 'review' || next === 'sending';
    review.hidden = !reviewing;
    player.hidden = !reviewing;
    time.hidden = next !== 'recording';
    deleteButton.hidden = !reviewing;

    const sending = next === 'sending';
    sendButton.disabled = sending;
    deleteButton.disabled = sending;
    contactInput.readOnly = sending;
    sendLabel.textContent = sending ? 'Sending…' : 'Send';
    bubble.disabled = next === 'unsupported';

    updateLabel();
    equalizer.wake();
    emit('statechange', { state: next, message: message || '' });
  }

  // What the block shows in its main cell: the bubble or the player.
  function sideOf(someState) {
    return someState === 'review' || someState === 'sending' ? 'player' : 'bubble';
  }

  // A new side appears under the pointer that made it appear: the second click of a double-click or double-tap
  // that stopped a recording would land on Play, Delete or Send; the second click on Delete or Send would start
  // the mic in the bubble shown again; the second tap on Delete would hit Undo in the new toast.
  // For a moment, pointer presses and clicks anywhere in the block, toast included, do nothing. Keyboard clicks
  // (detail 0) still work, so focus moved to Play can be used at once. voice-recorder.css also turns off
  // pointer events on the player and form while data-voice-guard is set, so a tap cannot focus the contact field.
  let guardTimer = 0;
  function guardSwap() {
    guardUntil = performance.now() + SWAP_GUARD_MS;
    root.dataset.voiceGuard = '';
    clearTimeout(guardTimer);
    guardTimer = setTimeout(endGuard, SWAP_GUARD_MS);
  }

  function endGuard() {
    const left = guardUntil - performance.now();
    if (left > 0) {
      guardTimer = setTimeout(endGuard, left);
      return;
    }
    delete root.dataset.voiceGuard;
  }

  const guarded = () => performance.now() < guardUntil;

  function updateLabel() {
    const labels = {
      idle: 'Hold and tell',
      requesting: 'Allow the mic',
      ready: 'Hold and tell',
      recording: take && take.handsFree ? 'Tap to stop' : 'Release to stop',
      stopping: 'One moment',
      review: 'Hold and tell', // the bubble is hidden while the player is shown
      sending: 'Hold and tell',
      unsupported: 'No recording here',
    };
    label.textContent = labels[state];
  }

  function emit(name, detail) {
    root.dispatchEvent(new CustomEvent('voice:' + name, { detail, bubbles: true }));
  }

  function formatTime(seconds) {
    const whole = Math.max(0, Math.floor(seconds));
    return Math.floor(whole / 60) + ':' + String(whole % 60).padStart(2, '0');
  }

  // ---------- Toast ----------

  // As a popover the toast stays above everything, even inside a transformed Webflow section.
  const usesPopover = 'popover' in HTMLElement.prototype;
  if (usesPopover) toast.popover = 'manual';

  let toastTimer = 0;
  let toastDuration = 0; // 0 means it waits for the visitor
  let toastLeaving = null;

  function moveToast(from, to) {
    const frames = [from, to].map((visible) => ({
      opacity: visible,
      translate: reducedMotion.matches ? 'none' : '0 ' + (visible - 1) * 0.75 + 'rem',
    }));
    return toast.animate(frames, { duration: to ? 250 : 150, easing: 'ease-out', fill: to ? 'none' : 'forwards' });
  }

  function showToast(message, { sticky = false, duration = TOAST_MS, undo = false } = {}) {
    if (!undo) forgetDeleted();
    if (toastLeaving) toastLeaving.cancel();
    toastLeaving = null;
    toastText.textContent = message;
    undoButton.hidden = !undo;
    toast.hidden = false;
    if (usesPopover && !toast.matches(':popover-open')) toast.showPopover();
    moveToast(0, 1);
    toastDuration = sticky ? 0 : duration;
    startToastTimer();
  }

  function startToastTimer() {
    clearTimeout(toastTimer);
    if (toastDuration) toastTimer = setTimeout(hideToast, toastDuration);
  }

  function hideToast() {
    clearTimeout(toastTimer);
    forgetDeleted();
    if (toast.hidden || toastLeaving) return;
    if (toast.contains(document.activeElement)) focusAfterToast().focus({ preventScroll: true });
    toastLeaving = moveToast(1, 0);
    toastLeaving.onfinish = () => {
      toastLeaving.cancel();
      toastLeaving = null;
      if (usesPopover) toast.hidePopover();
      toast.hidden = true;
    };
  }

  function focusAfterToast() {
    if (state === 'review' || state === 'sending') return playButton;
    return bubble;
  }

  // The visitor can take their time while pointing at the toast or using its buttons.
  ['pointerenter', 'focusin'].forEach((name) => toast.addEventListener(name, () => clearTimeout(toastTimer)));
  ['pointerleave', 'focusout'].forEach((name) => toast.addEventListener(name, () => {
    if (!toast.hidden && !toastLeaving) startToastTimer();
  }));
  toastClose.addEventListener('click', hideToast);

  // The 'cannot record here' message waits until the visitor scrolls to the block.
  function showWhenSeen(message) {
    const firstState = state;
    if (!('IntersectionObserver' in window)) return;
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return;
      observer.disconnect();
      if (state !== firstState || !toast.hidden) return;
      status.textContent = message;
      showToast(message, { sticky: true });
    }, { threshold: 0.5 });
    observer.observe(bubble);
  }

  // ---------- Bubble equalizer ----------

  const equalizer = (function () {
    // The Figma shape as 12 bars around the centre: [angle, side offset, width, reach].
    // The fifth bar is 4 units wider than in Figma, to hide a hairline next to the fourth.
    const BARS = [
      [0, -79.3, 122, 307.7], [16.5, -28.3, 134.8, 309.5], [56.93, -73.1, 122.8, 321.8],
      [90, -92.4, 100.5, 308.4], [90, 4.1, 90.1, 303.6], [131.91, -82.9, 125.4, 308.9],
      [166.68, -101.5, 186.9, 296], [-164.88, -29.4, 91.7, 310.2], [-122.62, -112.2, 213.1, 288.9],
      [-82.41, -65.5, 144.8, 302.4], [-43.67, -79, 72.8, 301.4], [-41.42, -13.4, 108.5, 299.4],
    ];
    // Neighbouring bars get distant frequencies, so the shape does not lean to one side.
    const BAND_OF_BAR = [0, 6, 2, 9, 4, 11, 1, 7, 3, 10, 5, 8];
    const RETRACT = 95; // how far a silent bar pulls in, in Figma pixels
    const OVERSHOOT = 26; // how far a loud bar goes past the Figma shape
    const TAIL = 60; // hidden length past the centre, so a moved bar leaves no gap
    const MIN_HZ = 100;
    const MAX_HZ = 6000;

    const svgNs = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(svgNs, 'svg');
    svg.setAttribute('viewBox', '0 0 616.734 615.438');
    svg.setAttribute('aria-hidden', 'true');
    svg.setAttribute('focusable', 'false');
    const bars = BARS.map(([angle, side, width, reach]) => {
      const group = document.createElementNS(svgNs, 'g');
      group.setAttribute('transform', 'translate(308.367 307.719) rotate(' + angle + ')');
      const rect = document.createElementNS(svgNs, 'rect');
      rect.setAttribute('x', side);
      rect.setAttribute('y', -reach);
      rect.setAttribute('width', width);
      rect.setAttribute('height', reach + TAIL);
      group.appendChild(rect);
      svg.appendChild(group);
      return { rect, shift: 0 };
    });
    bubbleShape.replaceChildren(svg);

    let context = null;
    let analyser = null;
    let source = null;
    let spectrum = null;
    let frame = 0;

    function connect(micStream) {
      const Context = window.AudioContext || window.webkitAudioContext;
      if (!Context) return;
      try {
        context = context || new Context();
        analyser = context.createAnalyser();
        analyser.fftSize = 1024;
        analyser.smoothingTimeConstant = 0.6;
        spectrum = new Uint8Array(analyser.frequencyBinCount);
        source = context.createMediaStreamSource(micStream);
        source.connect(analyser);
        resume();
      } catch (error) {
        // The recording itself does not depend on the visualisation.
        console.warn(TAG, 'Equalizer is off:', error);
        disconnect();
      }
    }

    function resume() {
      if (context && context.state !== 'running') context.resume().catch(() => {});
    }

    function disconnect() {
      if (source) source.disconnect();
      source = null;
      analyser = null;
      if (context && context.state === 'running') context.suspend().catch(() => {});
    }

    // One value from 0 to 1 for every bar.
    function readMic() {
      if (!analyser) return null;
      analyser.getByteFrequencyData(spectrum);
      const hzPerBin = context.sampleRate / analyser.fftSize;
      const ratio = MAX_HZ / MIN_HZ;
      return BAND_OF_BAR.map((band) => {
        const from = Math.floor((MIN_HZ * Math.pow(ratio, band / BARS.length)) / hzPerBin);
        const to = Math.max(from + 1, Math.floor((MIN_HZ * Math.pow(ratio, (band + 1) / BARS.length)) / hzPerBin));
        let peak = 0;
        for (let bin = from; bin < to; bin += 1) peak = Math.max(peak, spectrum[bin]);
        // High frequencies are quieter in speech, so lift them.
        const level = (peak / 255 - 0.3) * (1.35 + band * 0.07);
        return Math.min(1, Math.max(0, level));
      });
    }

    function targetShift(index, levels, now) {
      if (levels) return -RETRACT + (levels[index] || 0) * (RETRACT + OVERSHOOT);
      if (state === 'stopping') return -RETRACT;
      const breathing = (state === 'idle' || state === 'ready') && !reducedMotion.matches;
      return breathing ? -7 + 7 * Math.sin(now / 900 + index * 2.1) : 0;
    }

    function draw(now) {
      frame = 0;
      let levels = null;
      if (state === 'recording') levels = recordFrame(readMic());

      let moving = false;
      bars.forEach((bar, index) => {
        const target = targetShift(index, levels, now);
        const speed = target > bar.shift ? 0.45 : 0.16; // jump out, settle slowly
        bar.shift += (target - bar.shift) * (reducedMotion.matches ? 0.08 : speed);
        if (Math.abs(target - bar.shift) > 0.2) moving = true;
        bar.rect.setAttribute('transform', 'translate(0 ' + (-bar.shift).toFixed(2) + ')');
      });

      if (state === 'recording') updateRecordingTime();
      if (!audio.paused) updateProgress();

      const breathing = (state === 'idle' || state === 'ready') && !reducedMotion.matches && onScreen;
      if (moving || breathing || state === 'recording' || !audio.paused) wake();
    }

    function wake() {
      if (!frame) frame = requestAnimationFrame(draw);
    }

    let onScreen = true;
    if ('IntersectionObserver' in window) {
      new IntersectionObserver((entries) => {
        onScreen = entries[entries.length - 1].isIntersecting;
        if (onScreen) wake();
      }).observe(bubble);
    }

    return { connect, disconnect, resume, wake };
  })();

  // Levels are kept with their time: they draw the waveform and replay the bubble.
  function recordFrame(levels) {
    if (!levels || !take) return levels;
    const seconds = (performance.now() - take.startedAt) / 1000;
    const last = take.frames[take.frames.length - 1];
    if (!last || seconds - last.seconds >= 0.05) take.frames.push({ seconds, levels });
    return levels;
  }

  function frameAt(seconds) {
    const frames = recording.frames;
    let low = 0;
    let high = frames.length - 1;
    while (low < high) {
      const middle = Math.ceil((low + high) / 2);
      if (frames[middle].seconds <= seconds) low = middle;
      else high = middle - 1;
    }
    return frames.length ? frames[low].levels : null;
  }

  // ---------- Microphone ----------

  let micPermission = '';
  if (navigator.permissions && navigator.permissions.query) {
    navigator.permissions.query({ name: 'microphone' }).then((result) => {
      micPermission = result.state;
      result.onchange = () => { micPermission = result.state; };
    }).catch(() => {}); // some browsers do not know this permission name
  }

  const canRecord = Boolean(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);

  function releaseMic() {
    clearTimeout(readyTimer);
    equalizer.disconnect();
    if (stream) stream.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  function micErrorMessage(error) {
    if (error.name === 'NotAllowedError' || error.name === 'SecurityError') {
      return 'The microphone is blocked. Allow it in your browser settings, then try again.';
    }
    if (error.name === 'NotFoundError') return 'No microphone found. Connect one and try again.';
    if (error.name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.';
    return 'The microphone did not start. Try again.';
  }

  // Returns true when the press that asked for the mic may start recording at once.
  async function openMic() {
    const askedAt = performance.now();
    const alreadyAllowed = micPermission === 'granted';
    setState('requesting');
    try {
      // Echo cancellation is for calls: with nothing playing it only thins the voice. The browser's noise
      // suppression and auto gain stay on (they cannot be turned on where the browser lacks them).
      stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: true, autoGainControl: true },
      });
    } catch (error) {
      console.warn(TAG, error.name, error.message);
      setState('idle', micErrorMessage(error), 'error');
      return false;
    }
    return alreadyAllowed || performance.now() - askedAt < PROMPT_MS;
  }

  function waitForPress() {
    setState('ready', 'The microphone is on. Hold the bubble and speak.');
    readyTimer = setTimeout(() => {
      releaseMic();
      setState('idle');
    }, READY_MS);
  }

  // ---------- Recording ----------

  async function begin(currentPress) {
    if (state !== 'idle' && state !== 'ready') return;
    forgetDeleted();
    clearTimeout(readyTimer);

    if (!stream) {
      const mayStart = await openMic();
      if (!stream) return;
      const releasedLate = !currentPress.held && currentPress.duration >= TAP_MS;
      if (!mayStart || releasedLate) {
        waitForPress();
        return;
      }
    }
    startRecorder(!currentPress.held);
  }

  function startRecorder(handsFree) {
    const mimeType = MIME_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    let recorder;
    try {
      // 128 kbps: 3 minutes is about 3 MB, under the server's 4 MB limit (netlify/lib/voice.mjs).
      recorder = new MediaRecorder(stream, mimeType ? { mimeType, audioBitsPerSecond: AUDIO_BITS_PER_SECOND } : undefined);
      recorder.start(1000);
    } catch (error) {
      console.warn(TAG, error);
      releaseMic();
      setState('idle', 'Recording did not start. Try again.', 'error');
      return;
    }

    const currentTake = { recorder, chunks: [], frames: [], startedAt: performance.now(), handsFree, notice: '', wakeLock: null };
    take = currentTake;
    recorder.ondataavailable = (event) => { if (event.data && event.data.size) currentTake.chunks.push(event.data); };
    recorder.onerror = () => stopRecording(INTERRUPTED, 'error');
    recorder.onstop = () => finishRecording(currentTake);
    stream.getAudioTracks()[0].onended = () => stopRecording(INTERRUPTED, 'error');
    currentTake.limitTimer = setTimeout(() => {
      stopRecording('That is the ' + formatTime(maxSeconds) + ' limit. Check your message and send it.');
    }, maxSeconds * 1000);
    keepScreenOn(currentTake);

    equalizer.connect(stream);
    setState('recording', handsFree ? 'Recording. Tap the bubble to stop.' : 'Recording. Release to stop.', 'quiet');
  }

  // An iPhone that locks itself would end a hands-free recording.
  async function keepScreenOn(currentTake) {
    if (!navigator.wakeLock) return;
    try {
      const lock = await navigator.wakeLock.request('screen');
      if (take === currentTake) currentTake.wakeLock = lock;
      else lock.release();
    } catch (error) {
      // Not essential: refused in low power mode.
    }
  }

  function goHandsFree() {
    take.handsFree = true;
    updateLabel();
    status.textContent = 'Recording. Tap the bubble to stop.';
  }

  function updateRecordingTime() {
    const elapsed = (performance.now() - take.startedAt) / 1000;
    const left = maxSeconds - elapsed;
    const text = left <= COUNTDOWN_SECONDS ? formatTime(Math.ceil(left)) + ' left' : formatTime(elapsed);
    if (time.textContent !== text) time.textContent = text;
  }

  function stopRecording(notice, noticeKind) {
    if (state !== 'recording') return;
    clearTimeout(take.limitTimer);
    take.notice = notice || '';
    take.noticeKind = noticeKind;
    take.seconds = Math.min(maxSeconds, (performance.now() - take.startedAt) / 1000);
    setState('stopping');
    if (take.recorder.state === 'inactive') finishRecording(take);
    else take.recorder.stop();
  }

  function finishRecording(currentTake) {
    if (take !== currentTake) return;
    // The browser can stop the recorder by itself, before stopRecording runs.
    if (state === 'recording') {
      stopRecording(INTERRUPTED, 'error');
      return;
    }
    take = null;
    if (currentTake.wakeLock) currentTake.wakeLock.release().catch(() => {});
    releaseMic();

    const type = currentTake.recorder.mimeType || (currentTake.chunks[0] && currentTake.chunks[0].type) || 'audio/webm';
    const blob = new Blob(currentTake.chunks, { type });
    if (currentTake.seconds < MIN_SECONDS || !blob.size) {
      if (blob.size) setState('idle', 'Too short. Hold the bubble a little longer.');
      else setState('idle', 'Nothing was recorded. Try again.', 'error');
      return;
    }

    openReview({
      id: makeId(),
      blob,
      url: URL.createObjectURL(blob),
      seconds: currentTake.seconds,
      frames: currentTake.frames,
    }, currentTake.notice || 'Listen to your message, then send it below.', currentTake.noticeKind);
    // The bubble that had focus is now hidden; the player takes its place.
    const focused = document.activeElement;
    if (!focused || focused === document.body || focused === bubble) playButton.focus({ preventScroll: true });
    emit('recorded', { type: blob.type, size: blob.size, seconds: currentTake.seconds });
  }

  function makeId() {
    if (crypto.randomUUID) return crypto.randomUUID();
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5');
  }

  // ---------- Player ----------

  const audio = new Audio();
  audio.preload = 'auto';
  let findingDuration = false;

  audio.addEventListener('loadedmetadata', () => {
    if (Number.isFinite(audio.duration)) return;
    // Recorded files often carry no duration; jumping to the end makes the browser find it.
    findingDuration = true;
    audio.currentTime = 1e7;
  });
  audio.addEventListener('timeupdate', () => {
    if (findingDuration) {
      findingDuration = false;
      audio.currentTime = 0;
      return;
    }
    if (audio.paused) updateProgress();
  });
  audio.addEventListener('ended', () => {
    if (!findingDuration) audio.currentTime = 0;
  });
  // The playhead line stays hidden until the recording is first played or sought (voice-recorder.css).
  audio.addEventListener('play', () => player.classList.add('mod--started'));
  ['play', 'pause', 'ended', 'emptied'].forEach((name) => audio.addEventListener(name, () => {
    syncPlayState();
    equalizer.wake(); // its frame loop moves the playhead while the audio plays
  }));

  function syncPlayState() {
    const playing = !audio.paused && !audio.ended;
    playButton.setAttribute('aria-label', playing ? 'Pause' : 'Play');
    player.classList.toggle('mod--playing', playing);
  }

  function togglePlayback() {
    if (!audio.paused) {
      audio.pause();
      return;
    }
    audio.play().catch((error) => {
      if (error.name === 'AbortError') return;
      console.warn(TAG, error);
      const message = 'This browser cannot play the recording, but you can still send it.';
      status.textContent = message;
      showToast(message, { sticky: true });
    });
  }

  function openReview(nextRecording, message, kind) {
    recording = nextRecording;
    audio.src = recording.url;
    player.classList.remove('mod--started'); // a new recording hides the playhead again
    syncPlayState(); // a new source never starts playing by itself
    durationText.textContent = formatTime(recording.seconds);
    seek.setAttribute('aria-valuemax', String(Math.floor(recording.seconds)));
    setState('review', message, kind);
    drawWave(); // needs the panel visible to know its width
    updateProgress(0);
  }

  function drawWave() {
    const rootSize = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const step = Math.max(MIN_WAVE_STEP, WAVE_STEP_REM * rootSize);
    const barCount = Math.min(maxWaveBars, Math.max(1, Math.floor(wave.clientWidth / step)));
    const loudness = (levels) => levels.reduce((sum, level) => sum + level, 0) / levels.length;
    const secondsPerBar = recording.seconds / barCount;
    const peaks = Array.from({ length: barCount }, (_, index) => {
      const from = index * secondsPerBar;
      const inside = recording.frames.filter((item) => item.seconds >= from && item.seconds < from + secondsPerBar);
      if (inside.length) return Math.max(...inside.map((item) => loudness(item.levels)));
      // A short recording has fewer measurements than bars.
      const nearest = frameAt(from);
      return nearest ? loudness(nearest) : 0;
    });
    const loudest = Math.max(0.05, ...peaks);
    wave.replaceChildren(...peaks.map((peak) => {
      const bar = document.createElement('span');
      bar.className = 'voice__wave-bar';
      bar.style.setProperty('--voice-level', (peak / loudest).toFixed(3));
      return bar;
    }));
  }

  function updateProgress(forcedSeconds) {
    if (!recording || findingDuration) return;
    const total = recording.seconds;
    const seconds = Math.min(total, Math.max(0, forcedSeconds === undefined ? audio.currentTime : forcedSeconds));
    const progress = total ? seconds / total : 0;
    player.style.setProperty('--voice-progress', progress.toFixed(5)); // moves the playhead
    const playedBars = Math.round(progress * wave.children.length);
    Array.from(wave.children).forEach((bar, index) => {
      bar.classList.toggle('mod--played', index < playedBars);
    });
    const text = formatTime(seconds);
    if (currentTimeText.textContent !== text) currentTimeText.textContent = text;
    seek.setAttribute('aria-valuenow', String(Math.floor(seconds)));
    seek.setAttribute('aria-valuetext', text + ' of ' + formatTime(total));
    placeCurrentTime(progress);
  }

  // The current time hangs under the playhead and stays inside the player at both ends.
  function placeCurrentTime(progress) {
    const row = currentTimeText.parentElement;
    const rowBox = row.getBoundingClientRect();
    const trackBox = seek.getBoundingClientRect();
    const left = trackBox.left - rowBox.left + progress * trackBox.width;
    const x = Math.min(Math.max(0, left), Math.max(0, rowBox.width - currentTimeText.offsetWidth));
    currentTimeText.style.setProperty('--voice-time-x', x.toFixed(1) + 'px');
  }

  // ---------- Seeking: click, drag or keys on the waveform ----------

  function seekTo(seconds) {
    if (!recording || findingDuration) return;
    const target = Math.min(recording.seconds, Math.max(0, seconds));
    player.classList.add('mod--started');
    try {
      audio.currentTime = target;
    } catch (error) {
      console.warn(TAG, 'Seeking failed:', error);
    }
    updateProgress(target);
  }

  function secondsAt(clientX) {
    const box = seek.getBoundingClientRect();
    const ratio = box.width ? (clientX - box.left) / box.width : 0;
    return Math.min(1, Math.max(0, ratio)) * recording.seconds;
  }

  let seekPointer = null;
  seek.addEventListener('pointerdown', (event) => {
    if (!recording || event.button > 0) return;
    seekPointer = event.pointerId;
    try { seek.setPointerCapture(event.pointerId); } catch (error) { /* the pointer is already gone */ }
    seekTo(secondsAt(event.clientX));
    event.preventDefault(); // stops text selection; focus is moved by hand
    seek.focus({ preventScroll: true });
  });
  seek.addEventListener('pointermove', (event) => {
    if (event.pointerId === seekPointer) seekTo(secondsAt(event.clientX));
  });
  const endSeek = (event) => { if (event.pointerId === seekPointer) seekPointer = null; };
  ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((type) => seek.addEventListener(type, endSeek));

  seek.addEventListener('keydown', (event) => {
    if (!recording) return;
    const now = Math.min(recording.seconds, audio.currentTime);
    const moves = {
      ArrowRight: now + SEEK_STEP, ArrowUp: now + SEEK_STEP,
      ArrowLeft: now - SEEK_STEP, ArrowDown: now - SEEK_STEP,
      PageUp: now + PAGE_STEP, PageDown: now - PAGE_STEP,
      Home: 0, End: recording.seconds,
    };
    if (!(event.key in moves)) return;
    event.preventDefault();
    seekTo(moves[event.key]);
  });

  // The number of bars and the place of the current time follow the player's width.
  if ('ResizeObserver' in window) {
    new ResizeObserver(() => {
      if (!recording || player.hidden) return;
      drawWave();
      updateProgress();
    }).observe(player);
  }

  setupVolumeControl(audio, {
    root: player, group: volumeGroup, slider: volumeSlider, down: volumeDown, up: volumeUp, status,
    levelProperty: '--voice-volume',
  });

  function closePlayer() {
    audio.pause();
    audio.removeAttribute('src');
    audio.load();
    findingDuration = false;
    // load() can drop the pause event, so the button would keep showing Pause.
    syncPlayState();
  }

  // ---------- Delete and undo ----------

  function forgetDeleted() {
    if (deleted) URL.revokeObjectURL(deleted.url);
    deleted = null;
  }

  function deleteRecording() {
    if (state !== 'review') return;
    const removed = recording;
    closePlayer();
    recording = null;
    setState('idle');
    deleted = removed;
    status.textContent = 'Recording deleted.';
    showToast('Recording deleted.', { duration: UNDO_MS, undo: true });
    bubble.focus({ preventScroll: true });
  }

  function undoDelete() {
    if (state !== 'idle' || !deleted) return;
    const restored = deleted;
    deleted = null;
    openReview(restored, 'Your recording is back.');
    playButton.focus({ preventScroll: true });
  }

  // ---------- Sending ----------

  // A light check for typos; the server decides.
  function isContact(value) {
    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);
    const isTelegram = /^(?:(?:https?:\/\/)?(?:t|telegram)\.me\/|@)?[a-z]\w{4,31}\/?$/i.test(value);
    const isPhone = /^\+?[\d\s()-]+$/.test(value) && /^\d{9,15}$/.test(value.replace(/\D/g, ''));
    return isEmail || isTelegram || isPhone;
  }

  function showContactError(message) {
    contactError.textContent = message;
    contactError.hidden = !message;
    contactInput.setAttribute('aria-invalid', message ? 'true' : 'false');
  }

  function sendErrorMessage(code, httpStatus) {
    if (httpStatus === 429) return 'Too many messages in a row. Wait a minute and try again.';
    if (code === 'too_large') return 'The recording is too large. Record a shorter one.';
    if (code === 'invalid_audio') return 'The recording is damaged. Record it again.';
    return 'The message was not sent. Your recording is still here, so try again.';
  }

  async function send() {
    if (state !== 'review') return;
    const contact = contactInput.value.trim();
    if (!isContact(contact)) {
      showContactError(CONTACT_MESSAGE);
      contactInput.focus();
      return;
    }
    showContactError('');
    audio.pause();
    contactInput.blur(); // closes the phone keyboard, which would cover the toast
    setState('sending', 'Sending your message.', 'quiet');

    const body = new FormData();
    body.append('audio', recording.blob, 'voice-message');
    body.append('contact', contact);
    body.append('duration', recording.seconds.toFixed(1));
    body.append('id', recording.id);
    body.append('website', honeypot ? honeypot.value : '');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), SEND_TIMEOUT_MS);
    let response = null;
    let result = {};
    try {
      response = await fetch(endpoint, { method: 'POST', body, signal: controller.signal });
      result = await response.json();
    } catch (error) {
      console.warn(TAG, error);
    } finally {
      clearTimeout(timeout);
    }

    if (response && response.ok && result.ok) {
      closePlayer();
      URL.revokeObjectURL(recording.url);
      recording = null;
      // The bubble is back at once for the next message; the toast confirms this one went out.
      setState('idle', 'Message sent. We will reply to ' + contact + '.');
      bubble.focus({ preventScroll: true });
      emit('sent', { emailed: result.emailed });
      return;
    }

    if (result.error === 'invalid_contact') {
      setState('review');
      showContactError(CONTACT_MESSAGE);
      contactInput.focus();
      return;
    }
    setState('review', sendErrorMessage(result.error, response && response.status), 'error');
    sendButton.focus({ preventScroll: true });
    emit('senderror', { error: result.error || 'network', status: response ? response.status : 0 });
  }

  // ---------- Events ----------

  // Capture phase on the block, so no control below sees a press made during guardSwap().
  // Each ignored press restarts the wait, so a burst of clicks never gets through.
  root.addEventListener('pointerdown', (event) => {
    if (!guarded()) return;
    guardSwap();
    event.preventDefault(); // also stops the mouse from focusing a field
    event.stopPropagation();
  }, true);
  root.addEventListener('click', (event) => {
    if (!guarded() || event.detail === 0) return; // detail 0: Enter, Space or a screen reader
    event.preventDefault(); // a submit button must not send the form
    event.stopPropagation();
  }, true);

  bubble.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary) return;
    press = { at: performance.now(), held: true, duration: 0 };
    if (state !== 'idle' && state !== 'ready') return;
    bubble.setPointerCapture(event.pointerId);
    begin(press);
  });

  function endPress(event) {
    if (!press || !press.held) return;
    press.held = false;
    press.duration = performance.now() - press.at;
    equalizer.resume(); // a touch counts as a user gesture only when it ends
    if (state !== 'recording') return;

    if (take.handsFree) {
      if (event.type === 'pointerup') stopRecording();
    } else if (press.duration < TAP_MS || event.type === 'pointercancel') {
      goHandsFree();
    } else {
      stopRecording();
    }
  }
  bubble.addEventListener('pointerup', endPress);
  bubble.addEventListener('pointercancel', endPress);

  bubble.addEventListener('click', (event) => {
    if (event.detail > 0) return; // pointer presses are handled by pointerdown and pointerup
    if (state === 'recording') stopRecording();
    else begin({ held: false, duration: 0 }); // keyboard and screen readers record hands-free
  });
  bubble.addEventListener('keydown', (event) => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
  });
  bubble.addEventListener('contextmenu', (event) => event.preventDefault());

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) return;
    if (state === 'ready') {
      releaseMic();
      setState('idle');
    }
    stopRecording('Recording stopped because the page was hidden. Check it before sending.', 'error');
  });

  if (reducedMotion.addEventListener) reducedMotion.addEventListener('change', equalizer.wake);

  playButton.addEventListener('click', togglePlayback);
  // Focus moves to Play when a recording stops; a key still held from stopping it must not start playback.
  playButton.addEventListener('keydown', (event) => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault();
  });

  review.addEventListener('submit', (event) => {
    event.preventDefault();
    event.stopPropagation(); // keep Webflow's own form handler away
    send();
  });
  contactInput.addEventListener('input', () => showContactError(''));
  deleteButton.addEventListener('click', deleteRecording);
  undoButton.addEventListener('click', undoDelete);

  toast.hidden = true;
  showContactError('');
  syncPlayState();
  if (canRecord) {
    setState('idle');
  } else {
    setState('unsupported');
    showWhenSeen('This browser cannot record audio. Open the page in Safari or Chrome.');
  }
})();
