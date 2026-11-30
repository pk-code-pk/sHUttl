import * as THREE from 'three';
import { GeoBuilder } from './world/meshutil.js';

const SPEED = 9.5, DWELL = 7;
const C = (h) => new THREE.Color(h);

function busMesh(color) {
  const gb = new GeoBuilder();
  gb.color(C('#f1eee6')); gb.box(0, 0.55, 0, 2.5, 2.35, 9.6);
  gb.color(C('#a51c30')); gb.box(0, 0.5, 0, 2.54, 0.55, 9.64);
  gb.color(C(color)); gb.box(0, 2.72, 0, 2.54, 0.2, 9.64);
  gb.color(C('#1b222c'));
  for (const s of [-1, 1]) for (let i = 0; i < 6; i++) gb.box(s * 1.24, 1.55, -3.6 + i * 1.35, 0.06, 0.95, 1.1);
  gb.box(0, 1.45, 4.79, 2.2, 1.15, 0.05); gb.box(0, 1.55, -4.79, 2.0, 0.9, 0.05);
  gb.color(C('#15161a'));
  for (const s of [-1, 1]) for (const z of [-3.1, 3.2]) gb.box(s * 1.1, 0, z, 0.34, 0.95, 0.95);
  gb.color(C('#ffe9b0')); gb.box(-0.85, 0.75, 4.8, 0.36, 0.2, 0.05); gb.box(0.85, 0.75, 4.8, 0.36, 0.2, 0.05);
  gb.color(C('#d6392e')); gb.box(-0.9, 0.9, -4.8, 0.3, 0.2, 0.05); gb.box(0.9, 0.9, -4.8, 0.3, 0.2, 0.05);
  const m = new THREE.Mesh(gb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
  m.castShadow = true;
  return m;
}

function labelSprite(text, color) {
  const cv = document.createElement('canvas');
  cv.width = 512; cv.height = 96;
  const g = cv.getContext('2d');
  g.font = '600 46px Figtree, system-ui, sans-serif';
  const w = Math.min(500, g.measureText(text).width + 56);
  g.fillStyle = color; g.beginPath(); g.roundRect((512 - w) / 2, 10, w, 76, 38); g.fill();
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 50, 470);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  s.scale.set(8, 1.5, 1);
  return s;
}

export function createShuttles(game) {
  const { world, scene } = game;
  const group = new THREE.Group();
  group.name = 'shuttles';
  scene.add(group);
  const stopByPos = (x, z) => {
    let best = null, bd = 1e9;
    for (const s of world.shuttle.stops) { const d = Math.hypot(s.x - x, s.z - z); if (d < bd) { bd = d; best = s; } }
    return best;
  };

  const buses = [];
  world.shuttle.routes.forEach((r, ri) => {
    let line = r.line.slice();
    const loop = Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < 90;
    if (loop) line.push(line[0]);
    const cum = [0];
    for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
    const total = cum[cum.length - 1];
    if (total < 200) return;
    const at = (s) => {
      s = ((s % total) + total) % total;
      let lo = 0, hi = cum.length - 1;
      while (hi - lo > 1) { const m = (lo + hi) >> 1; if (cum[m] <= s) lo = m; else hi = m; }
      const t = (s - cum[lo]) / (cum[hi] - cum[lo] || 1), a = line[lo], b = line[hi];
      const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1;
      return { x: a[0] + dx * t, z: a[1] + dz * t, dx: dx / l, dz: dz / l };
    };
    // stops in route order, each pinned to the first place the route passes them after the previous stop
    const stops = [];
    let from = 0;
    for (const sp of r.stopPts) {
      let best = -1, bd = 45;
      for (let s = from; s < total; s += 4) {
        const q = at(s), d = Math.hypot(q.x - sp[0], q.z - sp[1]);
        if (d < bd) { bd = d; best = s; } else if (best >= 0 && d > bd + 50) break;
      }
      if (best < 0) continue;
      const st = stopByPos(sp[0], sp[1]);
      stops.push({ s: best, name: st ? st.name : 'Stop', stop: st });
      from = best + 20;
    }
    if (stops.length < 2) return;
    const mesh = busMesh(r.color);
    const label = labelSprite(r.name, r.color);
    label.position.set(0, 4.4, 0);
    mesh.add(label);
    group.add(mesh);
    const bus = { route: r, at, total, stops, loop, s: ((ri * 0.37) % 1) * total, state: 'drive', wait: 0, next: 0, mesh, pos: new THREE.Vector3(), speed: SPEED, dir: 1 };
    bus.next = stops.findIndex((st) => st.s > bus.s);
    if (bus.next < 0) bus.next = 0;
    buses.push(bus);
  });

  // stop signs
  {
    const gb = new GeoBuilder();
    for (const s of world.shuttle.stops) {
      let dir = null;
      for (const b of buses) for (const st of b.stops) if (st.stop === s && !dir) dir = b.at(st.s);
      s.sx = dir ? dir.x - dir.dz * 5.4 : s.x + 3; s.sz = dir ? dir.z + dir.dx * 5.4 : s.z;
      const rot = dir ? Math.atan2(-dir.dz, dir.dx) : 0;
      gb.color(C('#2a2c30')); gb.prism(s.sx, 0, s.sz, 0.06, 2.9, 0.06, 5, 0, false);
      gb.color(C('#a51c30')); gb.box(s.sx, 2.25, s.sz, 0.75, 0.75, 0.07, rot);
      gb.color(C('#f1eee6')); gb.box(s.sx, 2.5, s.sz, 0.5, 0.25, 0.09, rot);
    }
    const m = new THREE.Mesh(gb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }));
    m.castShadow = true;
    group.add(m);
  }

  const api = { buses, group, riding: null };

  api.update = (dt, playerPos) => {
    for (const b of buses) {
      const target = b.stops[b.next];
      if (b.state === 'drive') {
        let gap = target.s - b.s; if (gap < 0) gap += b.total;
        const want = Math.min(SPEED, Math.max(2.2, gap * 0.55));
        b.speed += (want - b.speed) * Math.min(1, dt * 2);
        b.s = (b.s + b.speed * dt) % b.total;
        let after = target.s - b.s; if (after < 0) after += b.total;
        if (gap < 1.5 || after > gap + 5) { b.s = target.s; b.state = 'dwell'; b.wait = DWELL; b.speed = 0; }
      } else {
        b.wait -= dt;
        const near = playerPos && api.riding !== b && Math.hypot(playerPos.x - b.pos.x, playerPos.z - b.pos.z) < 14;
        if (near && b.wait < 1.5 && (b.held = (b.held || 0) + dt) < 14) b.wait = 1.5;
        if (b.wait <= 0) { b.state = 'drive'; b.held = 0; b.at_stop = null; b.next = (b.next + 1) % b.stops.length; }
      }
      const q = b.at(b.s);
      b.pos.set(q.x - q.dz * 1.7, 0.1, q.z + q.dx * 1.7); // keep right
      b.mesh.position.copy(b.pos);
      const want = Math.atan2(q.dx, q.dz);
      let d = want - b.mesh.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d));
      b.mesh.rotation.y += d * Math.min(1, dt * 5);
    }
  };

  api.currentStop = (b) => (b.state === 'dwell' ? b.stops[b.next] : null);
  api.nextStop = (b) => (b.state === 'dwell' ? b.stops[(b.next + 1) % b.stops.length] : b.stops[b.next]);
  api.boardable = (pos) => {
    let best = null, bd = 12;
    for (const b of buses) {
      if (b.state !== 'dwell') continue;
      const d = Math.hypot(pos.x - b.pos.x, pos.z - b.pos.z);
      if (d < bd) { bd = d; best = b; }
    }
    return best;
  };
  // Seconds until the next bus reaches a stop, with its route: the in-game arrivals board.
  api.eta = (stop) => {
    let best = null;
    for (const b of buses) {
      for (let i = 0; i < b.stops.length; i++) {
        if (b.stops[i].stop !== stop) continue;
        let ds = b.stops[i].s - b.s; if (ds < 0) ds += b.total;
        let between = (i - b.next + b.stops.length) % b.stops.length;
        const t = ds / (SPEED * 0.85) + between * DWELL + (b.state === 'dwell' ? Math.max(0, b.wait) : 0);
        if (b.state === 'dwell' && b.stops[b.next].stop === stop) { best = { t: 0, bus: b }; continue; }
        if (!best || t < best.t) best = { t, bus: b };
      }
    }
    return best;
  };
  api.nearStop = (pos) => {
    for (const s of world.shuttle.stops) if (Math.hypot(pos.x - s.sx, pos.z - s.sz) < 9 || Math.hypot(pos.x - s.x, pos.z - s.z) < 8) return s;
    return null;
  };
  return api;
}
