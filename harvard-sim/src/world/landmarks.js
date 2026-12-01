import * as THREE from 'three';
import { GeoBuilder, ribbonMesh } from './meshutil.js';
import { hash01, pointInPoly, pointInRing, ringBounds, orientedBox, ringCentroid } from '../shared/geom.js';
import { obbOf } from './data.js';

const C = (h) => new THREE.Color(h);
const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });
const WHITE = '#e9e6dc', GOLD = '#d9b24a', SLATE = '#474c55', STONE = '#cfc8ba';

function meshOf(gb, shadows = true, mat = lambert) {
  const m = new THREE.Mesh(gb.geometry(), mat);
  m.castShadow = shadows; m.receiveShadow = true;
  return m;
}

// Walk from the centroid in a compass direction until we are over the building itself
// (courtyard Houses have their centroid in the open air).
function spotOn(b, dirX, dirZ, frac = 0.5) {
  const size = Math.sqrt(b.area);
  let last = null;
  for (let t = 0; t < size * 1.2; t += 1.5) {
    const x = b.cx + dirX * t, z = b.cz + dirZ * t;
    const inside = pointInPoly(x, z, b.ring, b.holes);
    if (inside && !last) last = { x, z, t0: t };
    if (!inside && last) { const t1 = t - 1.5; const tm = last.t0 + (t1 - last.t0) * frac; return [b.cx + dirX * tm, b.cz + dirZ * tm]; }
  }
  return last ? [last.x, last.z] : [b.cx, b.cz];
}

// A Georgian House tower: brick stage, white clock stage with a balustrade, open lantern, dome.
function cupola(gb, x, z, y, s, dome, rot = 0, brick = null, tiers = 0) {
  let b = y - 1;
  if (brick) {
    gb.color(C(brick)); gb.box(x, b, z, 6.6 * s, 6.2 * s + 1, 6.6 * s, rot);
    gb.color(C(WHITE)); gb.box(x, b + 6.2 * s + 1, z, 7.3 * s, 0.5 * s, 7.3 * s, rot);
    // balustrade
    for (let i = 0; i < 4; i++) { const a = rot + (i / 4) * Math.PI * 2; gb.box(x + Math.cos(a) * 3.45 * s, b + 6.7 * s + 1, z + Math.sin(a) * 3.45 * s, 7.1 * s, 0.9 * s, 0.22 * s, -a + Math.PI / 2); }
    y = b + 6.7 * s + 2;
  }
  for (let t = 0; t < tiers; t++) {  // extra white stages, each a little narrower (Lowell)
    const w = (5.9 - t * 0.5) * s;
    gb.color(C(WHITE)); gb.box(x, y - 1, z, w, 4.4 * s + 1, w, rot);
    gb.color(C('#2a3038'));
    for (let i = 0; i < 4; i++) { const a = rot + (i / 4) * Math.PI * 2; gb.box(x + Math.cos(a) * w * 0.5, y + 0.9 * s, z + Math.sin(a) * w * 0.5, 1.2 * s, 2.5 * s, 0.14 * s, -a + Math.PI / 2); }
    gb.color(C(WHITE)); gb.box(x, y + 4.4 * s, z, w + 0.6 * s, 0.35 * s, w + 0.6 * s, rot);
    y += 4.75 * s;
  }
  gb.color(C(WHITE));
  gb.box(x, y - 1, z, 5.2 * s, 4.2 * s + 1, 5.2 * s, rot);
  // clock faces
  gb.color(C(brick ? dome : '#2a3038'));
  for (let i = 0; i < 4; i++) { const a = rot + (i / 4) * Math.PI * 2; gb.prism(x + Math.cos(a) * 2.62 * s, y + 1.9 * s, z + Math.sin(a) * 2.62 * s, 0.001, y + 1.9 * s, 0.001, 3, 0, false); gb.box(x + Math.cos(a) * 2.62 * s, y + 1.1 * s, z + Math.sin(a) * 2.62 * s, 1.5 * s, 1.5 * s, 0.12 * s, -a + Math.PI / 2); }
  gb.color(C(WHITE));
  gb.prism(x, y + 4.2 * s, z, 2.9 * s, y + 4.7 * s, 2.9 * s, 8, rot + Math.PI / 8, true);
  gb.prism(x, y + 4.7 * s, z, 2.25 * s, y + 9.2 * s, 2.15 * s, 8, rot + Math.PI / 8, true);
  gb.color(C('#2a3038'));
  for (let i = 0; i < 8; i++) { const a = rot + (i / 8) * Math.PI * 2; gb.box(x + Math.cos(a) * 2.12 * s, y + 5.4 * s, z + Math.sin(a) * 2.12 * s, 0.9 * s, 2.9 * s, 0.25 * s, -a + Math.PI / 2); }
  gb.color(C(dome));
  gb.prism(x, y + 9.2 * s, z, 2.5 * s, y + 10.4 * s, 2.1 * s, 8, rot + Math.PI / 8, false);
  gb.prism(x, y + 10.4 * s, z, 2.1 * s, y + 12.0 * s, 0.9 * s, 8, rot + Math.PI / 8, false);
  gb.prism(x, y + 12.0 * s, z, 0.9 * s, y + 12.9 * s, 0.3 * s, 8, rot + Math.PI / 8, false);
  gb.color(C(WHITE)); gb.prism(x, y + 12.9 * s, z, 0.55 * s, y + 14.6 * s, 0.4 * s, 6, 0, true);
  gb.color(C(GOLD)); gb.prism(x, y + 14.6 * s, z, 0.16 * s, y + 17.4 * s, 0.03, 5, 0, false); gb.blob(x, y + 15.2 * s, z, 0.34 * s, 0.34 * s, 0.34 * s, 0);
}

function steeple(gb, x, z, y, s, wall, spire, rot = 0) {
  gb.color(C(wall));
  gb.box(x, 0, z, 5 * s, y + 6 * s, 5 * s, rot);
  gb.color(C(WHITE));
  gb.box(x, y + 6 * s, z, 5.5 * s, 0.5 * s, 5.5 * s, rot);
  gb.box(x, y + 6.5 * s, z, 3.9 * s, 5 * s, 3.9 * s, rot);
  gb.color(C('#2a3038'));
  for (let i = 0; i < 4; i++) { const a = rot + (i / 4) * Math.PI * 2; gb.box(x + Math.cos(a) * 1.9 * s, y + 7.4 * s, z + Math.sin(a) * 1.9 * s, 1.5 * s, 3.2 * s, 0.25 * s, -a + Math.PI / 2); }
  gb.color(C(WHITE));
  gb.prism(x, y + 11.5 * s, z, 2.3 * s, y + 15 * s, 2.0 * s, 8, rot + Math.PI / 8, true);
  gb.color(C(spire));
  gb.prism(x, y + 15 * s, z, 2.15 * s, y + 31 * s, 0.05, 8, rot + Math.PI / 8, false);
  gb.color(C(GOLD)); gb.blob(x, y + 31 * s, z, 0.3, 0.3, 0.3, 0);
}

export function buildLandmarks(world, env, collider, game) {
  const group = new THREE.Group();
  group.name = 'landmarks';
  const interactables = [];
  const B = (n) => world.buildingByName.get(n);
  const gb = new GeoBuilder();

  // ---------- towers, cupolas and steeples
  const cup = (name, dirX, dirZ, s, dome, frac = 0.5, brick = false, tiers = 0) => {
    const b = B(name); if (!b) return;
    const [x, z] = dirX === 0 && dirZ === 0 ? [b.cx, b.cz] : spotOn(b, dirX, dirZ, frac);
    const o = obbOf(b);
    cupola(gb, x, z, b.top ? b.top(x, z) : b.h, s, dome, o ? Math.atan2(-o.uz, o.ux) : 0, brick ? '#' + b.wallColor.getHexString() : null, tiers);
  };
  cup('Lowell House', 0.25, -1, 0.82, '#2f5f9e', 0.5, true, 1);
  cup('Eliot House', -0.8, 0.6, 1.0, '#5f9c8f', 0.5, true);
  cup('Dunster House', 0.15, 1, 1.05, '#b3262f', 0.5, true);
  cup('Baker Library | Bloomberg Center', 0, 0, 0.9, WHITE);
  cup('Harvard Hall', 0, 0, 0.42, WHITE);
  cup('Cabot Hall', 0, 0, 0.5, WHITE);
  cup('Moors Hall', 0, 0, 0.5, WHITE);
  cup('Eliot Hall', 0, 0, 0.42, WHITE);
  cup('McKinlock Hall', 0, 0, 0.5, WHITE);
  cup('Standish Hall', 0, 0, 0.45, WHITE);
  cup('Gore Hall', 0, 0, 0.45, WHITE);
  cup('Fay House', 0, 0, 0.4, WHITE);
  {
    const b = B('Memorial Church');
    if (b) {
      const o = obbOf(b);
      const sgn = o.uz > 0 ? 1 : -1; // the steeple stands at the end facing Tercentenary Theatre (south)
      const rot = Math.atan2(-o.uz, o.ux), fx = o.ux * sgn, fz = o.uz * sgn, px = -fz, pz = fx;
      steeple(gb, o.cx + fx * (o.hl - 6), o.cz + fz * (o.hl - 6), b.h + 3, 1.05, '#a8563f', WHITE, rot);
      // the south portico: four Doric columns under a pediment, on a broad flight of steps
      const ex = o.cx + fx * o.hl, ez = o.cz + fz * o.hl, W = 17, D = 5.5, ch = b.h - 2.2;
      gb.color(C(STONE));
      for (let i = 0; i < 4; i++) gb.box(ex + fx * (D / 2 + i * 0.55), 0, ez + fz * (D / 2 + i * 0.55), D + i * 1.1 + 1, 1.6 - i * 0.4, W + 3 + i * 1.2, rot);
      gb.color(C('#ddd7ca'));
      for (let i = 0; i < 4; i++) { const u = -W / 2 + 1.2 + (i / 3) * (W - 2.4); gb.prism(ex + fx * (D - 0.9) + px * u, 1.6, ez + fz * (D - 0.9) + pz * u, 0.75, 1.6 + ch, 0.62, 10, 0, false); gb.box(ex + fx * (D - 0.9) + px * u, 1.6 + ch, ez + fz * (D - 0.9) + pz * u, 1.7, 0.4, 1.7, rot); }
      gb.color(C('#cfc9bb')); gb.box(ex + fx * D / 2, 2 + ch, ez + fz * D / 2, D + 0.6, 1.3, W + 0.8, rot);
      // pediment
      const py = 3.3 + ch, apex = 3.4;
      const P = (u, f, y) => [ex + fx * f + px * u, y, ez + fz * f + pz * u];
      const A0 = P(-W / 2 - 0.4, D + 0.3, py), B0 = P(W / 2 + 0.4, D + 0.3, py), T0 = P(0, D + 0.3, py + apex), A1 = P(-W / 2 - 0.4, 0, py), B1 = P(W / 2 + 0.4, 0, py), T1 = P(0, 0, py + apex);
      gb.color(C('#d6d0c3')); gb.triOut(A0, B0, T0, o.cx, o.cz);
      gb.color(C(SLATE)); gb.quad(...A0, ...T0, ...T1, ...A1, true); gb.quad(...B0, ...B1, ...T1, ...T0, true);
    }
    const t = B('Memorial Hall Tower');
    if (t) {
      const o = obbOf(t), r = Math.max(o.hl, o.hw) * 1.45, rot = Math.atan2(-o.uz, o.ux) + Math.PI / 4;
      // steep truncated slate roof in bands, iron cresting on top
      const bands = ['#33373f', '#6b2a22', '#33373f', '#7f755c', '#33373f', '#6b2a22', '#33373f'];
      const H = 15, topR = r * 0.42;
      bands.forEach((c, i) => { const t0 = i / bands.length, t1 = (i + 1) / bands.length; gb.color(C(c)); gb.prism(t.cx, t.h + H * t0, t.cz, r + (topR - r) * t0, t.h + H * t1, r + (topR - r) * t1, 4, rot, i === bands.length - 1); });
      gb.color(C('#1d1f24'));
      for (let i = 0; i < 4; i++) { const a = rot + Math.PI / 4 + (i / 4) * Math.PI * 2; gb.box(t.cx + Math.cos(a) * topR * 0.7, t.h + H, t.cz + Math.sin(a) * topR * 0.7, topR * 1.42, 1.1, 0.12, -a + Math.PI / 2); }
      for (let i = 0; i < 4; i++) { const a = rot + (i / 4) * Math.PI * 2; gb.prism(t.cx + Math.cos(a) * topR, t.h + H, t.cz + Math.sin(a) * topR, 0.12, t.h + H + 3.2, 0.02, 4, 0, false); }
      gb.color(C(STONE));
      for (let i = 0; i < 4; i++) { const a = rot + (i / 4) * Math.PI * 2; gb.prism(t.cx + Math.cos(a) * r, t.h - 2, t.cz + Math.sin(a) * r, 0.9, t.h + 6, 0.05, 4, rot, false); }
    }
    const l = B('Harvard Lampoon Building');
    if (l) {
      let far = l.ring[0], fd = 0;
      for (const p of l.ring) { const d = Math.hypot(p[0] - l.cx, p[1] - l.cz); if (d > fd) { fd = d; far = p; } }
      const x = far[0] + (l.cx - far[0]) * 0.12, z = far[1] + (l.cz - far[1]) * 0.12;
      gb.color(C('#a25340')); gb.prism(x, 0, z, 2.6, l.h + 2.5, 2.6, 10, 0, true);
      gb.color(C('#3f5f8a')); gb.prism(x, l.h + 2.5, z, 3.0, l.h + 8, 0.05, 10, 0, false);
      gb.color(C(GOLD)); gb.blob(x, l.h + 8.2, z, 0.3, 0.3, 0.3, 0);
    }
  }
  for (const b of world.buildings) {
    if (b.cat !== 'church' || b.area < 260 || b.name === 'Memorial Church' || b.holes.length) continue;
    const o = obbOf(b); if (!o) continue;
    const h = hash01(b.i * 3 + 9), sgn = hash01(b.i) < 0.5 ? 1 : -1, s = Math.min(1, 0.55 + b.area / 2500);
    const x = o.cx + o.ux * sgn * (o.hl - 2.6 * s), z = o.cz + o.uz * sgn * (o.hl - 2.6 * s);
    steeple(gb, x, z, b.h * 0.9, s * 0.8, '#' + b.wallColor.getHexString(), h < 0.6 ? WHITE : h < 0.8 ? '#5f8f80' : SLATE, Math.atan2(-o.uz, o.ux));
  }
  // observatory domes on the Science Center's top terrace
  if (world.scienceCenter && world.scienceCenter.tiers.length) {
    const t = world.scienceCenter.tiers[world.scienceCenter.tiers.length - 1], o = world.scienceCenter.o;
    for (const u of [-0.32, 0.12]) {
      const x = t.cx + o.ux * o.hl * u, z = t.cz + o.uz * o.hl * u;
      gb.color(C('#b9b1a3')); gb.prism(x, t.h, z, 2.6, t.h + 1.4, 2.6, 12, 0, true);
      gb.color(C('#c9ced3')); gb.blob(x, t.h + 1.4, z, 2.5, 2.5, 2.5, 1);
    }
  }
  // the copper-roofed kiosk in the middle of the Square
  {
    const k = B('Cambridge KiOSK');
    if (k) { const r = Math.sqrt(k.area / Math.PI) * 1.15; gb.color(C('#6c8a78')); gb.prism(k.cx, k.h, k.cz, r + 0.6, k.h + 0.5, r + 0.3, 14, 0, true); gb.blob(k.cx, k.h + 0.5, k.cz, r, r * 0.55, r, 1); gb.color(C(GOLD)); gb.blob(k.cx, k.h + 0.5 + r * 0.55, k.cz, 0.25, 0.3, 0.25, 0); }
  }
  { // the round visitor booth beside it
    const v = B("Cambridge Visitor's Information Center");
    if (v) { const r = Math.sqrt(v.area / Math.PI) * 1.2; gb.color(C('#3d4a44')); gb.prism(v.cx, v.h, v.cz, r + 0.4, v.h + 0.35, r + 0.2, 12, 0, true); gb.blob(v.cx, v.h + 0.35, v.cz, r, r * 0.5, r, 0); }
  }
  group.add(meshOf(gb));

  // ---------- John Harvard
  {
    const poi = world.pois.find((p) => /John Harvard/.test(p.n || '')) || { x: -16.3, z: -7.1 };
    const uh = B('University Hall');
    let dx = -1, dz = 0;
    if (uh) { dx = poi.x - uh.cx; dz = poi.z - uh.cz; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; }
    const s = new GeoBuilder();
    s.color(C('#b9b3a6')); s.box(0, 0, 0, 2.7, 0.3, 3.1); s.color(C('#c7c1b4')); s.box(0, 0.3, 0, 2.0, 1.45, 2.4); s.color(C('#b9b3a6')); s.box(0, 1.75, 0, 2.2, 0.16, 2.6);
    const bronze = C('#7a6648'), dark = C('#5e4f3a');
    s.color(dark); s.box(0, 1.91, -0.35, 1.05, 0.85, 1.0); s.box(0, 2.76, -0.8, 1.05, 0.95, 0.14);
    s.color(bronze);
    s.box(0, 2.76, -0.32, 0.66, 0.82, 0.38); s.blob(0, 3.8, -0.28, 0.2, 0.23, 0.2, 1);
    s.box(-0.19, 2.72, 0.12, 0.25, 0.22, 0.72); s.box(0.19, 2.72, 0.12, 0.25, 0.22, 0.72);
    s.box(-0.19, 2.0, 0.42, 0.21, 0.74, 0.21); s.box(0.19, 2.0, 0.42, 0.21, 0.74, 0.21);
    s.box(-0.19, 1.91, 0.52, 0.21, 0.12, 0.38);
    s.box(-0.42, 2.9, -0.12, 0.15, 0.2, 0.62); s.box(0.42, 2.9, -0.12, 0.15, 0.2, 0.62);
    s.color(C('#6a5a44')); s.box(0.12, 2.96, 0.2, 0.42, 0.06, 0.32);
    const m = meshOf(s);
    m.position.set(poi.x, 0, poi.z); m.rotation.y = Math.atan2(dx, dz);
    group.add(m);
    // the famous shoe: polished by a century of hands
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.13, 0.4), new THREE.MeshStandardMaterial({ color: '#e7b84f', emissive: '#7a5a12', metalness: 0.6, roughness: 0.25 }));
    shoe.position.set(0.19, 1.975, 0.53);
    m.add(shoe);
    const r = 1.35;
    collider.addRing([[poi.x - r, poi.z - r], [poi.x + r, poi.z - r], [poi.x + r, poi.z + r], [poi.x - r, poi.z + r]], 3.5);
    interactables.push({ x: poi.x + dx * 1.9, z: poi.z + dz * 1.9, r: 3.2, label: 'Rub the shoe for luck', kind: 'shoe', shoe });
    world.johnHarvard = { x: poi.x, z: poi.z, dx, dz };
  }

  // ---------- Widener's steps and colonnade (walkable)
  {
    const b = B('Widener Library');
    if (b) {
      const o = obbOf(b);
      // candidate faces: the four OBB sides; the entrance looks north
      const faces = [[o.ux, o.uz, o.hl, o.hw], [-o.ux, -o.uz, o.hl, o.hw], [-o.uz, o.ux, o.hw, o.hl], [o.uz, -o.ux, o.hw, o.hl]];
      const f = faces.sort((p, q) => p[1] - q[1])[0];
      const [dx, dz, ext, halfAcross] = f;
      const px = o.cx + dx * ext, pz = o.cz + dz * ext;
      const W = Math.min(46, halfAcross * 2 * 0.62), N = 10, rise = 0.42, run = 0.82, landing = 3.4, top = N * rise;
      const s = new GeoBuilder();
      s.color(C(STONE));
      for (let i = 0; i < N; i++) { const depth = landing + (N - 1 - i) * run; s.box(0, 0, depth / 2 - 0.3, W, (i + 1) * rise, depth + 0.6); }
      s.color(C('#b0705a')); s.box(-W / 2 - 1.2, 0, landing / 2, 2.4, top + 1.1, landing + 2); s.box(W / 2 + 1.2, 0, landing / 2, 2.4, top + 1.1, landing + 2);
      s.color(C('#ddd7ca'));
      const cols = 12;
      for (let i = 0; i < cols; i++) {
        const x = -W / 2 + 1.6 + (i / (cols - 1)) * (W - 3.2);
        s.prism(x, top, landing - 1.0, 0.62, top + 9.4, 0.54, 8, 0, false);
        s.box(x, top + 9.4, landing - 1.0, 1.5, 0.45, 1.5);
        s.box(x, top, landing - 1.0, 1.5, 0.3, 1.5);
      }
      s.box(0, top + 9.85, landing / 2 - 0.2, W + 1, 1.9, landing + 0.2);
      s.color(C('#c9c2b4')); s.box(0, top + 11.75, landing / 2 - 0.2, W + 1.6, 0.5, landing + 0.8);
      const m = meshOf(s);
      m.position.set(px, 0, pz); m.rotation.y = Math.atan2(dx, dz);
      group.add(m);
      const depthAll = landing + (N - 1) * run + 0.3;
      const corner = (lx, lz) => [px + lx * dz + lz * dx, pz - lx * dx + lz * dz];
      const ring = [corner(-W / 2, -0.6), corner(W / 2, -0.6), corner(W / 2, depthAll), corner(-W / 2, depthAll)];
      collider.addSolid({
        ring, holes: null, bounds: ringBounds(ring), minH: 0,
        top: (x, z) => { const lz = (x - px) * dx + (z - pz) * dz; return lz <= landing ? top : Math.max(rise, top - Math.ceil((lz - landing) / run) * rise); },
      });
      collider.addSeg(...corner(-W / 2, 0), ...corner(-W / 2, landing + 1), top + 1.1, 0);
      collider.addSeg(...corner(W / 2, 0), ...corner(W / 2, landing + 1), top + 1.1, 0);
    }
  }

  // ---------- Harvard Stadium: a concrete horseshoe around the field
  for (const st of world.stadiums) {
    const ring = st.ring;
    const c = ringCentroid(ring);
    let field = null;
    for (const a of world.areas) {
      if (a.k !== 'pitch') continue;
      const ac = ringCentroid(a.ring);
      if (pointInRing(ac[0], ac[1], ring) && (!field || Math.hypot(ac[0] - c[0], ac[1] - c[1]) < field.d)) field = { a, d: Math.hypot(ac[0] - c[0], ac[1] - c[1]) };
    }
    const fo = field ? orientedBox(field.a.ring) : orientedBox(ring);
    if (!fo) continue;
    const fhl = field ? fo.hl + 5 : fo.hl * 0.55, fhw = field ? fo.hw + 5 : fo.hw * 0.45;
    const toField = (p) => {
      const a = (p[0] - fo.cx) * fo.ux + (p[1] - fo.cz) * fo.uz, b = -(p[0] - fo.cx) * fo.uz + (p[1] - fo.cz) * fo.ux;
      const ca = Math.max(-fhl, Math.min(fhl, a)), cb = Math.max(-fhw, Math.min(fhw, b));
      return { x: fo.cx + ca * fo.ux - cb * fo.uz, z: fo.cz + ca * fo.uz + cb * fo.ux, d: Math.hypot(a - ca, b - cb) };
    };
    const H = 17.5;
    const s = new GeoBuilder();
    const pts = ring.map((p) => { const q = toField(p); return { ox: p[0], oz: p[1], ix: q.x, iz: q.z, h: H * Math.max(0, Math.min(1, (q.d - 4) / 26)) }; });
    const seat = C('#c9c2b4'), wall = C('#bdb5a6'), dark = C('#8f887b');
    for (let i = 0, n = pts.length; i < n; i++) {
      const a = pts[i], b = pts[(i + 1) % n];
      if (a.h < 0.3 && b.h < 0.3) continue;
      const rows = 6;
      for (let r = 0; r < rows; r++) {
        const t0 = r / rows, t1 = (r + 1) / rows;
        s.color(r % 2 ? seat : dark.clone().lerp(seat, 0.55));
        const L = (p, t) => [p.ix + (p.ox - p.ix) * t, 1.0 + (Math.max(1, p.h) - 1.0) * t, p.iz + (p.oz - p.iz) * t];
        const A0 = L(a, t0), B0 = L(b, t0), B1 = L(b, t1), A1 = L(a, t1);
        s.quad(A0[0], A0[1], A0[2], B0[0], B0[1], B0[2], B1[0], B1[1], B1[2], A1[0], A1[1], A1[2], true);
      }
      // outer wall with a colonnade band on top
      const dx = b.ox - a.ox, dz = b.oz - a.oz, l = Math.hypot(dx, dz) || 1;
      let nx = dz / l, nz = -dx / l;
      if ((a.ox - c[0]) * nx + (a.oz - c[1]) * nz < 0) { nx = -nx; nz = -nz; }
      s.color(wall);
      s.quad(a.ox, 0, a.oz, b.ox, 0, b.oz, b.ox, Math.max(1, b.h), b.oz, a.ox, Math.max(1, a.h), a.oz);
      if (a.h > H * 0.8 && b.h > H * 0.8) {
        s.color(C('#d8d2c5'));
        const k = Math.max(1, Math.round(l / 4));
        for (let j = 0; j <= k; j++) s.box(a.ox + (dx * j) / k - nx * 0.6, H, a.oz + (dz * j) / k - nz * 0.6, 0.7, 3.6, 0.7, Math.atan2(-dz, dx));
        s.box((a.ox + b.ox) / 2 - nx * 0.6, H + 3.6, (a.oz + b.oz) / 2 - nz * 0.6, l + 0.8, 0.7, 1.6, Math.atan2(-dz, dx));
      }
      // inner retaining wall at the edge of the field
      s.color(dark);
      s.quad(a.ix, 0, a.iz, b.ix, 0, b.iz, b.ix, 1.0, b.iz, a.ix, 1.0, a.iz);
      if (a.h > 2.5 && b.h > 2.5) { collider.addSeg(a.ox, a.oz, b.ox, b.oz, Math.min(a.h, b.h), 0); collider.addSeg(a.ix, a.iz, b.ix, b.iz, 1.6, 0); }
    }
    group.add(meshOf(s, true, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })));
    if (field) {
      // yard lines every five yards and crimson end zones
      const f = new GeoBuilder();
      const o = orientedBox(field.a.ring), yard = 0.9144;
      const P = (a, b) => [o.cx + a * o.ux - b * o.uz, o.cz + a * o.uz + b * o.ux];
      const half = Math.min(o.hl - 1, 60 * yard), hw = Math.min(o.hw - 1, 26.67 * yard);
      f.color(C('#e9e7e0'));
      for (let y = -50; y <= 50; y += 5) { const a = y * yard; if (Math.abs(a) > half) continue; ribbonMesh(f, [P(a, -hw), P(a, hw)], y % 50 === 0 ? 0.14 : 0.07, 0.085, 0); }
      ribbonMesh(f, [P(-half, -hw), P(half, -hw), P(half, hw), P(-half, hw), P(-half, -hw)], 0.1, 0.085, 0);
      f.color(C('#a51c30'));
      for (const sgn of [-1, 1]) { const a0 = sgn * 50 * yard, a1 = sgn * half; if (Math.abs(a1) - Math.abs(a0) < 2) continue; const q = [P(a0, -hw), P(a1, -hw), P(a1, hw), P(a0, hw)]; f.quad(q[0][0], 0.075, q[0][1], q[1][0], 0.075, q[1][1], q[2][0], 0.075, q[2][1], q[3][0], 0.075, q[3][1], true); }
      // the block H at midfield
      const hq = (a0, b0, a1, b1) => { const q = [P(a0, b0), P(a1, b0), P(a1, b1), P(a0, b1)]; f.quad(q[0][0], 0.08, q[0][1], q[1][0], 0.08, q[1][1], q[2][0], 0.08, q[2][1], q[3][0], 0.08, q[3][1], true); };
      f.color(C('#a51c30')); hq(-4.2, -5, -2.0, 5); hq(2.0, -5, 4.2, 5); hq(-2.0, -1.1, 2.0, 1.1);
      const fm = meshOf(f, false, new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -12 }));
      group.add(fm);
      world.fiftyYard = { x: o.cx, z: o.cz };
    }
  }

  // ---------- rooftop elevators
  const marker = new GeoBuilder();
  const roofs = ['William James Hall', 'Harvard Science Center', 'Smith Campus Center', 'Mather House Tower', 'Science and Engineering Complex', 'One Western Avenue', 'Leverett F Tower'];
  const pathPts = [];
  for (const p of world.paths) if (p.k !== 'crossing') for (const q of p.p) pathPts.push(q);
  for (const name of roofs) {
    const b = B(name); if (!b) continue;
    const reach = Math.sqrt(b.area) + 45;
    let door = null, bd = Infinity;
    for (const q of pathPts) {
      const dc = Math.hypot(q[0] - b.cx, q[1] - b.cz);
      if (dc > reach || collider.solidAt(q[0], q[1])) continue;
      // distance to the footprint edge
      let de = Infinity;
      for (let i = 0, n = b.ring.length; i < n; i++) {
        const a = b.ring[i], c2 = b.ring[(i + 1) % n], ex = c2[0] - a[0], ez = c2[1] - a[1];
        let t = ((q[0] - a[0]) * ex + (q[1] - a[1]) * ez) / (ex * ex + ez * ez || 1); t = t < 0 ? 0 : t > 1 ? 1 : t;
        de = Math.min(de, Math.hypot(q[0] - a[0] - ex * t, q[1] - a[1] - ez * t));
      }
      if (de < bd) { bd = de; door = q; }
    }
    if (!door) continue;
    let rx = b.cx, rz = b.cz;
    if (!pointInPoly(rx, rz, b.ring, b.holes)) [rx, rz] = spotOn(b, door[0] - b.cx, door[1] - b.cz);
    const hi = collider.solidAt(rx, rz);
    const top = hi ? hi.top(rx, rz) : b.top(rx, rz);
    for (const [x, y, z] of [[door[0], 0, door[1]], [rx, top, rz]]) {
      marker.color(C('#e7b84f'));
      marker.prism(x, y + 0.14, z, 1.25, y + 0.2, 1.25, 16, 0, true);
      marker.color(C('#2a2c30')); marker.prism(x + 1.1, y, z, 0.05, y + 2.3, 0.05, 5, 0, false);
      marker.color(C('#e7b84f')); marker.box(x + 1.1, y + 1.7, z, 0.5, 0.5, 0.08, 0);
    }
    const short = name.replace('Harvard ', '').replace('Science and Engineering Complex', 'the SEC');
    interactables.push({ x: door[0], z: door[1], y: 0, r: 2.6, label: `Ride the elevator to the roof of ${short}`, kind: 'elevator', to: [rx, top, rz], roof: name });
    interactables.push({ x: rx, z: rz, y: top, r: 2.6, label: 'Ride the elevator down', kind: 'elevator', to: [door[0], 0, door[1]] });
  }
  if (marker.count) group.add(meshOf(marker, false, new THREE.MeshBasicMaterial({ vertexColors: true })));

  return { group, interactables };
}

// Floating markers over places that have not been discovered yet.
export function createBeacons(world, collider, scene) {
  const geo = new THREE.OctahedronGeometry(1.1, 0);
  geo.scale(1, 1.6, 1);
  const mat = new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.92, fog: true });
  const mesh = new THREE.InstancedMesh(geo, mat, world.landmarks.length);
  mesh.frustumCulled = false;
  const base = world.landmarks.map((l) => {
    const s = collider.solidAt(l.x, l.z);
    return Math.min(60, (s ? s.top(l.x, l.z) : 0)) + 9;
  });
  const d = new THREE.Object3D();
  const hidden = new Set();
  const api = {
    mesh,
    hide(id) { hidden.add(id); },
    reset() { hidden.clear(); },
    update(t) {
      world.landmarks.forEach((l, i) => {
        if (hidden.has(l.id)) d.scale.setScalar(0.0001);
        else d.scale.setScalar(1 + Math.sin(t * 2 + i) * 0.08);
        d.position.set(l.x, base[i] + Math.sin(t * 1.4 + i * 1.7) * 0.8, l.z);
        d.rotation.y = t * 0.9 + i;
        d.updateMatrix();
        mesh.setMatrixAt(i, d.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
  scene.add(mesh);
  return api;
}
