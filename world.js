/* =========================================================
   NAREHATE POSTAL SERVICE
   world.js — how the world moves.

   street  : the front door. The login card comes out of the
             letter slot; the doors swing open into the lobby.
   desk    : the registration sheet slides onto the desk and is
             stamped when accepted.
   lobby   : Central Office. Glowing spots lead to the rooms.
   room    : the camera walks into the spot that was chosen.

   Talks to the same /api as before. The session is kept in
   localStorage under NAREHATE_SESSION, which the Teller room
   reads too.
   ========================================================= */

(function () {
  'use strict';

  /* ---------------- basics ---------------- */
  const $ = (id) => document.getElementById(id);
  const body = document.body;
  const SESSION_KEY = 'NAREHATE_SESSION';
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const calm = () => reduceMotion.matches;
  const wait = (ms) => (calm() ? Promise.resolve() : new Promise((r) => setTimeout(r, ms)));
  const nextFrame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  const state = {
    scene: null,
    user: null,
    config: {},
    busy: false,
    google: null,       // { idToken, profile } while registering with Google
    room: null
  };

  // <Start> ROOM REGISTRY (the seven confirmed rooms; Staff Room is not public)
  // Teller answers "Where is my correspondence, and what can I do?"
  // Central Dispatch answers "What is happening to correspondence inside Narehate?"
  // Staff Room has no hotspot; its lock is on the server (ADMIN_TOKEN), not in this file.
  const ROOMS = {
    map:          { title: 'Map Room',          dept: 'Cartography Department',    desc: 'Places, routes and destinations, some of them hard to reach.', art: '/assets/environments/MAP_ROOM.webp' },
    teller:       { title: 'Teller',            dept: 'Correspondence Department', desc: 'Your mail, your subscription, and letters to send.', path: '/rooms/teller/teller.html', ownBack: true },
    archives:     { title: 'Archives',          dept: 'Archive Department',        desc: 'Historical documents and old correspondence.', art: '/assets/environments/ARCHIVES.webp' },
    notices:      { title: 'Notice Board',      dept: 'Public Information',        desc: 'Public announcements from the institution.', art: '/assets/environments/NOTIFICATION.webp' },
    museum:       { title: 'Museum',            dept: 'Collections Department',    desc: 'Artifacts, objects and remnants left in the post.', art: '/assets/environments/MUSEUM.webp' },
    dispatch:     { title: 'Central Dispatch',  dept: 'Central Dispatch Desk',     desc: 'What happens to correspondence once it enters Narehate.', art: '/assets/environments/DISPATCH.webp' },
    // Staff Room = the admin desk. No lobby hotspot; listed last in the Directory as staff only.
    // Opening it shows only the unlock form: every staff action is checked against ADMIN_TOKEN on the server.
    staff:        { title: 'Staff Room',        dept: 'Staff only',                desc: 'Restricted to staff of the postal service.', path: '/admin/', ownBack: true, staff: true }
  };
  // <Finish> ROOM REGISTRY

  /* ---------------- API ---------------- */
  async function api(action, data, method) {
    let response;
    try {
      response = method === 'GET'
        ? await fetch('/api/' + encodeURIComponent(action), { headers: { Accept: 'application/json' } })
        : await fetch('/api', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(Object.assign({ action: action }, data || {}))
          });
    } catch (error) {
      throw new Error('The post office could not be reached. Check your connection.');
    }
    let result = null;
    try { result = await response.json(); } catch (error) { /* below */ }
    if (!result) throw new Error('The post office gave no answer.');
    if (!response.ok || result.success === false) {
      const err = new Error(result.error || 'The clerk could not complete that.');
      err.result = result;
      throw err;
    }
    return result;
  }

  /* ---------------- session ---------------- */
  function readSession() {
    try {
      const saved = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (saved && saved.sessionToken && (!saved.expiresAt || Number(saved.expiresAt) > Date.now())) return saved;
    } catch (error) { /* ignore */ }
    return null;
  }
  function saveSession(result) {
    if (!result || !result.sessionToken) return;
    localStorage.setItem(SESSION_KEY, JSON.stringify({ sessionToken: result.sessionToken, expiresAt: result.expiresAt || null }));
  }
  function clearSession() { localStorage.removeItem(SESSION_KEY); }

  function displayName(user) {
    if (!user) return 'correspondent';
    const name = String(user.NAME || user.name || '').trim();
    return (name.split(/\s+/)[0] || user.USERNAME || user.username || 'correspondent');
  }

  /* ---------------- time of day ---------------- */
  function applyTimeOfDay() {
    const h = new Date().getHours();
    const tod = h >= 5 && h < 9 ? 'dawn' : h >= 9 && h < 16 ? 'day' : h >= 16 && h < 19 ? 'golden' : 'night';
    body.classList.remove('tod-dawn', 'tod-day', 'tod-golden', 'tod-night');
    body.classList.add('tod-' + tod);
  }

  function addAtmosphere() {
    document.querySelectorAll('.scene').forEach((scene) => {
      if (scene.id === 'scene-room') return;
      const host = scene.querySelector('.camera') || scene;
      const before = scene.querySelector('.camera') ? null : scene.firstElementChild;
      ['atmos-tint', 'atmos-vignette'].forEach((cls) => {
        const layer = document.createElement('div');
        layer.className = cls;
        layer.setAttribute('aria-hidden', 'true');
        // On the desk and in rooms the light sits under the paper, not over it.
        if (before && before.nextSibling) host.insertBefore(layer, before.nextSibling); else host.appendChild(layer);
      });
    });
  }

  /* ---------------- dust in the air ---------------- */
  const dust = (function () {
    const canvas = $('dust');
    const ctx = canvas.getContext('2d');
    let motes = [];
    let running = false;
    let raf = 0;
    let w = 0, h = 0, dpr = 1;

    function size() {
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = canvas.width = Math.round(innerWidth * dpr);
      h = canvas.height = Math.round(innerHeight * dpr);
      canvas.style.width = innerWidth + 'px';
      canvas.style.height = innerHeight + 'px';
    }
    function seed() {
      const count = innerWidth < 760 ? 22 : 46;
      motes = Array.from({ length: count }, () => mote(true));
    }
    function mote(anywhere) {
      return {
        x: Math.random() * w,
        y: anywhere ? Math.random() * h : h + 10,
        r: (Math.random() * 1.4 + 0.4) * dpr,
        vx: (Math.random() - 0.5) * 0.12 * dpr,
        vy: -(Math.random() * 0.16 + 0.04) * dpr,
        a: Math.random() * 0.4 + 0.15,
        t: Math.random() * Math.PI * 2
      };
    }
    function frame() {
      ctx.clearRect(0, 0, w, h);
      for (const m of motes) {
        m.t += 0.01;
        m.x += m.vx + Math.sin(m.t) * 0.08 * dpr;
        m.y += m.vy;
        if (m.y < -10 || m.x < -10 || m.x > w + 10) Object.assign(m, mote(false));
        const twinkle = 0.65 + Math.sin(m.t * 2.3) * 0.35;
        ctx.beginPath();
        ctx.fillStyle = 'rgba(255, 226, 180,' + (m.a * twinkle).toFixed(3) + ')';
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    }
    function start() {
      if (running || calm() || document.hidden) return;
      running = true;
      raf = requestAnimationFrame(frame);
    }
    function stop() {
      running = false;
      cancelAnimationFrame(raf);
      ctx.clearRect(0, 0, w, h);
    }
    size(); seed();
    addEventListener('resize', () => { size(); seed(); });
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
    reduceMotion.addEventListener && reduceMotion.addEventListener('change', () => (calm() ? stop() : start()));
    return { start, stop };
  })();

  /* ---------------- scenes ---------------- */
  const scenes = {
    street: $('scene-street'),
    desk: $('scene-desk'),
    lobby: $('scene-lobby'),
    room: $('scene-room')
  };

  function camera(sceneName) { return scenes[sceneName] && scenes[sceneName].querySelector('.camera'); }

  /* Point the camera of a scene at (x%, y%) of the screen and set zoom, blur and light. */
  function aim(sceneName, opts) {
    const cam = camera(sceneName);
    if (!cam) return;
    if (opts.instant) cam.classList.add('is-instant');
    const set = (k, v) => (v === undefined ? null : cam.style.setProperty(k, v));
    set('--cx', opts.x !== undefined ? opts.x + '%' : undefined);
    set('--cy', opts.y !== undefined ? opts.y + '%' : undefined);
    set('--cs', opts.scale);
    set('--cb', opts.blur !== undefined ? opts.blur + 'px' : undefined);
    set('--cl', opts.light);
    set('--ct', opts.time !== undefined ? opts.time + 's' : undefined);
    if (opts.instant) { void cam.offsetWidth; cam.classList.remove('is-instant'); }
  }
  function resetCamera(sceneName, instant) {
    aim(sceneName, { x: 50, y: 50, scale: 1, blur: 0, light: 1, time: 1.2, instant: instant });
  }

  /* Where an element sits on screen, in % of the viewport. */
  function centerOf(el) {
    const r = el.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(100, ((r.left + r.width / 2) / innerWidth) * 100)),
      y: Math.max(0, Math.min(100, ((r.top + r.height / 2) / innerHeight) * 100))
    };
  }

  function show(name) {
    if (state.scene === name) return;
    const prev = state.scene && scenes[state.scene];
    if (prev) {
      prev.classList.add('is-leaving');
      prev.classList.remove('is-active');
      setTimeout(() => prev.classList.remove('is-leaving'), 950);
    }
    scenes[name].classList.add('is-active');
    state.scene = name;
    resetParallax();
    if (name === 'lobby') setupPan();
  }

  async function flash(on, opts) {
    const el = $('flash');
    opts = opts || {};
    el.classList.toggle('is-dark', !!opts.dark);
    el.style.setProperty('--ft', (opts.time || 0.8) + 's');
    if (opts.at) { el.style.setProperty('--fx', opts.at.x + '%'); el.style.setProperty('--fy', opts.at.y + '%'); }
    el.classList.toggle('is-on', on);
    await wait((opts.time || 0.8) * 1000);
  }

  /* ---------------- routing ---------------- */
  function route(hash, replace) {
    const url = location.pathname + location.search + hash;
    if (location.hash === hash) return;
    if (replace) history.replaceState(null, '', url); else history.pushState(null, '', url);
  }

  addEventListener('popstate', () => {
    if (state.busy) return;
    const h = location.hash;
    if (h.startsWith('#room=') && state.user) return enterRoom(h.slice(6), { fromHistory: true });
    if (h === '#lobby' && state.user) {
      if (state.scene === 'room') return leaveRoom({ fromHistory: true });
      return;
    }
    if (h === '#register' && !state.user) return openRegistration({ fromHistory: true });
    if (state.scene === 'desk') return closeRegistration({ fromHistory: true });
    if (state.scene === 'room' && state.user) return leaveRoom({ fromHistory: true });
  });

  /* ---------------- parallax, pan and tilt ---------------- */
  // <Start> LOOK AROUND (mouse, drag, tilt)
  // Computer: the mouse nudges the picture (parallax).
  // Phone: drag to look around the lobby, and it keeps gliding a little after you let go.
  //        Tilting the phone turns the view too (Android allows this without asking).
  // Rooms with a picture can be looked around the same way on a phone.
  let pointer = { x: 0, y: 0 };
  let pan = { value: 0, max: 0 };
  let tilt = { x: 0, base: null };
  let roomLook = { drag: 0, base: 50 };
  const touchLook = !finePointer.matches;

  function activeRig() { return state.scene && scenes[state.scene].querySelector('.rig'); }
  function clampPan(v) { return Math.max(-pan.max, Math.min(pan.max, v)); }

  function applyRig() {
    const rig = activeRig();
    if (rig) {
      const tiltPan = state.scene === 'lobby' ? -tilt.x * pan.max * 0.55 : 0;
      rig.style.setProperty('--px', (pointer.x * -14).toFixed(2) + 'px');
      rig.style.setProperty('--py', (pointer.y * -9).toFixed(2) + 'px');
      rig.style.setProperty('--pan', (state.scene === 'lobby' ? clampPan(pan.value + tiltPan) : 0).toFixed(1) + 'px');
    }
    if (state.scene === 'room') applyRoomLook();
  }
  function resetParallax() {
    pointer = { x: 0, y: 0 };
    tilt.base = null;   // re-centre the tilt to however the phone is held now
    document.querySelectorAll('.rig').forEach((r) => { r.style.setProperty('--px', '0px'); r.style.setProperty('--py', '0px'); });
    applyRig();
  }

  // Rooms: slide the room picture sideways (phone only; on a computer it fills the screen anyway).
  function applyRoomLook() {
    const art = document.querySelector('#room-holder .room-art');
    if (!art) return;
    const x = Math.max(0, Math.min(100, roomLook.base + roomLook.drag - tilt.x * 35));
    art.style.setProperty('--rx', x.toFixed(1) + '%');
  }

  if (finePointer.matches) {
    addEventListener('pointermove', (e) => {
      if (calm()) return;
      pointer.x = (e.clientX / innerWidth - 0.5) * 2;
      pointer.y = (e.clientY / innerHeight - 0.5) * 2;
      applyRig();
    }, { passive: true });
  } else if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission !== 'function') {
    addEventListener('deviceorientation', (e) => {
      if (calm() || e.gamma === null) return;
      const angle = (screen.orientation && screen.orientation.angle) || Number(window.orientation) || 0;
      // left/right tilt, whichever way the phone is turned
      const side = angle === 90 ? e.beta : (angle === 270 || angle === -90) ? -e.beta : e.gamma;
      if (tilt.base === null) tilt.base = side;
      tilt.x = Math.max(-1, Math.min(1, (side - tilt.base) / 24));
      pointer.x = tilt.x;
      pointer.y = Math.max(-1, Math.min(1, (e.beta - 45) / 25));
      applyRig();
    }, { passive: true });
  }

  /* On phones the lobby picture is wider than the screen: drag (or tilt) to look around. */
  function setupPan() {
    const stageW = Math.max(innerWidth, innerHeight * 16 / 9);
    const scaled = stageW * 1.05;
    pan.max = Math.max(0, (scaled - innerWidth) / 2);
    if (pan.max > innerWidth * 0.12) {
      // start looking at the dispatch desk, a little left of centre
      pan.value = clampPan((0.5 - 0.455) * scaled);
      const hint = $('lobby-hint');
      hint.textContent = touchLook ? 'Drag or tilt to look around' : 'Drag to look around';
      if (!sessionStorage.getItem('narehate-pan-hint')) {
        hint.classList.add('is-shown');
        setTimeout(() => hint.classList.remove('is-shown'), 3400);
        sessionStorage.setItem('narehate-pan-hint', '1');
      }
    } else {
      pan.max = 0;
      pan.value = 0;
    }
    applyRig();
  }

  // Turn the lobby so a hotspot sits in the middle of the screen.
  function panToSpot(spot) {
    if (pan.max <= 0 || !spot) return false;
    const r = spot.getBoundingClientRect();
    const delta = innerWidth / 2 - (r.left + r.width / 2);
    if (Math.abs(delta) < innerWidth * 0.08) return false;
    pan.value = clampPan(pan.value + delta);
    applyRig();
    return true;
  }

  // One drag helper for the lobby and the rooms: follows the finger, then glides to a stop.
  function dragLook(scene, opts) {
    let start = null;
    let moved = false;
    let last = null;
    let velocity = 0;
    let glide = 0;
    scene.addEventListener('pointerdown', (e) => {
      if (!opts.enabled() || e.button > 0) return;
      if (e.target.closest(opts.ignore)) return;
      cancelAnimationFrame(glide);
      start = { x: e.clientX, value: opts.get(), id: e.pointerId };
      last = { x: e.clientX, t: e.timeStamp };
      velocity = 0;
      moved = false;
    });
    scene.addEventListener('pointermove', (e) => {
      if (!start || e.pointerId !== start.id) return;
      const dx = e.clientX - start.x;
      if (!moved && Math.abs(dx) > 8) {
        moved = true;
        opts.dragging(true);
      }
      if (!moved) return;
      const dt = Math.max(1, e.timeStamp - last.t);
      velocity = 0.8 * ((e.clientX - last.x) / dt) + 0.2 * velocity;
      last = { x: e.clientX, t: e.timeStamp };
      opts.set(start.value + dx);
    });
    const end = () => {
      if (!start) return;
      start = null;
      if (!moved) { opts.dragging(false); return; }
      setTimeout(() => { moved = false; }, 0);
      if (calm() || Math.abs(velocity) < 0.15) { opts.dragging(false); return; }
      let prev = performance.now();
      const step = (now) => {
        const dt = now - prev;
        prev = now;
        velocity *= Math.pow(0.93, dt / 16);
        opts.set(opts.get() + velocity * dt);
        if (Math.abs(velocity) > 0.02) glide = requestAnimationFrame(step);
        else opts.dragging(false);
      };
      glide = requestAnimationFrame(step);
    };
    scene.addEventListener('pointerup', end);
    scene.addEventListener('pointercancel', end);
    // a drag is not a click on a spot
    scene.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); } }, true);
  }

  dragLook(scenes.lobby, {
    enabled: () => pan.max > 0,
    ignore: '.lobby-header, .room-dock',
    get: () => pan.value,
    set: (v) => { pan.value = clampPan(v); applyRig(); },
    dragging: (on) => scenes.lobby.querySelector('.rig').classList.toggle('is-dragging', on)
  });

  dragLook(scenes.room, {
    enabled: () => touchLook && !!document.querySelector('#room-holder .room-art'),
    ignore: '.room-note, .notice-board, button, iframe',
    // drag in pixels becomes a % shift of the picture (a full-screen drag moves it 60%)
    get: () => -roomLook.drag * innerWidth / 60,
    set: (px) => {
      roomLook.drag = Math.max(-roomLook.base, Math.min(100 - roomLook.base, -px * 60 / innerWidth));
      applyRoomLook();
    },
    dragging: (on) => { const art = document.querySelector('#room-holder .room-art'); if (art) art.classList.toggle('is-dragging', on); }
  });
  // <Finish> LOOK AROUND

  // <Start> HAPTICS (a small tap of the phone at the big moments)
  function buzz(ms) {
    if (!touchLook || calm() || !navigator.vibrate) return;
    try { navigator.vibrate(ms); } catch (error) { /* not allowed here */ }
  }
  // <Finish> HAPTICS

  // <Start> KEYBOARD AWARE FORMS
  // Phones: when the keyboard opens, measure what is still visible and keep the paper above it.
  (function keyboardAware() {
    const root = document.documentElement;
    const isField = (el) => el && /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName);
    let tallest = 0, lastWidth = innerWidth;
    function measure() {
      const vv = window.visualViewport;
      const h = vv ? vv.height : innerHeight;
      const top = vv ? vv.offsetTop : 0;
      if (innerWidth !== lastWidth) { tallest = 0; lastWidth = innerWidth; }
      tallest = Math.max(tallest, h);
      const open = !finePointer.matches && isField(document.activeElement) && h < tallest * 0.8;
      root.style.setProperty('--vvh', Math.round(h) + 'px');
      root.style.setProperty('--vvtop', Math.round(top) + 'px');
      root.style.setProperty('--kb', Math.max(0, Math.round(innerHeight - h - top)) + 'px');
      document.body.classList.toggle('keyboard-open', open);
    }
    function revealField(field) {
      const box = field.closest('.card-paper, .sheet-form');
      if (!box) return;
      const f = field.getBoundingClientRect(), b = box.getBoundingClientRect();
      if (f.top < b.top + 12 || f.bottom > b.bottom - 12) {
        box.scrollTop += (f.top - b.top) - (b.height - f.height) / 2;
      }
    }
    if (window.visualViewport) {
      visualViewport.addEventListener('resize', measure);
      visualViewport.addEventListener('scroll', measure);
    }
    addEventListener('resize', measure);
    document.addEventListener('focusin', (e) => {
      if (!isField(e.target)) return;
      measure();
      setTimeout(() => { measure(); revealField(e.target); }, 350);
    });
    document.addEventListener('focusout', () => setTimeout(measure, 120));
    measure();
  })();
  // <Finish> KEYBOARD AWARE FORMS

  addEventListener('resize', () => {
    if (state.scene === 'lobby') setupPan();
    if (state.scene === 'desk') chooseSheetMode();
  });

  /* ---------------- street: the door ---------------- */
  function setDoorHint() {
    $('door-hint-text').textContent = state.user
      ? 'Welcome back, ' + displayName(state.user) + ' — enter'
      : 'Approach the door';
    $('door-button').setAttribute('aria-label', state.user ? 'Enter the post office' : 'Approach the door and present your credentials');
    // <Start> STREET ENTRY PANEL TEXT
    $('street-enter').textContent = state.user ? 'Enter the office' : 'Present credentials';
    $('street-register').hidden = !!state.user;
    // <Finish> STREET ENTRY PANEL TEXT
  }

  function approachDoor() {
    if (state.busy) return;
    if (state.user) return enterBuilding();
    openCard();
  }
  $('door-button').addEventListener('click', approachDoor);
  // <Start> STREET ENTRY PANEL BUTTONS
  $('street-enter').addEventListener('click', approachDoor);
  $('street-register').addEventListener('click', () => { if (!state.busy && !state.user) openRegistration(); });
  // <Finish> STREET ENTRY PANEL BUTTONS

  async function openCard() {
    const card = $('gate-card');
    if (!card.hidden && card.classList.contains('is-out')) return;
    card.classList.remove('is-tucking', 'is-admitted');
    card.hidden = false;
    scenes.street.classList.add('is-card', 'is-ajar');
    aim('street', { x: 50, y: 56, scale: 1.06, time: 1.4 });
    await nextFrame();
    card.classList.add('is-out');
    setTimeout(() => $('login-identifier').focus({ preventScroll: true }), calm() ? 0 : 650);
  }

  async function closeCard() {
    const card = $('gate-card');
    if (card.hidden) return;
    card.classList.remove('is-out');
    card.classList.add('is-tucking');
    scenes.street.classList.remove('is-card', 'is-ajar');
    resetCamera('street');
    await wait(650);
    card.hidden = true;
    card.classList.remove('is-tucking');
  }

  $('card-close').addEventListener('click', closeCard);
  addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (state.scene === 'street') closeCard();
    else if (state.scene === 'room') leaveRoom();
    else if (state.scene === 'desk') closeRegistration();
  });

  function setStatus(el, text, calmTone) {
    el.textContent = text || '';
    el.classList.toggle('is-calm', !!calmTone);
  }

  // <Start> FORM POLISH: show/hide password, invalid-field marks, remembered identifier
  const LAST_ID_KEY = 'NAREHATE_LAST_IDENTIFIER';
  function addPasswordToggle(input) {
    if (!input || input.dataset.toggle) return;
    input.dataset.toggle = '1';
    const wrap = el('span', { class: 'pw-wrap' });
    input.parentNode.insertBefore(wrap, input);
    wrap.appendChild(input);
    const button = el('button', { type: 'button', class: 'pw-toggle', 'aria-label': 'Show password', 'aria-pressed': 'false', text: 'Show' });
    button.addEventListener('click', () => {
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      button.textContent = show ? 'Hide' : 'Show';
      button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
      button.setAttribute('aria-pressed', show ? 'true' : 'false');
    });
    wrap.appendChild(button);
  }
  function markInvalid(input, on) { if (input) { if (on) input.setAttribute('aria-invalid', 'true'); else input.removeAttribute('aria-invalid'); } }
  ['login-identifier', 'login-password', 'reg-name', 'reg-username', 'reg-password', 'reg-email', 'reg-dob', 'reg-gender'].forEach((id) => {
    const input = $(id);
    if (input) ['input', 'change'].forEach((evt) => input.addEventListener(evt, () => markInvalid(input, false)));
  });
  addPasswordToggle($('login-password'));
  addPasswordToggle($('reg-password'));
  try { const lastId = localStorage.getItem(LAST_ID_KEY); if (lastId && !$('login-identifier').value) $('login-identifier').value = lastId; } catch (error) { /* private mode */ }
  // <Finish> FORM POLISH

  $('login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.busy) return;
    const identifier = $('login-identifier').value.trim();
    const password = $('login-password').value;
    const status = $('login-status');
    let walkIn = false;
    if (!identifier) { markInvalid($('login-identifier'), true); $('login-identifier').focus(); return setStatus(status, 'Write your username, email or phone first.'); }
    if (!password) { markInvalid($('login-password'), true); $('login-password').focus(); return setStatus(status, 'The password line is still empty.'); }
    state.busy = true;
    $('login-submit').disabled = true;
    setStatus(status, 'The clerk is checking the registry…', true);
    try {
      const result = await api('credentiallogin', { identifier: identifier, password: password });
      if (result.needsRegistration) {
        setStatus(status, 'No registry entry under that name. The clerk is bringing a form.', true);
        await wait(1100);
        await closeCard();
        state.busy = false;
        openRegistration({ prefill: identifier });
        return;
      }
      saveSession(result);
      state.user = result.user;
      try { localStorage.setItem(LAST_ID_KEY, identifier); } catch (error) { /* private mode */ }
      $('login-password').value = '';
      setStatus(status, 'Admitted.', true);
      $('gate-card').classList.add('is-admitted');
      await wait(750);
      await closeCard();
      walkIn = true;
    } catch (error) {
      markInvalid($('login-password'), true);
      setStatus(status, error.message);
    } finally {
      state.busy = false;
      $('login-submit').disabled = false;
    }
    if (walkIn) enterBuilding();
  });

  $('to-register').addEventListener('click', async () => {
    const id = $('login-identifier').value.trim();
    await closeCard();
    openRegistration({ prefill: id });
  });

  /* The walk in: doors swing open, the camera moves through, warm light, lobby. */
  async function enterBuilding() {
    if (state.busy) return;
    state.busy = true;
    try {
      setGreeting();
      const door = centerOf($('door-button'));
      if (state.scene !== 'street') { show('street'); await wait(500); }
      scenes.street.classList.remove('is-ajar');
      scenes.street.classList.add('is-open');
      buzz(18);
      await wait(650);
      aim('street', { x: door.x, y: door.y, scale: 3.1, time: 1.5, light: 1.15 });
      await wait(900);
      await flash(true, { time: 0.6, at: door });
      // lobby waits slightly too close, then settles back
      aim('lobby', { x: 50, y: 52, scale: 1.18, blur: 6, light: 1.3, instant: true });
      show('lobby');
      route('#lobby');
      await wait(60);
      flash(false, { time: 1.1 });
      resetCamera('lobby');
      hintSpots();
      // the street quietly resets behind us
      setTimeout(() => {
        scenes.street.classList.remove('is-open');
        resetCamera('street', true);
      }, 1200);
    } finally {
      state.busy = false;
    }
  }

  /* ---------------- desk: registration ---------------- */
  function chooseSheetMode() {
    const art = innerWidth >= 760 && innerWidth > innerHeight * 1.15;
    const sheet = $('sheet');
    sheet.classList.toggle('is-art', art);
    sheet.classList.toggle('is-paper', !art);
  }

  async function openRegistration(opts) {
    opts = opts || {};
    if (state.busy) return;
    chooseSheetMode();
    const form = $('register-form');
    const googleMode = !!state.google;
    $('reg-password-field').hidden = googleMode;
    $('reg-email-field').hidden = googleMode;
    $('reg-password').required = !googleMode;
    $('reg-email').required = !googleMode;
    if (googleMode && state.google.profile) {
      if (!$('reg-name').value) $('reg-name').value = state.google.profile.name || '';
    }
    if (opts.prefill) {
      if (opts.prefill.includes('@')) { if (!$('reg-email').value) $('reg-email').value = opts.prefill; }
      else if (/^[a-z0-9_.]{3,24}$/i.test(opts.prefill) && !$('reg-username').value) $('reg-username').value = opts.prefill.toLowerCase();
    }
    $('reg-dob').max = new Date().toISOString().slice(0, 10);
    setStatus($('reg-status'), '');
    $('stamp').classList.remove('is-down');
    scenes.desk.classList.remove('is-sheet-in', 'is-sheet-away');
    show('desk');
    if (!opts.fromHistory) route('#register');
    await wait(120);
    await nextFrame();
    scenes.desk.classList.add('is-sheet-in');
    setTimeout(() => {
      const first = Array.from(form.querySelectorAll('input, select')).find((el) => !el.closest('[hidden]') && !el.value);
      if (first && finePointer.matches) first.focus({ preventScroll: true });
    }, calm() ? 0 : 900);
  }

  async function closeRegistration(opts) {
    opts = opts || {};
    scenes.desk.classList.remove('is-sheet-in');
    await wait(500);
    state.google = null;
    show('street');
    if (!opts.fromHistory) route('#street');
  }
  $('desk-back').addEventListener('click', () => closeRegistration());

  function validateRegistration(data, googleMode) {
    if (!data.name) return ['reg-name', 'Please write your name on the form.'];
    if (data.username && !/^[a-z0-9_.]{3,24}$/.test(data.username)) return ['reg-username', 'Username: 3 to 24 lowercase letters, numbers, dots or underscores. Or leave it empty and we choose one.'];
    if (!googleMode) {
      if (!data.password || data.password.length < 8) return ['reg-password', 'The password needs at least 8 characters.'];
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(data.email)) return ['reg-email', 'That email address does not look complete.'];
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.dob)) return ['reg-dob', 'Please fill in your date of birth.'];
    const dob = new Date(data.dob + 'T00:00:00');
    const age = (Date.now() - dob.getTime()) / (365.25 * 864e5);
    if (isNaN(age) || age < 0 || age > 120) return ['reg-dob', 'That date of birth cannot be right.'];
    if (age < 13) return ['reg-dob', 'The Central Office registers correspondents aged 13 or older.'];
    return null;
  }

  $('register-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (state.busy) return;
    const googleMode = !!state.google;
    const data = {
      name: $('reg-name').value.trim(),
      username: $('reg-username').value.trim().toLowerCase(),
      password: $('reg-password').value,
      email: $('reg-email').value.trim().toLowerCase(),
      dob: $('reg-dob').value,
      gender: $('reg-gender').value,
      hobbies: $('reg-hobbies').value.trim(),
      occupation: $('reg-occupation').value.trim()
    };
    const status = $('reg-status');
    let walkIn = false;
    const problem = validateRegistration(data, googleMode);
    if (problem) {
      markInvalid($(problem[0]), true);
      setStatus(status, problem[1]);
      $(problem[0]).focus({ preventScroll: true });
      return;
    }
    state.busy = true;
    $('reg-submit').disabled = true;
    setStatus(status, 'The clerk is entering you in the registry…', true);
    try {
      let result;
      if (googleMode) {
        delete data.password; delete data.email;
        result = await api('register', { idToken: state.google.idToken, data: data });
      } else {
        result = await api('credentialregister', { data: data });
      }
      saveSession(result);
      state.user = result.user;
      state.google = null;
      $('reg-password').value = '';
      setStatus(status, '');
      $('stamp-date').textContent = new Date().toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
      $('stamp').classList.add('is-down');
      scenes.desk.classList.add('is-thump');
      await wait(1100);
      scenes.desk.classList.remove('is-thump');
      scenes.desk.classList.add('is-sheet-away');
      await wait(750);
      $('register-form').reset();
      setDoorHint();
      show('street');
      route('#street', true);
      await wait(700);
      walkIn = true;
    } catch (error) {
      setStatus(status, error.message);
    } finally {
      state.busy = false;
      $('reg-submit').disabled = false;
    }
    if (walkIn) enterBuilding();
  });

  /* ---------------- Google sign-in (only when a client ID is set) ---------------- */
  function setupGoogle() {
    const clientId = state.config.googleClientId;
    const holder = $('google-signin');
    if (!clientId) { holder.hidden = true; return; }
    // Fetched only when a client ID is set: it is bigger than the site's own code.
    if (!document.querySelector('script[src="https://accounts.google.com/gsi/client"]')) {
      const script = document.createElement('script');
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      document.head.appendChild(script);
    }
    let tries = 0;
    (function init() {
      if (!(window.google && google.accounts && google.accounts.id)) {
        if (++tries < 40) setTimeout(init, 250);
        return;
      }
      google.accounts.id.initialize({ client_id: clientId, callback: onGoogleCredential });
      holder.hidden = false;
      google.accounts.id.renderButton(holder, { theme: 'outline', size: 'large', shape: 'rectangular', text: 'continue_with', width: 280 });
    })();
  }

  async function onGoogleCredential(response) {
    const status = $('login-status');
    if (!response || !response.credential) return;
    setStatus(status, 'Checking your Google seal…', true);
    try {
      const result = await api('auth', { idToken: response.credential });
      if (result.registered && result.sessionToken) {
        saveSession(result);
        state.user = result.user;
        $('gate-card').classList.add('is-admitted');
        await wait(700);
        await closeCard();
        enterBuilding();
      } else {
        state.google = { idToken: response.credential, profile: result.google || null };
        setStatus(status, 'First visit. The clerk is bringing a form.', true);
        await wait(900);
        await closeCard();
        openRegistration();
      }
    } catch (error) {
      setStatus(status, error.message);
    }
  }

  /* ---------------- lobby ---------------- */
  // <Start> ACCOUNT MENU
  function setGreeting() {
    const user = state.user || {};
    const first = displayName(user);
    $('lobby-greeting').textContent = first;
    $('account-initial').textContent = first.charAt(0).toUpperCase();
    $('account-fullname').textContent = String(user.NAME || user.name || first);
    const handle = user.USERNAME || user.username;
    $('account-handle').textContent = handle ? '@' + handle : '';
    refreshUnread();
  }

  async function refreshUnread() {
    const saved = readSession();
    if (!saved) return;
    try {
      const result = await api('mymail', { sessionToken: saved.sessionToken });
      const unread = (result.mail || []).filter((m) => !m.read_at).length;
      const count = $('account-unread');
      count.textContent = unread;
      count.hidden = !unread;
      $('account-dot').hidden = !unread;
    } catch (error) { /* the dot is a nicety */ }
  }

  const menu = { button: $('account-button'), panel: $('account-menu') };
  function setMenu(open) {
    menu.panel.hidden = !open;
    menu.button.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (open) {
      refreshUnread();
      const first = menu.panel.querySelector('[role="menuitem"]');
      if (first) first.focus({ preventScroll: true });
    }
  }
  menu.button.addEventListener('click', () => setMenu(menu.panel.hidden));
  document.addEventListener('pointerdown', (event) => {
    if (!menu.panel.hidden && !menu.panel.contains(event.target) && !menu.button.contains(event.target)) setMenu(false);
  });
  document.addEventListener('keydown', (event) => {
    if (menu.panel.hidden) return;
    if (event.key === 'Escape') { setMenu(false); menu.button.focus(); return; }
    const items = Array.from(menu.panel.querySelectorAll('[role="menuitem"]'));
    const at = items.indexOf(document.activeElement);
    if (event.key === 'ArrowDown') { event.preventDefault(); items[(at + 1) % items.length].focus(); }
    if (event.key === 'ArrowUp') { event.preventDefault(); items[(at + items.length - 1) % items.length].focus(); }
  });
  menu.panel.querySelectorAll('[data-go]').forEach((item) => {
    item.addEventListener('click', () => {
      setMenu(false);
      state.tellerTab = item.dataset.go;
      enterRoom('teller');
    });
  });
  // <Start> ROOMS IN THE MENU: the bottom dock is gone, the hotspots and this list open the rooms
  (function buildMenuRooms() {
    const box = document.getElementById('account-rooms');
    if (!box) return;
    Object.keys(ROOMS).forEach((key) => {
      const room = ROOMS[key];
      const item = el('button', { type: 'button', role: 'menuitem', class: 'account-item', 'data-room': key }, [
        el('span', { text: room.title }),
        room.staff ? el('small', { class: 'account-staff', text: 'Staff' }) : null
      ]);
      item.addEventListener('click', () => { setMenu(false); goToRoom(key); });
      box.appendChild(item);
    });
  })();
  // <Finish> ROOMS IN THE MENU
  // <Finish> ACCOUNT MENU

  function hintSpots() {
    if (calm()) return;
    const spots = Array.from(document.querySelectorAll('.hotspot'));
    spots.forEach((spot, i) => {
      setTimeout(() => spot.classList.add('is-hinted'), 1300 + i * 170);
      setTimeout(() => spot.classList.remove('is-hinted'), 1300 + i * 170 + 900);
    });
  }

  document.querySelectorAll('.hotspot').forEach((spot) => {
    spot.setAttribute('aria-label', ROOMS[spot.dataset.room].title + ' — ' + ROOMS[spot.dataset.room].desc);
    spot.addEventListener('click', () => enterRoom(spot.dataset.room, { from: spot }));
  });

  // <Start> ROOM DOCK
  // One chip per room. Pointing at a chip lights its spot in the lobby;
  // choosing it turns the lobby toward the spot (on a phone) and walks in.
  (function buildDock() {
    const list = $('dock-list');
    let n = 0;
    Object.keys(ROOMS).forEach((key) => {
      const room = ROOMS[key];
      const spot = document.querySelector('.hotspot[data-room="' + key + '"]');
      const btn = el('button', { type: 'button', class: 'dock-chip', 'data-room': key, title: room.desc }, [
        el('span', { class: 'dock-num', text: room.staff ? 'Staff' : String(++n).padStart(2, '0') }),
        el('span', { class: 'dock-name', text: room.title }),
        el('span', { class: 'dock-desc', text: room.desc }) // <Start>/<Finish> LOBBY: counter-card style
      ]);
      if (room.staff) btn.setAttribute('aria-label', room.title + ', staff only');
      if (spot) {
        btn.addEventListener('pointerenter', () => spot.classList.add('is-hinted'));
        btn.addEventListener('pointerleave', () => spot.classList.remove('is-hinted'));
        btn.addEventListener('focus', () => spot.classList.add('is-hinted'));
        btn.addEventListener('blur', () => spot.classList.remove('is-hinted'));
      }
      btn.addEventListener('click', () => goToRoom(key));
      list.appendChild(el('li', { class: room.staff ? 'is-staff' : null }, [btn]));
    });
  })();

  async function goToRoom(key) {
    if (state.busy) return;
    const spot = document.querySelector('.hotspot[data-room="' + key + '"]');
    if (spot) {
      spot.classList.add('is-hinted');
      if (panToSpot(spot)) await wait(650);   // turn toward the room first
      setTimeout(() => spot.classList.remove('is-hinted'), 900);
    }
    enterRoom(key, { from: spot || undefined });
  }
  // <Finish> ROOM DOCK

  $('leave-button').addEventListener('click', async () => {
    setMenu(false);
    if (state.busy) return;
    state.busy = true;
    const saved = readSession();
    if (saved) api('sessionlogout', { sessionToken: saved.sessionToken }).catch(() => {});
    clearSession();
    state.user = null;
    try {
      await flash(true, { dark: true, time: 0.7 });
      setDoorHint();
      scenes.street.classList.add('is-open');
      aim('street', { x: 50, y: 58, scale: 1.25, instant: true });
      show('street');
      route('#street');
      await wait(80);
      flash(false, { dark: true, time: 0.9 });
      await wait(250);
      scenes.street.classList.remove('is-open');   // the doors swing shut behind you
      resetCamera('street');
    } finally {
      state.busy = false;
    }
  });

  /* ---------------- rooms ---------------- */
  function el(tag, attrs, children) {
    const node = document.createElement(tag);
    Object.entries(attrs || {}).forEach(([k, v]) => {
      if (k === 'text') node.textContent = v;
      else if (k === 'style') node.setAttribute('style', v);
      else if (k === 'onclick') node.addEventListener('click', v);
      else if (v !== null && v !== undefined) node.setAttribute(k, v);
    });
    (children || []).forEach((c) => c && node.appendChild(c));
    return node;
  }

  function borrowedView(key) {
    // a room with no picture of its own: look closer at its corner of the lobby
    const spot = document.querySelector('.hotspot[data-room="' + key + '"]');
    let pos = '50% 50%';
    let zoom = 'auto 160%';
    if (spot) {
      const left = parseFloat(spot.style.left) + parseFloat(spot.style.width) / 2;
      const top = parseFloat(spot.style.top) + parseFloat(spot.style.height) / 2;
      pos = left + '% ' + top + '%';
      zoom = 'auto 220%';
    }
    // the sideways position is a variable so a phone can look around (see LOOK AROUND)
    const parts = pos.split(' ');
    roomLook.base = parseFloat(parts[0]);
    return el('div', { class: 'room-art is-borrowed', style: "background-image:url('/assets/environments/main_office.webp');background-position:var(--rx, " + parts[0] + ') ' + parts[1] + ';background-size:' + zoom });
  }

  function paperNote(room, extra) {
    return el('div', { class: 'room-note ui on-dark ui-glass' }, [
      el('div', { class: 'eyebrow', text: room.dept }),
      el('h2', { text: room.title }),
      el('p', { text: room.desc })
    ].concat(extra || []));
  }

  // <Start> STAGE — every room speaks like the Teller counter: bare title and explanation
  // on the art (with shadow), then glass cards, then one quiet line underneath.
  const ROOM_INTRO = {
    map: 'Every issue is written from somewhere. The places named in your letters are pinned here, so you can see where each month\u2019s post comes from.',
    museum: 'Small objects travel with the post. The ones that reach you are kept here, each filed beside the issue it came with.',
    archives: 'Every issue you receive is filed here. Open a shelf to read its letters again, whenever you like.',
    notices: 'Announcements from the post office: opening times, issue dates and news from the town. The next issue is always announced here first.',
    dispatch: 'Once a letter is sealed it passes through Central Dispatch: packed, handed to the courier, then delivered to your door. Follow your own from the Teller.'
  };
  const ROOM_HEAD = {
    map: 'Where does the post come from?',
    archives: 'What has already reached you?',
    notices: 'What is the post office saying?',
    museum: 'What was left in the post?',
    dispatch: 'Where is my letter now?'
  };
  const ROOM_NUM = { map: '01', teller: '02', archives: '03', notices: '04', museum: '05', dispatch: '06' };
  // The four corners every room shares with the Teller: identity, room number, footer line.
  // <Start> COVERS: only our own picture addresses are ever used as an image source
  function safeCover(v) { v = String(v || ''); return /^\/api\/image\?id=IMG-[A-Z0-9]+$/.test(v) || /^\/assets\/[\w\-./]+$/.test(v) ? v : ''; }
  // <Finish> COVERS
  // <Start> FOOTER ROOM LINKS: plain text, one row, no cards
  const LINK_ORDER = ['map', 'teller', 'archives', 'notices', 'museum', 'dispatch'];
  function roomLinks(current, go) {
    const nav = el('nav', { class: 'room-links', 'aria-label': 'Rooms' });
    LINK_ORDER.forEach((key, i) => {
      if (i) nav.appendChild(el('span', { class: 'room-links-dot', 'aria-hidden': 'true', text: '\u00b7' }));
      if (key === current) nav.appendChild(el('span', { class: 'room-link is-current', 'aria-current': 'page', text: ROOMS[key].title }));
      else nav.appendChild(el('a', { class: 'room-link', href: '#room=' + key, text: ROOMS[key].title, onclick: (e) => { e.preventDefault(); go(key); } }));
    });
    return nav;
  }
  function inRoomGo(key) { if (state.scene === 'room') switchRoom(key); else goToRoom(key); }
  window.addEventListener('message', (event) => {
    if (event.origin !== location.origin || !event.data || typeof event.data.room !== 'string') return;
    const key = event.data.room;
    if (LINK_ORDER.indexOf(key) < 0 || key === state.room) return;
    if (state.scene === 'room') switchRoom(key);
  });
  const lobbyLinks = $('lobby-links');
  if (lobbyLinks) lobbyLinks.appendChild(roomLinks(null, goToRoom));
  // <Finish> FOOTER ROOM LINKS

  function roomHud(key) {
    const room = ROOMS[key];
    return el('div', { class: 'room-hud' }, [
      el('div', { class: 'hud-id' }, [
        el('span', { class: 'hud-kicker', text: 'Narehate Postal Service' }),
        el('h1', { class: 'hud-title', text: room.title }),
        el('span', { class: 'hud-dept', text: room.dept })
      ]),
      el('div', { class: 'hud-num' }, [el('span', { text: ROOM_NUM[key] || '' }), el('small', { text: 'Central Office' })]),
      el('p', { class: 'hud-foot', text: 'Narehate Postal Service \u00b7 ' + room.dept }),
      roomLinks(key, inRoomGo)
    ]);
  }
  function stageEl(key, children, extraClass) {
    const room = ROOMS[key];
    return el('div', { class: 'room-stage ui on-dark' + (extraClass ? ' ' + extraClass : '') }, [
      el('h2', { class: 'stage-title', text: siteText('text_' + key + '_head') || ROOM_HEAD[key] || room.title }),
      el('p', { class: 'stage-intro', text: siteText('text_' + key + '_intro') || ROOM_INTRO[key] || room.desc })
    ].concat(children || []));
  }
  function stageCard(name, text, onclick) {
    return el('button', { type: 'button', class: 'stage-card', onclick }, [
      el('span', { class: 'stage-card-name', text: name }),
      el('span', { class: 'stage-card-text', text })
    ]);
  }
  function stageNote(text) { return el('p', { class: 'stage-note', text }); }
  function goTeller(tab) { return () => { state.tellerTab = tab; switchRoom('teller'); }; }
  // <Finish> STAGE

  async function buildRoom(key) {
    const room = ROOMS[key];
    const holder = $('room-holder');
    holder.replaceChildren();
    scenes.room.setAttribute('aria-label', room.title);
    scenes.room.classList.toggle('has-own-back', !!room.ownBack);

    if (room.path) {
      const tab = key === 'teller' && state.tellerTab ? '?tab=' + encodeURIComponent(state.tellerTab) + (state.tellerLetter ? '&letter=' + encodeURIComponent(state.tellerLetter) : '') : '';
      state.tellerTab = null; state.tellerLetter = null;
      const frame = el('iframe', { class: 'room-frame', src: room.path + tab, title: room.title });
      holder.appendChild(frame);
      await Promise.race([new Promise((r) => frame.addEventListener('load', r, { once: true })), new Promise((r) => setTimeout(r, 1400))]);
      return;
    }

    roomLook = { drag: 0, base: 50 };
    holder.appendChild(room.art ? el('div', { class: 'room-art', style: "background-image:url('" + room.art + "')" }) : borrowedView(key));
    applyRoomLook();
    holder.appendChild(el('div', { class: 'room-shade' }));
    holder.appendChild(roomHud(key)); // <Start>/<Finish> TELLER CORNERS

    if (key === 'notices') {
      const board = el('div', { class: 'notice-board', role: 'list' }, [el('p', { class: 'room-note-loading', text: '' })]);
      // <Start> NOTICE BOARD HEADER: bare title + explanation, the next issue date as the quiet line
      const nextLine = nextIssueLine();
      const stage = stageEl('notices', [
        nextLine ? stageNote('Next issue: ' + nextLine) : null
      ].filter(Boolean), 'is-top');
      holder.appendChild(stage);
      board.classList.add('has-next');
      // <Finish> NOTICE BOARD HEADER
      holder.appendChild(board);
      api('notices', null, 'GET').then((result) => {
        const notices = (result && result.notices) || [];
        board.replaceChildren();
        if (!notices.length) {
          board.replaceWith(paperNote(room, [el('p', { class: 'muted', text: 'No notices are pinned to the board today.' })]));
          return;
        }
        notices.forEach((n, i) => {
          const date = n.published_at ? new Date(n.published_at) : null;
          board.appendChild(el('article', { class: 'notice', role: 'listitem', style: '--r:' + ((i % 3) - 1) * 1.6 + 'deg;--i:' + i }, [
            el('div', { class: 'eyebrow', text: n.category || 'Notice' }),
            el('h3', { text: n.title || 'Untitled notice' }),
            el('p', { text: n.content || '' }),
            date && !isNaN(date) ? el('div', { class: 'date', text: date.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) }) : null
          ]));
        });
      }).catch(() => {
        board.replaceWith(paperNote(room, [el('p', { class: 'muted', text: 'The board could not be read just now. Try again in a moment.' })]));
      });
      return;
    }

    if (key === 'dispatch') {
      holder.appendChild(stageEl('dispatch', [
        el('div', { class: 'stage-cards' }, [
          stageCard('My Mail', 'Read the letters that have reached you.', goTeller('mail')),
          stageCard('Subscription', 'See what is booked, and add a Shopee order.', goTeller('subscription')),
          stageCard('Dispatch', 'Follow a posted letter to your door.', goTeller('dispatch'))
        ]),
        stageNote(siteText('text_dispatch_note') || 'Sending and tracking are handled at the Teller.')
      ]));
      return;
    }

    // <Start> ARCHIVES — the issues a reader has received, filed on a shelf
    if (key === 'archives') {
      const sheet = stageEl('archives', [
        el('div', { class: 'archive-body', 'aria-live': 'polite' }, [el('div', { class: 'ui-skel', style: 'height:64px' }), el('div', { class: 'ui-skel', style: 'height:64px;margin-top:10px' })])
      ]);
      holder.appendChild(sheet);
      const saved = readSession();
      api('mymail', { sessionToken: saved && saved.sessionToken }).then((result) => {
        const body = sheet.querySelector('.archive-body');
        const mail = (result && result.mail) || [];
        body.replaceChildren();
        if (!mail.length) {
          body.appendChild(el('p', { class: 'stage-note', text: siteText('text_archives_empty') || 'Nothing has been shelved yet. Your first issue will be filed here.' }));
          body.appendChild(el('button', { type: 'button', class: 'ui-btn is-primary is-small', text: 'Visit the Teller', onclick: () => switchRoom('teller') }));
          return;
        }
        const groups = new Map();
        mail.forEach((m) => {
          const k = m.issue_id || m.issue_number || '0';
          if (!groups.has(k)) groups.set(k, { number: m.issue_number, title: m.issue_title, cover: safeCover(m.issue_cover), letters: [] });
          groups.get(k).letters.push(m);
        });
        Array.from(groups.values()).sort((a, b) => String(b.number).localeCompare(String(a.number))).forEach((g, i) => {
          const unread = g.letters.filter((l) => !l.read_at).length;
          body.appendChild(el('details', { class: 'archive-issue', open: i === 0 ? '' : null }, [
            el('summary', {}, [
              g.cover ? el('img', { class: 'archive-cover', src: g.cover, alt: '', loading: 'lazy' }) : null,
              el('span', { class: 'archive-issue-name' }, [el('strong', { text: 'Issue ' + (g.number || '—') }), g.title ? el('span', { text: g.title }) : null]),
              el('span', { class: 'archive-issue-meta', text: g.letters.length + (g.letters.length === 1 ? ' letter' : ' letters') + (unread ? ' · ' + unread + ' unread' : '') })
            ]),
            el('div', { class: 'archive-letters' }, g.letters.map((l) => el('button', {
              type: 'button', class: 'archive-letter' + (l.read_at ? '' : ' is-unread'),
              onclick: () => { state.tellerTab = 'mail'; state.tellerLetter = l.archive_id; switchRoom('teller'); }
            }, [el('span', { text: l.title || 'Untitled letter' }), el('small', { text: l.date || '' })])))
          ]));
        });
      }).catch((error) => {
        sheet.querySelector('.archive-body').replaceChildren(el('p', { class: 'archive-empty', text: error.message || 'The archivist could not be reached just now.' }));
      });
      return;
    }
    // <Finish> ARCHIVES

    // <Start> MAP ROOM + MUSEUM: open when staff switch them on (Staff Room > Front page)
    if ((key === 'map' || key === 'museum') && siteText(key + '_open') === '1') {
      const body = el('div', { class: key === 'map' ? 'map-places' : 'museum-cases', 'aria-live': 'polite' }, [el('div', { class: 'ui-skel', style: 'height:64px' }), el('div', { class: 'ui-skel', style: 'height:64px;margin-top:10px' })]);
      holder.appendChild(stageEl(key, [body]));
      const saved = readSession();
      api(key === 'map' ? 'mymap' : 'mymuseum', { sessionToken: saved && saved.sessionToken }).then((result) => {
        body.replaceChildren();
        const list = (key === 'map' ? result.places : result.items) || [];
        if (!list.length) {
          body.appendChild(el('p', { class: 'stage-note', text: siteText('text_' + key + '_empty') || (key === 'map' ? 'No place has been pinned yet. Places appear here once you have opened the letters that name them.' : 'No object has reached you yet. Objects are filed here beside the letter they came with.') }));
          body.appendChild(el('button', { type: 'button', class: 'ui-btn is-primary is-small', text: 'Visit the Teller', onclick: () => switchRoom('teller') }));
          return;
        }
        list.forEach((x) => {
          if (key === 'map') {
            body.appendChild(el('article', { class: 'map-place' }, [
              el('span', { class: 'map-pin', 'aria-hidden': 'true', text: '\u25c9' }),
              el('div', {}, [
                el('strong', { text: x.name }),
                x.type ? el('small', { text: x.type }) : null,
                x.description ? el('p', { text: x.description }) : null,
                x.issues ? el('small', { class: 'map-issues', text: 'Named in issue ' + String(x.issues).split(',').join(', ') }) : null
              ])
            ]));
          } else {
            const img = safeCover(x.image);
            body.appendChild(el('article', { class: 'museum-item' }, [
              img ? el('img', { src: img, alt: x.name, loading: 'lazy' }) : el('div', { class: 'museum-noimg', 'aria-hidden': 'true', text: '\u2726' }),
              el('div', {}, [
                el('strong', { text: x.name }),
                x.type ? el('small', { text: x.type }) : null,
                x.description ? el('p', { text: x.description }) : null,
                el('small', { class: 'map-issues', text: 'Came with issue ' + (x.issue_number || '') + (x.issue_title ? ' \u00b7 ' + x.issue_title : '') })
              ])
            ]));
          }
        });
      }).catch((error) => { body.replaceChildren(el('p', { class: 'archive-empty', text: error.message || 'The room could not be opened just now.' })); });
      return;
    }
    // <Finish> MAP ROOM + MUSEUM

    // <Start> OPENING SOON NOTE (Map Room, Archives, Museum)
    const SOON = {
      map: 'The cartographers are still inking the first routes. Charts will be pinned here as each issue goes out.',
      museum: 'The curators are labelling the first objects left in the post. The cases open with the first issue.'
    };
    holder.appendChild(stageEl(key, [
      el('div', {}, [el('span', { class: 'ui-seal is-pending', text: 'Opening soon' })]),
      el('p', { class: 'stage-intro soon-line', text: siteText('text_' + key + '_soon') || SOON[key] || 'This department has not opened its doors yet.' }),
      el('div', { class: 'stage-cards is-two' }, [
        stageCard('Visit the Teller', 'Subscribe and read your letters.', () => switchRoom('teller')),
        stageCard('Notice Board', 'Hear when the doors open.', () => switchRoom('notices'))
      ])
    ]));
    // <Finish> OPENING SOON NOTE
  }

  async function enterRoom(rawKey, opts) {
    opts = opts || {};
    let key = rawKey;
    if (!ROOMS[key]) return;
    if (ROOMS[key].alias) key = ROOMS[key].alias;
    if (!state.user) return;
    if (state.busy) return;
    if (state.scene === 'room' && state.room === key) return;
    state.busy = true;
    try {
      if (state.scene === 'room') {
        await switchRoom(key, true);
        return;
      }
      const spot = opts.from || document.querySelector('.hotspot[data-room="' + key + '"]');
      const at = spot ? centerOf(spot) : { x: 50, y: 50 };
      aim('lobby', { x: at.x, y: at.y, scale: 2.3, blur: 5, light: 0.45, time: 1.0 });
      const roomReady = buildRoom(key);
      await wait(750);
      await roomReady;
      state.room = key;
      nameTab(key);
      scenes.room.classList.remove('is-settled');
      buzz(12);
      show('room');
      if (!opts.fromHistory) route('#room=' + key);
      await nextFrame();
      scenes.room.classList.add('is-settled');
      $('room-back').focus({ preventScroll: true });
    } finally {
      state.busy = false;
    }
  }

  // The browser tab (and a screen reader) should say which room this is.
  function nameTab(key) { document.title = key && ROOMS[key] ? ROOMS[key].title + ' · Narehate' : 'Narehate Postal Service'; }

  async function switchRoom(key, alreadyBusy) {
    if (!alreadyBusy && state.busy) return;
    state.busy = true;
    try {
      scenes.room.classList.remove('is-settled');
      await wait(500);
      await buildRoom(key);
      state.room = key;
      nameTab(key);
      route('#room=' + key, true);
      await nextFrame();
      scenes.room.classList.add('is-settled');
    } finally {
      if (!alreadyBusy) state.busy = false;
    }
  }

  async function leaveRoom(opts) {
    opts = opts || {};
    if (state.scene !== 'room' || state.busy) return;
    state.busy = true;
    try {
      scenes.room.classList.remove('is-settled');
      show('lobby');
      if (!opts.fromHistory) route('#lobby');
      await wait(60);
      resetCamera('lobby');      // the camera steps back out of the room
      setTimeout(() => { if (state.scene !== 'room') $('room-holder').replaceChildren(); }, 1000);
      state.room = null;
      nameTab(null);
    } finally {
      state.busy = false;
    }
  }

  $('room-back').addEventListener('click', () => leaveRoom());
  // The Teller room (an inner page) calls this for its own back button.
  window.closeRoom = function () { leaveRoom(); };

  /* ---------------- start ---------------- */
  function preload(src) {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = img.onerror = () => resolve();
      img.src = src;
    });
  }

  // <Start> SITE SETTINGS helpers
  function siteText(key) { return ((state.site && state.site.settings) || {})[key] || ''; }
  function applySiteText() {
    const motto = document.querySelector('.lobby-motto');
    if (motto && siteText('text_lobby_intro')) motto.textContent = siteText('text_lobby_intro');
    const hint = document.getElementById('login-hint');
    if (hint && siteText('text_signin_hint')) { hint.textContent = siteText('text_signin_hint'); hint.hidden = false; }
  }
  function nextIssueLine() {
    const iso = state.site && state.site.nextIssueDate;
    if (!iso) return null;
    const d = new Date(iso + 'T00:00:00');
    if (isNaN(d)) return null;
    const days = Math.round((d - new Date(new Date().toDateString())) / 86400000);
    const when = days <= 0 ? 'today' : days === 1 ? 'tomorrow' : 'in ' + days + ' days';
    return d.toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' }) + ' (' + when + ')';
  }
  // <Finish> SITE SETTINGS helpers

  async function boot() {
    applyTimeOfDay();
    setInterval(applyTimeOfDay, 10 * 60 * 1000);
    addAtmosphere();
    const status = $('loader-status');
    const lines = ['Lighting the lamps…', 'Sorting the morning post…', 'Unlocking the front door…'];
    let line = 0;
    const ticker = setInterval(() => { line = (line + 1) % lines.length; status.textContent = lines[line]; }, 1100);

    const configP = api('config', null, 'GET').then((c) => { state.config = c || {}; }).catch(() => {});
    // <Start> SITE SETTINGS: prices, issue day and wording set in the Staff Room
    const siteP = api('sitesettings', null, 'GET').then((r) => { state.site = r || {}; }).catch(() => {});
    const saved = readSession();
    const sessionP = saved
      ? api('sessionvalidate', { sessionToken: saved.sessionToken }).then((r) => { state.user = r.user; }).catch((err) => {
          if (err.result && (err.result.expired || err.result.authenticated === false)) clearSession();
        })
      : Promise.resolve();
    await Promise.all([
      preload('/assets/environments/door.webp'),
      sessionP,
      configP,
      siteP,
      new Promise((r) => setTimeout(r, calm() ? 0 : 900))
    ]);
    clearInterval(ticker);
    applySiteText();
    // <Finish> SITE SETTINGS

    setDoorHint();
    setupGoogle();
    // warm the next pictures in the background
    ['main_office.webp', 'registration-bg.webp', 'NOTIFICATION.webp', 'DISPATCH.webp'].forEach((f) => preload('/assets/environments/' + f));

    const hash = location.hash;
    // Arrive on the street, a little too close, and let the camera settle.
    aim('street', { x: 50, y: 55, scale: 1.08, blur: 4, instant: true });
    if (state.user && (hash === '#lobby' || hash.startsWith('#room='))) {
      setGreeting();
      show('lobby');
      body.classList.remove('is-loading');
      resetCamera('street', true);
      if (hash.startsWith('#room=')) setTimeout(() => enterRoom(hash.slice(6), { fromHistory: true }), 400);
    } else if (!state.user && hash === '#register') {
      show('street');
      body.classList.remove('is-loading');
      resetCamera('street');
      setTimeout(() => openRegistration({ fromHistory: true }), 300);
    } else {
      show('street');
      route('#street', true);
      body.classList.remove('is-loading');
      await nextFrame();
      resetCamera('street');
    }
    dust.start();
  }

  boot();
})();
