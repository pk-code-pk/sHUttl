// 2D map: a pre-rendered base image, the rotating minimap, and the full map with fast travel.

const COL = {
  bg: '#ebe4d4', park: '#c6d7a2', grass: '#cfdcb0', garden: '#c8daa6', wood: '#b1c990', pitch: '#abd091', cemetery: '#cbd6b4',
  flowerbed: '#e6c3cf', parking: '#dcd6ca', plaza: '#e6d9c4', playground: '#ecd9a8', sand: '#eadfb9', track: '#dba488', pool: '#9cc7dd',
  construction: '#dccfb6', water: '#9dc4d9', deck: '#c2b8a5', road: '#ffffff', casing: '#cdc3af', major: '#f9ecc0', path: '#d5c8b1',
  building: '#c9bcab', harvard: '#a51c30', outline: 'rgba(60,30,25,0.25)',
};

export function renderBaseMap(world, pp) {
  const { x0, z0, x1, z1 } = world.bounds;
  const cv = document.createElement('canvas');
  cv.width = Math.round((x1 - x0) * pp); cv.height = Math.round((z1 - z0) * pp);
  const g = cv.getContext('2d');
  g.fillStyle = COL.bg; g.fillRect(0, 0, cv.width, cv.height);
  g.setTransform(pp, 0, 0, pp, -x0 * pp, -z0 * pp);
  const poly = (ring, holes) => {
    g.beginPath();
    for (const r of [ring, ...(holes || [])]) { g.moveTo(r[0][0], r[0][1]); for (let i = 1; i < r.length; i++) g.lineTo(r[i][0], r[i][1]); g.closePath(); }
  };
  const line = (p) => { g.beginPath(); g.moveTo(p[0][0], p[0][1]); for (let i = 1; i < p.length; i++) g.lineTo(p[i][0], p[i][1]); };
  for (const a of world.areas) { g.fillStyle = COL[a.k] || COL.grass; poly(a.ring, a.holes); g.fill('evenodd'); }
  g.fillStyle = COL.water;
  for (const w of world.water) { poly(w.ring); g.fill(); }
  g.fillStyle = COL.deck;
  for (const d of world.decks) { poly(d.ring); g.fill(); }
  g.lineCap = 'round'; g.lineJoin = 'round';
  g.strokeStyle = COL.deck;
  for (const b of world.bridgeLines) { g.lineWidth = b.w; line(b.p); g.stroke(); }
  g.strokeStyle = COL.casing;
  for (const r of world.roads) { g.lineWidth = r.w + 1.6; line(r.p); g.stroke(); }
  for (const r of world.roads) { g.strokeStyle = r.major ? COL.major : COL.road; g.lineWidth = r.w; line(r.p); g.stroke(); }
  g.strokeStyle = COL.path;
  for (const p of world.paths) { if (p.k === 'crossing') continue; g.lineWidth = Math.max(1.4, p.w * 0.8); line(p.p); g.stroke(); }
  for (const st of world.stadiums) { g.strokeStyle = COL.harvard; g.lineWidth = 5; poly(st.ring); g.stroke(); }
  g.lineWidth = 0.6; g.strokeStyle = COL.outline;
  for (const b of world.buildings) { g.fillStyle = b.hv ? COL.harvard : COL.building; poly(b.ring, b.holes); g.fill('evenodd'); g.stroke(); }
  return cv;
}

export function createMinimap(game, base, pp) {
  const cv = document.getElementById('minimap'), g = cv.getContext('2d'), nEl = document.getElementById('mini-n');
  const S = cv.width, c = S / 2, k = (c / 125) / pp;
  const { x0, z0 } = game.world.bounds;
  return {
    draw() {
      const p = game.player, yaw = p.cam.yaw, pos = game.shuttles.riding ? game.shuttles.riding.pos : p.pos;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.fillStyle = COL.bg; g.fillRect(0, 0, S, S);
      g.translate(c, c); g.rotate(yaw); g.scale(k, k); g.translate(-(pos.x - x0) * pp, -(pos.z - z0) * pp);
      g.drawImage(base, 0, 0);
      const M = (x, z) => [(x - x0) * pp, (z - z0) * pp];
      for (const l of game.world.landmarks) {
        if (game.found.has(l.id)) continue;
        if (Math.hypot(l.x - pos.x, l.z - pos.z) > 200) continue;
        const [mx, mz] = M(l.x, l.z);
        g.fillStyle = '#e2a91f'; g.strokeStyle = '#14080b'; g.lineWidth = 1.2 / k;
        g.beginPath(); g.moveTo(mx, mz - 5 / k); g.lineTo(mx + 4 / k, mz); g.lineTo(mx, mz + 5 / k); g.lineTo(mx - 4 / k, mz); g.closePath(); g.fill(); g.stroke();
      }
      for (const c of game.night ? game.night.crimes : []) {
        if (c.done) continue;
        const [mx, mz] = M(c.x, c.z);
        g.fillStyle = '#3f86ff'; g.strokeStyle = '#fff'; g.lineWidth = 2 / k;
        g.beginPath(); g.arc(mx, mz, 7 / k, 0, 7); g.fill(); g.stroke();
      }
      for (const b of game.shuttles.buses) {
        const [mx, mz] = M(b.pos.x, b.pos.z);
        g.fillStyle = b.route.color; g.strokeStyle = '#fff'; g.lineWidth = 1.5 / k;
        g.beginPath(); g.arc(mx, mz, 4.5 / k, 0, 7); g.fill(); g.stroke();
      }
      g.setTransform(1, 0, 0, 1, c, c);
      g.rotate(Math.PI - p.heading + yaw);
      g.fillStyle = '#a51c30'; g.strokeStyle = '#fff'; g.lineWidth = 3;
      g.beginPath(); g.moveTo(0, -15); g.lineTo(10, 11); g.lineTo(0, 5); g.lineTo(-10, 11); g.closePath(); g.stroke(); g.fill();
      nEl.style.left = `${50 + Math.sin(yaw) * 44}%`; nEl.style.top = `${50 - Math.cos(yaw) * 44}%`;
    },
  };
}

export function createBigMap(game, base, pp) {
  const cv = document.getElementById('bigmap'), g = cv.getContext('2d'), tip = document.getElementById('map-tip');
  const { x0, z0, x1, z1 } = game.world.bounds;
  const view = { x: 0, z: 0, k: 0.6 };
  let W = 0, H = 0, dpr = 1, open = false;
  const toScreen = (x, z) => [W / 2 + (x - view.x) * view.k, H / 2 + (z - view.z) * view.k];
  const toWorld = (sx, sy) => [view.x + (sx - W / 2) / view.k, view.z + (sy - H / 2) / view.k];
  const clamp = () => {
    view.k = Math.max(Math.min(W / (x1 - x0), H / (z1 - z0)) * 0.9, Math.min(6, view.k));
    view.x = Math.max(x0, Math.min(x1, view.x)); view.z = Math.max(z0, Math.min(z1, view.z));
  };
  const targets = () => {
    const out = [];
    for (const l of game.world.landmarks) out.push({ x: l.x, z: l.z, name: l.name, found: game.found.has(l.id), kind: 'place', l });
    for (const s of game.world.shuttle.stops) out.push({ x: s.sx ?? s.x, z: s.sz ?? s.z, name: `${s.name} shuttle stop`, found: true, kind: 'stop' });
    return out;
  };
  const pick = (sx, sy) => {
    let best = null, bd = 18;
    for (const t of targets()) { const [tx, ty] = toScreen(t.x, t.z); const d = Math.hypot(tx - sx, ty - sy); if (d < bd) { bd = d; best = t; } }
    return best;
  };
  const draw = () => {
    if (!open) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = COL.bg; g.fillRect(0, 0, W, H);
    const [ox, oy] = toScreen(x0, z0);
    g.imageSmoothingQuality = 'high';
    g.drawImage(base, ox, oy, (x1 - x0) * view.k, (z1 - z0) * view.k);
    g.lineCap = 'round'; g.lineJoin = 'round';
    for (const b of game.shuttles.buses) {
      g.strokeStyle = b.route.color; g.globalAlpha = 0.55; g.lineWidth = 2.5;
      g.beginPath();
      b.route.line.forEach((q, i) => { const [sx, sy] = toScreen(q[0], q[1]); if (i) g.lineTo(sx, sy); else g.moveTo(sx, sy); });
      g.stroke(); g.globalAlpha = 1;
    }
    g.font = '600 12px Figtree, system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'top';
    for (const t of targets()) {
      const [sx, sy] = toScreen(t.x, t.z);
      if (sx < -40 || sy < -40 || sx > W + 40 || sy > H + 40) continue;
      if (t.kind === 'stop') { g.fillStyle = '#fff'; g.strokeStyle = '#14080b'; g.lineWidth = 2; g.beginPath(); g.rect(sx - 4, sy - 4, 8, 8); g.fill(); g.stroke(); continue; }
      if (t.found) {
        g.fillStyle = t.l.group === 'house' ? '#14080b' : '#a51c30'; g.strokeStyle = '#fff'; g.lineWidth = 2;
        g.beginPath(); g.arc(sx, sy, 5.5, 0, 7); g.fill(); g.stroke();
        if (view.k > 0.75) { g.lineWidth = 3.5; g.strokeStyle = 'rgba(235,228,212,0.92)'; g.strokeText(t.name, sx, sy + 8); g.fillStyle = '#14080b'; g.fillText(t.name, sx, sy + 8); }
      } else {
        g.fillStyle = '#e2a91f'; g.strokeStyle = '#14080b'; g.lineWidth = 1.5;
        g.beginPath(); g.moveTo(sx, sy - 7); g.lineTo(sx + 5.5, sy); g.lineTo(sx, sy + 7); g.lineTo(sx - 5.5, sy); g.closePath(); g.fill(); g.stroke();
      }
    }
    for (const b of game.shuttles.buses) {
      const [sx, sy] = toScreen(b.pos.x, b.pos.z);
      g.fillStyle = b.route.color; g.strokeStyle = '#fff'; g.lineWidth = 2;
      g.beginPath(); g.arc(sx, sy, 6, 0, 7); g.fill(); g.stroke();
    }
    for (const c of game.night ? game.night.crimes : []) {
      if (c.done) continue;
      const [sx, sy] = toScreen(c.x, c.z);
      g.fillStyle = '#3f86ff'; g.strokeStyle = '#fff'; g.lineWidth = 2.5;
      g.beginPath(); g.arc(sx, sy, 9, 0, 7); g.fill(); g.stroke();
      g.fillStyle = '#fff'; g.font = '700 12px Figtree, system-ui, sans-serif'; g.textBaseline = 'middle'; g.fillText('Y', sx, sy + 0.5); g.textBaseline = 'top'; g.font = '600 12px Figtree, system-ui, sans-serif';
    }
    const p = game.player, [px, py] = toScreen(p.pos.x, p.pos.z);
    g.save(); g.translate(px, py); g.rotate(Math.PI - p.heading);
    g.fillStyle = '#a51c30'; g.strokeStyle = '#fff'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(0, -13); g.lineTo(9, 10); g.lineTo(0, 5); g.lineTo(-9, 10); g.closePath(); g.stroke(); g.fill();
    g.restore();
  };
  const resize = () => {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1); W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    clamp(); draw();
  };

  // pan / zoom / click
  const ptrs = new Map();
  let moved = 0, pinch = 0;
  cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY]); moved = 0; pinch = 0; });
  cv.addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) { const t = pick(e.offsetX, e.offsetY); tip.hidden = !t; if (t) tip.textContent = t.found ? t.name : 'Not found yet. Walk there to discover it.'; return; }
    ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
      if (pinch) view.k *= d / pinch;
      pinch = d; moved += 10;
    } else {
      const dx = e.offsetX - prev[0], dy = e.offsetY - prev[1];
      moved += Math.abs(dx) + Math.abs(dy);
      view.x -= dx / view.k; view.z -= dy / view.k;
    }
    clamp(); draw();
  });
  const up = (e) => {
    if (ptrs.size === 1 && moved < 6) {
      const t = pick(e.offsetX, e.offsetY);
      if (t && t.found) game.travel(t.x, t.z, t.name);
      else if (t) { tip.hidden = false; tip.textContent = 'Not found yet. Walk there to discover it.'; }
    }
    ptrs.delete(e.pointerId); pinch = 0;
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); });
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [wx, wz] = toWorld(e.offsetX, e.offsetY);
    view.k *= Math.exp(-e.deltaY * 0.0015); clamp();
    view.x = wx - (e.offsetX - W / 2) / view.k; view.z = wz - (e.offsetY - H / 2) / view.k;
    clamp(); draw();
  }, { passive: false });
  addEventListener('resize', () => { if (open) resize(); });

  return {
    open() { open = true; const p = game.player.pos; view.x = p.x; view.z = p.z; view.k = 0.85; tip.hidden = true; requestAnimationFrame(resize); },
    close() { open = false; },
    draw,
    get isOpen() { return open; },
  };
}
