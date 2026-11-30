/* Hills Artesian — cinematic scroll motion engine + FX
 * Choreography ported from MotionSites "mostar-guide": sticky scroll rig,
 * pointer parallax, segment enter/exit easing, and an infinite partner slider.
 * FX layer: mist drift, water droplets, mountain parallax, spring-animated bottle.
 * All motion is spring / lerp driven. No CSS @keyframes.
 * Honours prefers-reduced-motion.
 */
(function () {
  /* ---------- DOM refs ---------- */
  const section = document.querySelector('.cinema-scroll');
  const sourceScene = document.querySelector('.source-scene');
  const root = document.documentElement;
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const track = document.querySelector('.partners-track');
  const controls = document.querySelector('.partners-controls');
  const btnPrev = document.querySelector('.partner-prev');
  const btnNext = document.querySelector('.partner-next');
  const originalCards = document.querySelectorAll('.partner-card');

  /* ---------- FX state ---------- */
  const mist = [
    { el: document.querySelector('.m1'), x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 },
    { el: document.querySelector('.m2'), x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 },
    { el: document.querySelector('.m3'), x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0 },
  ];
  const mountainFar = { x: 0, y: 0, vx: 0, vy: 0, scale: 1, vscale: 0 };
  const mountainNear = { x: 0, y: 0, vx: 0, vy: 0, scale: 1, vscale: 0 };
  const bottle = { x: 0, y: 0, vy: 0, rot: 0, vrot: 0, ry: 0, vry: 0, rx: 0, vrx: 0 };
  let sceneY = 0;
  let sceneTargetY = 0;
  const bottleWrap = document.querySelector('.bottle-wrap');
  const bottleStage = document.querySelector('.bottle-stage');
  const interactionHint = document.querySelector('.interaction-hint');
  const drag = {
    active: false, id: null, startX: 0, startY: 0, lastX: 0, lastY: 0,
    baseRy: 0, baseRx: 0, targetRy: 0, targetRx: 0, vx: 0, moved: 0
  };
  let spin = 0, spinV = 0, tiltXOffset = 0;
  let autoSpin = 0, bounce = 0, bounceV = 0;
  const fall = { x: 0, vx: 0 };
  const ripples = [0, 1, 2].map(function (_, i) {
    return { phase: i * 1.05, s: 1, sv: 0, o: .3, ov: 0, z: 0, zv: 0 };
  });
  const drops = [];
  const COARSE = matchMedia('(pointer: coarse)').matches;
  const DROP_COUNT = COARSE ? 6 : 14;
  const FX_INTERVAL = COARSE ? 1000 / 30 : 1000 / 60;
  let heroVisible = true, lastFx = 0;
  if ('IntersectionObserver' in window) {
    const heroEl = document.querySelector('.hero-stage');
    if (heroEl) {
      new IntersectionObserver(function (entries) {
        heroVisible = entries[0].isIntersecting;
      }, { rootMargin: '120px' }).observe(heroEl);
    }
  }

  let targetMouseX = 0, targetMouseY = 0;
  let mouseX = 0, mouseY = 0;
  let targetScroll = 0, smoothScroll = 0;
  let initialized = false, rafPending = false, rafId = null;
  let rafFx = null;
  let partnerCards, originalPartnerCount = originalCards.length, activePartner = originalPartnerCount;

  /* ---------- Math helpers ---------- */
  function clamp(v, min = 0, max = 1) { return Math.min(max, Math.max(min, v)); }
  function smoothstep(e0, e1, v) { const x = clamp((v - e0) / (e1 - e0)); return x * x * (3 - 2 * x); }
  function lerp(a, b, t) { return a + (b - a) * t; }
  /* Cache CSS variable writes: an unchanged value never triggers style recalc. */
  const varCache = Object.create(null);
  function setVar(name, value) {
    const v = String(value);
    if (varCache[name] === v) return;
    varCache[name] = v;
    root.style.setProperty(name, v);
  }
  function segmentInOut(s, a, b, c, d) {
    const enter = smoothstep(a, b, s), exit = smoothstep(c, d, s);
    return { enter, exit, active: enter * (1 - exit) };
  }
  /* Spring: val -> target, returns { val, vel } */
  function spring(val, target, vel, stiffness = 0.09, damping = 0.88) {
    const acc = (target - val) * stiffness;
    vel = (vel + acc) * damping;
    return { val: val + vel, vel };
  }
  function getScrollDistance() {
    return clamp(-section.getBoundingClientRect().top, 0, section.offsetHeight - window.innerHeight);
  }

  /* ---------- Droplet lifecycle ---------- */
  function initDrops() {
    const container = document.querySelector('.droplets');
    if (!container) return;
    for (let i = 0; i < DROP_COUNT; i++) {
      const el = document.createElement('div');
      el.className = 'drop';
      const w = 1.5 + Math.random() * 2.5;
      const h = 3 + Math.random() * 5;
      el.style.width = w + 'px';
      el.style.height = h + 'px';
      el.style.left = (12 + Math.random() * 76) + '%';
      el.style.top = (10 + Math.random() * 55) + '%';
      container.appendChild(el);
      drops.push({
        el, x: 0, y: 0, vy: 0, life: Math.random(),
        lifeSpeed: 0.0012 + Math.random() * 0.0028,
        active: Math.random() > 0.45,
        spawnX: 12 + Math.random() * 76,
      });
    }
  }

  /* ---------- Scroll-driven motion (existing engine) ---------- */
  function update() {
    targetScroll = getScrollDistance();
    if (!initialized || reduceMotion.matches) { smoothScroll = targetScroll; initialized = true; }
    else { smoothScroll = lerp(smoothScroll, targetScroll, 0.14); }
    if (Math.abs(smoothScroll - targetScroll) < 0.08) smoothScroll = targetScroll;

    mouseX = lerp(mouseX, targetMouseX, 0.12);
    mouseY = lerp(mouseY, targetMouseY, 0.12);

    const frame2 = segmentInOut(smoothScroll, 560, 900, 1300, 1620);
    const frame3 = segmentInOut(smoothScroll, 1760, 2140, 2540, 2700);
    const progress = clamp(smoothScroll / 2700);
    const introExit = smoothstep(90, 650, smoothScroll);
    const partnersEnterRaw = smoothstep(2760, 3560, smoothScroll);
    const partnersEnter = Math.pow(partnersEnterRaw, 1.55);
    const partnersControlsEnter = smoothstep(3360, 3660, smoothScroll);
    const blurActive = clamp(frame2.active + frame3.active);
    const frame2Opacity = frame2.active * (1 - frame3.enter);
    const splitDrift = Math.pow(frame2.enter, 1.5);
    const panel2Opacity = frame2.active * (1 - frame2.exit);
    const panel3Opacity = frame3.active * (1 - frame3.exit);
    const backScale = 0.76 + progress * 0.2 + frame2.enter * 0.18 + frame3.enter * 0.16;
    const sharedHeroY = progress * -74;
    const sharedHeroScale = progress * 0.23;
    const partnersScreenTop = Math.min(220, Math.max(112, window.innerHeight * 0.19)) - 50;
    const partnersParentTop = window.innerHeight - (window.innerHeight - partnersScreenTop) / backScale;

    setVar('--mx', reduceMotion.matches ? 0 : mouseX.toFixed(4));
    setVar('--my', reduceMotion.matches ? 0 : mouseY.toFixed(4));
    setVar('--back-opacity', 1 - frame2.active * 0.06);
    setVar('--back-x', mouseX * -12 + 'px');
    setVar('--back-y', mouseY * -4 + 'px');
    setVar('--back-scale', backScale);
    setVar('--four-y', 10 + progress * 10 + 'vh');
    setVar('--four-scale', 0.78 + progress * 0.16);
    setVar('--bazaar-y', 20 - progress * 8 + 'vh');
    setVar('--blur-px', blurActive * 14 + 'px');
    setVar('--back-brightness', 1 - blurActive * 0.255);
    setVar('--bazaar-blur-px', frame2.active * 14 + 'px');
    setVar('--bazaar-brightness', 1 - frame2.active * 0.255 - frame3.active * 0.06);
    setVar('--bazaar-saturation', 1 + frame3.active * 0.18);
    setVar('--shade-opacity', '1');
    setVar('--shade-z', frame2.active > 0.02 ? '2' : '0');
    setVar('--shade-top-alpha', blurActive * 0.465);
    setVar('--shade-mid-alpha', blurActive * 0.42);
    setVar('--shade-bottom-alpha', blurActive * 0.51);

    setVar('--title-y', introExit * -210 + 'px');
    setVar('--title-scale', 1 - introExit * 0.08);
    setVar('--title-opacity', 1 - introExit);

    setVar('--bridge-x', 'calc(-50% + ' + mouseX * 18 + 'px)');
    setVar('--bridge-y', mouseY * 8 + sharedHeroY - frame2.exit * 760 + 'px');
    setVar('--bridge-bottom', 5 - frame2.enter * 13 + 'vh');
    setVar('--bridge-width', 67.2 + frame2.enter * 37.8 + 'vw');
    setVar('--bridge-scale', 1.02 + sharedHeroScale + frame2.exit * 0.46);

    setVar('--split-left-x', 'calc(-50% + ' + (-splitDrift * 46) + 'vw + ' + mouseX * 22 + 'px)');
    setVar('--split-left-y', mouseY * 10 + sharedHeroY - splitDrift * 180 + 'px');
    setVar('--split-left-scale', 1 + sharedHeroScale + frame2.enter * 0.74);
    setVar('--split-right-x', 'calc(-50% + ' + (splitDrift * 46) + 'vw + ' + mouseX * 22 + 'px)');
    setVar('--split-right-y', mouseY * 10 + sharedHeroY - splitDrift * 180 + 'px');
    setVar('--split-right-scale', 1 + sharedHeroScale + frame2.enter * 0.74);

    setVar('--frame2-opacity', frame2Opacity);
    setVar('--frame2-x', 'calc(-50% + ' + mouseX * 10 + 'px)');
    setVar('--frame2-y', 'calc(-50% + ' + (mouseY * 8 - frame2.exit * 150) + 'px)');
    setVar('--frame2-scale', 1.06 + frame2.enter * 0.08 + frame2.exit * 0.08);

    setVar('--intro-copy-y', introExit * 90 + 'px');
    setVar('--intro-copy-opacity', 1 - introExit);
    if (sourceScene) {
      const r = sourceScene.getBoundingClientRect();
      const p = clamp((window.innerHeight - r.top) / (window.innerHeight + r.height));
      sceneTargetY = (p - 0.5) * -36;
      sceneY = reduceMotion.matches ? sceneTargetY : lerp(sceneY, sceneTargetY, 0.08);
      setVar('--scene-y', sceneY.toFixed(2) + 'px');
    }
    setVar('--panel2-opacity', panel2Opacity);
    setVar('--panel2-y', 'calc(-50% + ' + (-frame2.exit * 86 + (1 - frame2.enter) * 58) + 'px)');
    setVar('--panel3-opacity', panel3Opacity);
    setVar('--panel3-y', 'calc(-50% + ' + (-frame3.exit * 86 + (1 - frame3.enter) * 58) + 'px)');

    setVar('--partners-opacity', partnersEnter);
    setVar('--partners-controls-opacity', partnersControlsEnter);
    if (controls) controls.classList.toggle('is-ready', partnersControlsEnter > 0.98);
    setVar('--partners-visibility', partnersEnter > 0.01 ? 'visible' : 'hidden');
    setVar('--partners-y', '0px');
    setVar('--partners-enter-x', (1 - partnersEnter) * 420 + 'vw');
    setVar('--partners-scale', 1 / backScale);
    setVar('--partners-top', partnersParentTop + 'px');
    setVar('--partners-screen-top', partnersScreenTop + 'px');

    if (Math.abs(smoothScroll - targetScroll) > 0.08 ||
        Math.abs(mouseX - targetMouseX) > 0.001 ||
        Math.abs(mouseY - targetMouseY) > 0.001) {
      requestTick();
    }
  }

  /* ---------- FX loop: gated to visible hero, throttled on touch ---------- */
  function fxTick(now) {
    rafFx = requestAnimationFrame(fxTick);
    if (document.hidden || !heroVisible) return;
    if (reduceMotion.matches && !drag.active && Math.abs(spinV) < 0.01 && Math.abs(bounce) < 0.1 && Math.abs(bounceV) < 0.01) return;
    if (now - lastFx < FX_INTERVAL) return;
    const dt = lastFx ? Math.min((now - lastFx) / 1000, 0.05) : 1 / 60;
    lastFx = now;
    const t = now * 0.001;
    const auto = !reduceMotion.matches;
    if (auto && !drag.active) autoSpin += dt * 16; /* continuous 3D turn, ~22.5s/rev */

    /* Mouse-smoothed values for FX */
    mouseX = lerp(mouseX, targetMouseX, auto ? 0.10 : 0);
    mouseY = lerp(mouseY, targetMouseY, auto ? 0.10 : 0);

    if (auto) {
      /* --- Mist blobs: slow drifting springs toward wandering targets --- */
      mist.forEach(function (m, i) {
        const wander = Math.sin(t * (0.7 + i * 0.4) + i) * 40;
        m.tx = wander;
        m.ty = Math.cos(t * (0.5 + i * 0.3) + i) * 30;
        const sx = spring(m.x, m.tx, m.vx, 0.05, 0.90);
        const sy = spring(m.y, m.ty, m.vy, 0.05, 0.90);
        m.x = sx.val; m.vx = sx.vel;
        m.y = sy.val; m.vy = sy.vel;
        setVar('--m' + (i + 1) + '-x', m.x.toFixed(2) + 'px');
        setVar('--m' + (i + 1) + '-y', m.y.toFixed(2) + 'px');
      });

      /* --- Mountain parallax (slow, layered) --- */
      const sfx = spring(mountainFar.x, mouseX * -20, mountainFar.vx, 0.03, 0.92);
      const sfy = spring(mountainFar.y, mouseY * -8, mountainFar.vy, 0.03, 0.92);
      mountainFar.x = sfx.val; mountainFar.vx = sfx.vel;
      mountainFar.y = sfy.val; mountainFar.vy = sfy.vel;
      setVar('--mt-far-x', mountainFar.x.toFixed(2) + 'px');
      setVar('--mt-far-y', mountainFar.y.toFixed(2) + 'px');

      const snx = spring(mountainNear.x, mouseX * -45, mountainNear.vx, 0.04, 0.90);
      const sny = spring(mountainNear.y, mouseY * -16, mountainNear.vy, 0.04, 0.90);
      mountainNear.x = snx.val; mountainNear.vx = snx.vel;
      mountainNear.y = sny.val; mountainNear.vy = sny.vel;
      setVar('--mt-near-x', mountainNear.x.toFixed(2) + 'px');
      setVar('--mt-near-y', mountainNear.y.toFixed(2) + 'px');
    }

    /* --- Bottle: auto 3D spin, bounce, drag inertia, moving specular sheen --- */
    bounceV += -bounce * 0.12;
    bounceV *= 0.86;
    bounce += bounceV;
    const bobTarget = (auto ? -Math.pow(Math.sin(t * 1.15), 2) * 12 : 0) + bounce;
    const sb = spring(bottle.y, bobTarget, bottle.vy, 0.09, 0.86);
    bottle.y = sb.val; bottle.vy = sb.vel;
    const sr = spring(bottle.rot, auto ? mouseX * 6 : 0, bottle.vrot, 0.06, 0.86);
    bottle.rot = sr.val; bottle.vrot = sr.vel;

    let ryTarget, rxTarget, ryStiff = 0.07, ryDamp = 0.86;
    if (drag.active) {
      ryTarget = drag.targetRy;
      rxTarget = drag.targetRx;
      ryStiff = 0.24; ryDamp = 0.72;
    } else {
      spinV *= 0.95;
      spin += spinV;
      if (Math.abs(spinV) < 0.01) spinV = 0;
      ryTarget = (auto ? autoSpin + mouseX * 16 : 0) + spin;
      rxTarget = (auto ? mouseY * -8 + Math.sin(t * 0.8) * 3 : 0) + tiltXOffset;
    }
    const sry = spring(bottle.ry, ryTarget, bottle.vry, ryStiff, ryDamp);
    bottle.ry = sry.val; bottle.vry = sry.vel;
    const srx = spring(bottle.rx, rxTarget, bottle.vrx, ryStiff, ryDamp);
    bottle.rx = srx.val; bottle.vrx = srx.vel;

    setVar('--bottle-y', bottle.y.toFixed(2) + 'px');
    setVar('--bottle-rot', bottle.rot.toFixed(2) + 'deg');
    setVar('--bottle-ry', bottle.ry.toFixed(2) + 'deg');
    setVar('--bottle-rx', bottle.rx.toFixed(2) + 'deg');
    setVar('--sheen-x', (28 + (auto ? mouseX : 0) * 24).toFixed(1) + '%');
    setVar('--cond-x', (auto ? Math.sin(t * 0.7) * 2 : 0).toFixed(2) + 'px');
    setVar('--cond-y', (auto ? Math.cos(t * 0.5) * 2 : 0).toFixed(2) + 'px');
    setVar('--side-l-x', (auto ? Math.sin(t * 0.6) * 6 + mouseX * -8 : 0).toFixed(2) + 'px');
    setVar('--side-l-y', (auto ? Math.cos(t * 0.5) * 5 : 0).toFixed(2) + 'px');
    setVar('--side-r-x', (auto ? Math.cos(t * 0.65) * 6 + mouseX * 8 : 0).toFixed(2) + 'px');
    setVar('--side-r-y', (auto ? Math.sin(t * 0.55) * 5 : 0).toFixed(2) + 'px');

    if (auto) {
      /* --- Waterfall sway + pool ripples (smooth sine, spring-filtered) --- */
      const sf = spring(fall.x, Math.sin(t * 0.9) * 3 + mouseX * 4, fall.vx, 0.035, 0.93);
      fall.x = sf.val; fall.vx = sf.vel;
      setVar('--wf-sway', fall.x.toFixed(2) + 'px');
      setVar('--foam-opacity', (0.66 + Math.sin(t * 1.7) * 0.08).toFixed(3));
      const rp = (Math.sin(t * 1.05) + 1) / 2;
      setVar('--ripple-scale', (0.9 + rp * 0.3).toFixed(3));
      setVar('--ripple-opacity', (0.3 + (1 - rp) * 0.35).toFixed(3));
      const energy = Math.min(1, Math.abs(spinV) * 0.09 + (drag.active ? 0.35 : 0));
      ripples.forEach(function (r, i) {
        const w = (Math.sin(t * 1.05 - r.phase) + 1) / 2;
        const ss = spring(r.s, 0.82 + w * 0.46 + i * 0.12 + energy * 0.18, r.sv, 0.07, 0.88);
        r.s = ss.val; r.sv = ss.vel;
        const so = spring(r.o, 0.18 + (1 - w) * 0.34 + energy * 0.16, r.ov, 0.06, 0.9);
        r.o = so.val; r.ov = so.vel;
        const sz = spring(r.z, Math.sin(t * 1.05 - r.phase + 0.9) * (12 + energy * 14), r.zv, 0.05, 0.9);
        r.z = sz.val; r.zv = sz.vel;
        const n = i + 1;
        setVar('--ripple' + n + '-scale', r.s.toFixed(3));
        setVar('--ripple' + n + '-opacity', r.o.toFixed(3));
        setVar('--ripple' + n + '-z', r.z.toFixed(2) + 'px');
      });
      setVar('--ripple-tilt', (62 + Math.sin(t * 0.6) * 5).toFixed(2) + 'deg');

      /* --- Water droplets: drip down, fade, respawn --- */
      drops.forEach(function (d) {
        d.life += d.lifeSpeed;
        if (d.life > 1) {
          d.life = 0;
          d.active = Math.random() > 0.5;
          d.x = d.spawnX;
          d.y = -18 - Math.random() * 12;
          d.vy = 0;
        }
        if (d.active) {
          d.vy += 0.22;
          d.y += d.vy;
          d.el.style.opacity = 0.35 + 0.55 * (1 - d.life);
          d.el.style.transform = 'translate(' + d.x + '%, ' + d.y.toFixed(1) + 'px)';
        } else {
          d.el.style.opacity = 0;
        }
      });
    }
  }

  function requestTick() {
    if (rafPending) return;
    rafPending = true;
    rafId = requestAnimationFrame(function () {
      rafPending = false;
      update();
    });
  }

  /* ---------- Partner slider (guarded: markup may be absent) ---------- */
  const hasSlider = !!track;
  function updatePartnerSlider() {
    if (!hasSlider || !partnerCards || !partnerCards[0]) return;
    const cardWidth = partnerCards[0].offsetWidth;
    const gap = parseFloat(getComputedStyle(track).columnGap || '0');
    setVar('--partners-shift', -(cardWidth + gap) * activePartner + 'px');
    partnerCards.forEach(function (card, i) {
      card.classList.toggle('is-active', i === activePartner);
    });
  }
  function setupPartnerSlider() {
    if (!hasSlider) return;
    track.replaceChildren();
    for (let setIndex = 0; setIndex < 3; setIndex++) {
      originalCards.forEach(function (card, cardIndex) {
        const clone = card.cloneNode(true);
        clone.dataset.partnerIndex = setIndex * originalPartnerCount + cardIndex;
        track.appendChild(clone);
      });
    }
    partnerCards = document.querySelectorAll('.partner-card');
    activePartner = originalPartnerCount;
    partnerCards.forEach(function (card) {
      card.addEventListener('click', function () { selectPartnerCard(card); });
      card.addEventListener('keydown', function (e) {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectPartnerCard(card); }
      });
    });
    track.addEventListener('transitionend', normalizePartnerSlider);
    updatePartnerSlider();
  }
  function movePartnerSlider(dir) { if (!hasSlider) return; activePartner += dir; updatePartnerSlider(); }
  function selectPartnerCard(card) {
    if (!hasSlider) return;
    const i = Number(card.dataset.partnerIndex);
    if (Number.isFinite(i)) { activePartner = i; updatePartnerSlider(); }
  }
  function jumpPartnerSlider(i) {
    if (!hasSlider) return;
    track.classList.add('is-jumping');
    activePartner = i;
    updatePartnerSlider();
    requestAnimationFrame(function () {
      requestAnimationFrame(function () { track.classList.remove('is-jumping'); });
    });
  }
  function normalizePartnerSlider() {
    if (!hasSlider) return;
    if (activePartner >= originalPartnerCount * 2) jumpPartnerSlider(activePartner - originalPartnerCount);
    else if (activePartner < originalPartnerCount) jumpPartnerSlider(activePartner + originalPartnerCount);
  }

  /* ---------- Burger menu ---------- */
  const burger = document.querySelector('.burger');
  const drawer = document.querySelector('.nav-drawer');
  const drawerClose = document.querySelector('.drawer-close');
  const drawerBackdrop = document.querySelector('.drawer-backdrop');
  const expandables = document.querySelectorAll('.drawer-item.drawer-item--expandable');

  function openDrawer() {
    burger.classList.add('is-open');
    burger.setAttribute('aria-expanded', 'true');
    drawer.classList.add('is-open');
    drawer.setAttribute('aria-hidden', 'false');
    document.body.classList.add('noscroll');
  }
  function closeDrawer() {
    burger.classList.remove('is-open');
    burger.setAttribute('aria-expanded', 'false');
    drawer.classList.remove('is-open');
    drawer.setAttribute('aria-hidden', 'true');
    document.body.classList.remove('noscroll');
    expandables.forEach(function (el) {
      el.setAttribute('aria-expanded', 'false');
      var sub = document.getElementById(el.dataset.panel + '-sub');
      if (sub) sub.classList.remove('is-open');
    });
  }
  function toggleSub(el) {
    var expanded = el.getAttribute('aria-expanded') === 'true';
    var sub = document.getElementById(el.dataset.panel + '-sub');
    if (expanded) {
      el.setAttribute('aria-expanded', 'false');
      if (sub) sub.classList.remove('is-open');
    } else {
      el.setAttribute('aria-expanded', 'true');
      if (sub) sub.classList.add('is-open');
    }
  }

  burger.addEventListener('click', function () {
    drawer.classList.contains('is-open') ? closeDrawer() : openDrawer();
  });
  drawerClose.addEventListener('click', closeDrawer);
  drawerBackdrop.addEventListener('click', closeDrawer);
  expandables.forEach(function (el) {
    el.addEventListener('click', function (e) {
      e.stopPropagation();
      toggleSub(el);
    });
  });
  document.querySelectorAll('.drawer-menu a:not(.drawer-item--expandable)').forEach(function (link) {
    link.addEventListener('click', closeDrawer);
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && drawer.classList.contains('is-open')) closeDrawer();
  });

  /* ---------- Interactive 3D bottle: drag to tilt, tap/key to spin ---------- */
  if (bottleWrap) {
    bottleWrap.addEventListener('pointerdown', function (e) {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      drag.active = true;
      drag.id = e.pointerId;
      drag.startX = drag.lastX = e.clientX;
      drag.startY = drag.lastY = e.clientY;
      drag.baseRy = bottle.ry;
      drag.baseRx = bottle.rx;
      drag.targetRy = bottle.ry;
      drag.targetRx = bottle.rx;
      drag.vx = 0;
      drag.moved = 0;
      spinV = 0;
      try { bottleWrap.setPointerCapture(e.pointerId); } catch (_) {}
      try { bottleWrap.focus({ preventScroll: true }); } catch (_) {}
      e.preventDefault();
    });
    bottleWrap.addEventListener('pointermove', function (e) {
      if (!drag.active || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.startX;
      const dy = e.clientY - drag.startY;
      drag.moved = Math.max(drag.moved, Math.abs(dx) + Math.abs(dy));
      drag.vx = e.clientX - drag.lastX;
      drag.lastX = e.clientX;
      drag.lastY = e.clientY;
      drag.targetRy = drag.baseRy + Math.max(-110, Math.min(110, dx * 0.45));
      drag.targetRx = drag.baseRx + Math.max(-26, Math.min(26, -dy * 0.25));
      e.preventDefault();
    });
    function endDrag(e) {
      if (!drag.active || (e.pointerId !== undefined && e.pointerId !== drag.id)) return;
      drag.active = false;
      if (bottleStage) bottleStage.classList.add('is-touched');
      spin = bottle.ry - autoSpin; /* hand off from drag to the auto spin without a snap */
      spinV += Math.max(-9, Math.min(9, drag.vx * 0.22));
      if (drag.moved < 6) spinV += 22;
      bounceV -= drag.moved < 6 ? 3.6 : 2;
      try { bottleWrap.releasePointerCapture(drag.id); } catch (_) {}
      drag.id = null;
    }
    bottleWrap.addEventListener('pointerup', endDrag);
    bottleWrap.addEventListener('pointercancel', endDrag);
    bottleWrap.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        spinV += e.key === 'ArrowRight' ? 4 : -4;
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
        tiltXOffset = Math.max(-20, Math.min(20, tiltXOffset + (e.key === 'ArrowUp' ? -5 : 5)));
      } else if (e.key === 'Enter' || e.key === ' ') {
        spinV += 22;
      } else {
        return;
      }
      bounceV -= (e.key === 'Enter' || e.key === ' ') ? 3 : 1.5;
      if (bottleStage) bottleStage.classList.add('is-touched');
      e.preventDefault();
    });
  }

  /* ---------- Wire up ---------- */
  window.addEventListener('scroll', function () { requestTick(); }, { passive: true });
  window.addEventListener('resize', function () { updatePartnerSlider(); requestTick(); });
  window.addEventListener('pointermove', function (e) {
    targetMouseX = e.clientX / innerWidth - 0.5;
    targetMouseY = e.clientY / innerHeight - 0.5;
    requestTick();
  }, { passive: true });
  if (btnPrev) btnPrev.addEventListener('click', function () { movePartnerSlider(-1); });
  if (btnNext) btnNext.addEventListener('click', function () { movePartnerSlider(1); });

  setupPartnerSlider();
  initDrops();
  requestTick();
  rafFx = requestAnimationFrame(fxTick);
})();
