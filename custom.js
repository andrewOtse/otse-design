// Otse.design — custom JS для Webflow

(function () {
  const list = document.querySelector('.services-list');
  if (!list) return;

  const tabletDown = window.matchMedia('(max-width: 991px)');
  const timelines = new WeakMap(); // .service-popup-holder -> gsap timeline

  function getTimeline(context) {
    if (!window.gsap) return null;
    let tl = timelines.get(context.holder);
    if (tl) return tl;

    const labels = context.holder.querySelectorAll('.s-popup-label-w');
    if (!labels.length) return null;

    tl = gsap.timeline({ paused: true }).to(labels, {
      scale: 1,
      duration: 0.3,
      delay: 0.3,
      stagger: 0.05,
      ease: 'power1.out',
    });

    timelines.set(context.holder, tl);
    return tl;
  }

  function resolveFromTrigger(trigger) {
    const targetId = trigger.getAttribute('data-service-trigger');
    const popup = targetId ? document.getElementById(targetId) : null;
    if (!popup) {
      console.warn('[service-popup] Не знайдено popup для тригера:', trigger);
      return null;
    }
    const holder = popup.closest('.service-popup-holder');
    if (!holder) {
      console.warn('[service-popup] Popup не обгорнутий у .service-popup-holder:', popup);
      return null;
    }
    return { trigger, popup, holder };
  }

  function getActiveContext() {
    const holder = document.querySelector('.service-popup-holder.active');
    if (!holder) return null;
    const popup = holder.querySelector('[data-service-popup]');
    if (!popup) return null;
    const trigger = document.querySelector('[data-service-trigger="' + popup.id + '"]');
    if (!trigger) return null;
    return { trigger, popup, holder };
  }

  function close(context) {
    context.holder.classList.remove('active');
    context.trigger.classList.remove('active');
    context.popup.setAttribute('aria-hidden', 'true');
    context.trigger.setAttribute('aria-expanded', 'false');

    const tl = timelines.get(context.holder);
    if (tl) tl.pause(0);
  }

  function open(context, focusPopup) {
    if (focusPopup === undefined) focusPopup = true;
    context.holder.classList.add('active');
    context.trigger.classList.add('active');
    context.popup.setAttribute('aria-hidden', 'false');
    context.trigger.setAttribute('aria-expanded', 'true');

    const tl = getTimeline(context);
    if (tl) tl.play(0);

    if (focusPopup) {
      context.popup.style.setProperty('outline', 'none', 'important');
      context.holder.style.setProperty('outline', 'none', 'important');
      context.popup.focus({ preventScroll: true });
      context.popup.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  function handleTriggerClick(trigger) {
    const target = resolveFromTrigger(trigger);
    if (!target) return;

    const current = getActiveContext();
    const reopeningSame = current && current.trigger === trigger;

    if (reopeningSame) {
      if (!tabletDown.matches) close(current);
      return;
    }

    if (current) close(current);

    open(target);
  }

  list.addEventListener('click', function (e) {
    const trigger = e.target.closest('[data-service-trigger]');
    if (trigger) handleTriggerClick(trigger);
  });

  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    if (tabletDown.matches) return;
    const current = getActiveContext();
    if (!current) return;
    close(current);
    current.trigger.focus();
  });

  document.addEventListener('click', function (e) {
    if (tabletDown.matches) return;
    const current = getActiveContext();
    if (!current) return;
    if (current.holder.contains(e.target)) return;
    if (e.target.closest('[data-service-trigger]')) return;
    close(current);
    current.trigger.focus();
  });

  function openFirstByDefault() {
    if (!tabletDown.matches) return;
    if (getActiveContext()) return;
    const firstTrigger = list.querySelector('[data-service-trigger]');
    if (!firstTrigger) return;
    const target = resolveFromTrigger(firstTrigger);
    if (target) open(target, false);
  }

  document.addEventListener('click', function (e) {
    if (tabletDown.matches) return;
    const closeBtn = e.target.closest('[data-popup-btn="close"]');
    if (!closeBtn) return;
    const holder = closeBtn.closest('.service-popup-holder');
    if (!holder || !holder.classList.contains('active')) return;
    const current = getActiveContext();
    if (!current || current.holder !== holder) return;
    close(current);
    current.trigger.focus();
  });

  openFirstByDefault();
})();

// Voice message block. The module and its API live on the same host as this file.
(function () {
  if (!document.querySelector('[data-voice]')) return;

  // An inline copy of this file has no script URL, so it falls back to the production host.
  const scriptUrl = (document.currentScript && document.currentScript.src) || 'https://otse-design.netlify.app/custom.js';

  import(new URL('voice-recorder.js', scriptUrl).href).catch(function (error) {
    console.warn('[voice-recorder] Could not load the module:', error);
  });
})();

// Video player. The module lives next to this file; see README.md ("Відеоплеєр").
(function () {
  if (!document.querySelector('[data-video-player]')) return;

  const scriptUrl = (document.currentScript && document.currentScript.src) || 'https://otse-design.netlify.app/custom.js';

  import(new URL('video-player.js', scriptUrl).href).catch(function (error) {
    console.warn('[video-player] Could not load the module:', error);
  });
})();

// Magazine section on Home.
(function () {
  if (!document.querySelector('[data-magazine]')) return;

  const scriptUrl = (document.currentScript && document.currentScript.src) || 'https://otse-design.netlify.app/custom.js';

  import(new URL('magazine.js', scriptUrl).href).catch(function (error) {
    console.warn('[magazine] Could not load the module:', error);
  });
})();
