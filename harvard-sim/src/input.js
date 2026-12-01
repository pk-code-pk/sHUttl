// Keyboard, mouse (pointer lock when the browser allows it, drag otherwise) and touch.
export function createInput(canvas) {
  const input = {
    move: { x: 0, y: 0 }, look: { dx: 0, dy: 0 }, turn: 0, zoom: 0, run: false, jumpHeld: false,
    locked: false, enabled: false, touch: false, used: false, hero: false, typed: '',
    _pressed: new Set(), _keys: new Set(), _joy: { x: 0, y: 0 }, _btn: { run: false, jump: false },
    take(a) { if (this._pressed.has(a)) { this._pressed.delete(a); return true; } return false; },
    press(a) { this._pressed.add(a); },
    clear() { this._pressed.clear(); this._keys.clear(); this._joy.x = this._joy.y = 0; this._btn.jump = false; },
  };
  const ACTIONS = { Space: 'jump', KeyE: 'interact', KeyF: 'grapple', KeyQ: 'grapple', KeyJ: 'strike', KeyK: 'counter', KeyN: 'night', Enter: 'interact', KeyB: 'bike', KeyM: 'map', Escape: 'menu', KeyP: 'menu', KeyV: 'view', KeyY: 'tag', Digit1: 'say0', Digit2: 'say1', Digit3: 'say2', Digit4: 'say3', Digit5: 'say4', Digit6: 'say5', Digit7: 'say6', Digit8: 'say7', KeyR: 'respawn', KeyT: 'time', KeyL: 'list', KeyC: 'photo' };
  const typing = (e) => /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '');

  addEventListener('keydown', (e) => {
    if (typing(e) || e.metaKey || e.ctrlKey) return;
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    if (e.key && e.key.length === 1) input.typed = (input.typed + e.key.toLowerCase()).slice(-12);
    input._keys.add(e.code);
    if (ACTIONS[e.code]) input._pressed.add(ACTIONS[e.code]);
    input.used = true;
  });
  addEventListener('keyup', (e) => input._keys.delete(e.code));
  addEventListener('blur', () => input._keys.clear());

  // --- mouse
  let dragging = false, dragMoved = 0;
  const SENS = 0.0026;
  canvas.addEventListener('mousedown', (e) => {
    if (!input.enabled || input.touch) return;
    dragging = true; dragMoved = 0;
    if (input.hero) {
      if (e.button === 2) input._pressed.add('counter');
      else if (e.button === 0 && input.locked) input._pressed.add('strike');
    }
    if (!input.locked && e.button === 0) {
      try { const r = canvas.requestPointerLock?.(); if (r && r.catch) r.catch(() => {}); } catch { /* no pointer lock here */ }
    }
  });
  addEventListener('mouseup', (e) => {
    // without pointer lock a drag looks around, so only a clean click throws a punch
    if (dragging && input.hero && input.enabled && !input.locked && e.button === 0 && dragMoved < 6) input._pressed.add('strike');
    dragging = false;
  });
  addEventListener('mousemove', (e) => {
    if (!input.enabled) return;
    if (input.locked || dragging) { input.look.dx += e.movementX * SENS; input.look.dy += e.movementY * SENS; dragMoved += Math.abs(e.movementX) + Math.abs(e.movementY); }
  });
  document.addEventListener('pointerlockchange', () => { input.locked = document.pointerLockElement === canvas; });
  canvas.addEventListener('wheel', (e) => { if (input.enabled) { input.zoom += e.deltaY; e.preventDefault(); } }, { passive: false });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  input.unlock = () => { try { if (document.pointerLockElement) document.exitPointerLock(); } catch { /* ignore */ } };

  // --- touch: left side is a floating joystick, the rest of the screen looks around
  const joyEl = document.getElementById('joy'), knobEl = document.getElementById('joy-knob');
  let joyId = null, joyOrigin = null, lookId = null, lookLast = null, pinch = null;
  const setJoy = (x, y) => {
    input._joy.x = x; input._joy.y = y;
    if (knobEl) knobEl.style.transform = `translate(${x * 42}px, ${-y * 42}px)`;
  };
  canvas.addEventListener('touchstart', (e) => {
    input.touch = true; input.used = true;
    document.documentElement.classList.add('touch');
    if (!input.enabled) return;
    e.preventDefault();
    for (const t of e.changedTouches) {
      if (joyId === null && t.clientX < innerWidth * 0.42 && t.clientY > innerHeight * 0.3) {
        joyId = t.identifier; joyOrigin = { x: t.clientX, y: t.clientY };
        if (joyEl) { joyEl.style.left = `${t.clientX}px`; joyEl.style.top = `${t.clientY}px`; joyEl.classList.add('on'); }
        setJoy(0, 0);
      } else if (lookId === null) { lookId = t.identifier; lookLast = { x: t.clientX, y: t.clientY }; }
    }
    if (e.touches.length === 2 && joyId === null) {
      pinch = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
    }
  }, { passive: false });
  canvas.addEventListener('touchmove', (e) => {
    if (!input.enabled) return;
    e.preventDefault();
    if (pinch && e.touches.length === 2 && joyId === null) {
      const d = Math.hypot(e.touches[0].clientX - e.touches[1].clientX, e.touches[0].clientY - e.touches[1].clientY);
      input.zoom += (pinch - d) * 3; pinch = d;
      return;
    }
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) {
        let dx = (t.clientX - joyOrigin.x) / 48, dy = (joyOrigin.y - t.clientY) / 48;
        const l = Math.hypot(dx, dy); if (l > 1) { dx /= l; dy /= l; }
        setJoy(dx, dy);
      } else if (t.identifier === lookId) {
        input.look.dx += (t.clientX - lookLast.x) * 0.0052; input.look.dy += (t.clientY - lookLast.y) * 0.0052;
        lookLast = { x: t.clientX, y: t.clientY };
      }
    }
  }, { passive: false });
  const end = (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyId) { joyId = null; setJoy(0, 0); joyEl?.classList.remove('on'); }
      if (t.identifier === lookId) lookId = null;
    }
    if (e.touches.length < 2) pinch = null;
  };
  canvas.addEventListener('touchend', end); canvas.addEventListener('touchcancel', end);

  // on-screen buttons: <button data-act="jump"> etc.
  for (const el of document.querySelectorAll('[data-act]')) {
    const act = el.dataset.act;
    const down = (e) => {
      e.preventDefault(); input.used = true;
      if (act === 'run') { input._btn.run = !input._btn.run; el.classList.toggle('on', input._btn.run); }
      else { if (act === 'jump') input._btn.jump = true; input._pressed.add(act); }
    };
    const up = () => { if (act === 'jump') input._btn.jump = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up); el.addEventListener('pointerleave', up);
  }

  input.poll = () => {
    const k = input._keys;
    let x = (k.has('KeyD') ? 1 : 0) - (k.has('KeyA') ? 1 : 0);
    let y = (k.has('KeyW') || k.has('ArrowUp') ? 1 : 0) - (k.has('KeyS') || k.has('ArrowDown') ? 1 : 0);
    input.turn = (k.has('ArrowRight') ? 1 : 0) - (k.has('ArrowLeft') ? 1 : 0);
    if (input._joy.x || input._joy.y) { x = input._joy.x; y = input._joy.y; }
    if (!input.enabled) { x = y = 0; input.turn = 0; }
    input.move.x = x; input.move.y = y;
    const joyMag = Math.hypot(input._joy.x, input._joy.y);
    input.run = input.enabled && (k.has('ShiftLeft') || k.has('ShiftRight') || input._btn.run || joyMag > 0.96);
    input.jumpHeld = input.enabled && (k.has('Space') || input._btn.jump);
  };
  return input;
}
