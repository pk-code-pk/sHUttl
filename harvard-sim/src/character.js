import * as THREE from 'three';
import { GeoBuilder } from './world/meshutil.js';

export const LOOK_OPTIONS = {
  skin: ['#f3d2b3', '#e3b48c', '#c98f63', '#a06a42', '#7a4a2b', '#52301c'],
  hair: ['#1d1512', '#3b2a1e', '#6b4a2c', '#a8763a', '#d9b56a', '#8e2f22', '#c9c9cc', '#2b5fa8', '#d85a9a'],
  hairStyle: ['short', 'long', 'bun', 'buzz'],
  top: ['#a51c30', '#1f2a44', '#f1ece0', '#2f6b4f', '#d9a441', '#3d3d42', '#6a4c93', '#3a78b5', '#e07a3f', '#f2a7b8'],
  bottom: ['#2c3e5c', '#22252b', '#b9a27a', '#5f6b4a', '#7a7f88', '#6b3f2a'],
  hat: ['none', 'beanie', 'cap'],
  bag: ['backpack', 'none'],
};

export const DEFAULT_LOOK = { skin: '#e3b48c', hair: '#3b2a1e', hairStyle: 'short', top: '#a51c30', bottom: '#2c3e5c', hat: 'none', bag: 'backpack' };

export function randomLook(rand) {
  const pick = (a) => a[Math.floor(rand() * a.length) % a.length];
  const O = LOOK_OPTIONS;
  return {
    skin: pick(O.skin), hair: pick(O.hair.slice(0, 6)), hairStyle: pick(O.hairStyle), top: pick(O.top), bottom: pick(O.bottom),
    hat: rand() < 0.25 ? pick(['beanie', 'cap']) : 'none', bag: rand() < 0.7 ? 'backpack' : 'none',
  };
}

const C = (h) => new THREE.Color(h);
const material = new THREE.MeshLambertMaterial({ vertexColors: true });

function bodyGeo(look) {
  const gb = new GeoBuilder();
  const skin = C(look.skin), hair = C(look.hair), top = C(look.top), bottom = C(look.bottom);
  gb.color(bottom); gb.blob(0, 0.9, 0, 0.2, 0.15, 0.145, 1);
  gb.color(top); gb.blob(0, 1.17, 0, 0.235, 0.3, 0.15, 1); gb.blob(0, 1.33, 0, 0.27, 0.13, 0.14, 1); // chest and shoulders
  gb.color(top.clone().multiplyScalar(0.82)); gb.blob(0, 1.42, -0.03, 0.15, 0.07, 0.13, 0); // hood / collar
  gb.color(skin); gb.prism(0, 1.38, 0, 0.065, 1.5, 0.06, 6, 0, false);
  gb.blob(0, 1.64, 0, 0.175, 0.205, 0.185, 1);
  gb.rgb(0.05, 0.05, 0.06); gb.box(-0.065, 1.645, 0.168, 0.032, 0.042, 0.02); gb.box(0.065, 1.645, 0.168, 0.032, 0.042, 0.02);
  if (look.hat === 'beanie') { gb.color(C(look.top).offsetHSL(0.5, -0.1, 0.05)); gb.blob(0, 1.73, -0.01, 0.2, 0.17, 0.205, 1); }
  else {
    gb.color(hair);
    if (look.hairStyle === 'buzz') gb.blob(0, 1.7, -0.02, 0.185, 0.16, 0.195, 1);
    else gb.blob(0, 1.72, -0.035, 0.195, 0.17, 0.205, 1);
    if (look.hairStyle === 'long') gb.blob(0, 1.5, -0.13, 0.17, 0.26, 0.09, 1);
    if (look.hairStyle === 'bun') gb.blob(0, 1.86, -0.1, 0.09, 0.09, 0.09, 0);
    if (look.hat === 'cap') { gb.color(C(look.top)); gb.blob(0, 1.76, -0.01, 0.195, 0.12, 0.2, 1); gb.box(0, 1.74, 0.2, 0.2, 0.025, 0.16); }
  }
  if (look.mask) {
    gb.rgb(0.03, 0.03, 0.04); gb.box(0, 1.6, 0.14, 0.33, 0.085, 0.08);
    gb.rgb(0.95, 0.95, 0.9); gb.box(-0.07, 1.625, 0.215, 0.05, 0.035, 0.012); gb.box(0.07, 1.625, 0.215, 0.05, 0.035, 0.012);
  }
  if (look.hat === 'mortar') {
    gb.rgb(0.035, 0.035, 0.045); gb.blob(0, 1.76, -0.01, 0.2, 0.13, 0.2, 1); gb.box(0, 1.86, 0, 0.5, 0.035, 0.5, Math.PI / 4);
    gb.color(C('#dcb766')); gb.box(0, 1.895, 0, 0.05, 0.03, 0.05); gb.box(0.2, 1.7, 0.2, 0.03, 0.2, 0.03);
  }
  if (look.stole) {
    gb.color(C(look.stole)); gb.box(-0.12, 0.92, 0.137, 0.075, 0.5, 0.02); gb.box(0.12, 0.92, 0.137, 0.075, 0.5, 0.02);
  }
  if (look.letter === 'Y') {
    const z = 0.139, w = 0.028;
    const stroke = (x0, y0, x1, y1) => {
      const dx = x1 - x0, dy = y1 - y0, l = Math.hypot(dx, dy), nx = (-dy / l) * w, ny = (dx / l) * w;
      gb.quad(x0 - nx, y0 - ny, z, x1 - nx, y1 - ny, z, x1 + nx, y1 + ny, z, x0 + nx, y0 + ny, z);
      gb.quad(x0 + nx, y0 + ny, z, x1 + nx, y1 + ny, z, x1 - nx, y1 - ny, z, x0 - nx, y0 - ny, z);
    };
    gb.color(C(look.letterColor || '#f5f5f0')); stroke(0, 1.0, 0, 1.17); stroke(0, 1.16, -0.1, 1.33); stroke(0, 1.16, 0.1, 1.33);
  }
  if (look.bag === 'backpack') { gb.color(C('#3a3d44')); gb.box(0, 0.98, -0.21, 0.32, 0.4, 0.15); gb.color(C('#55585f')); gb.box(0, 1.02, -0.3, 0.2, 0.16, 0.05); }
  return gb.geometry();
}
function armGeo(look) {
  const gb = new GeoBuilder();
  gb.color(C(look.top)); gb.blob(0, -0.02, 0, 0.075, 0.075, 0.075, 0); gb.prism(0, -0.3, 0, 0.055, 0, 0.068, 6, 0, false); gb.prism(0, -0.5, 0.02, 0.046, -0.28, 0.055, 6, 0, false);
  gb.color(C(look.skin)); gb.blob(0, -0.56, 0.025, 0.05, 0.065, 0.055, 0);
  return gb.geometry();
}
function thighGeo(look) {
  const gb = new GeoBuilder();
  gb.color(C(look.bottom)); gb.prism(0, -0.42, 0, 0.078, 0, 0.098, 7, 0, false); gb.blob(0, -0.42, 0, 0.078, 0.07, 0.078, 0);
  return gb.geometry();
}
function shinGeo(look) {
  const gb = new GeoBuilder();
  gb.color(C(look.bottom)); gb.prism(0, -0.36, 0, 0.058, 0, 0.076, 7, 0, false);
  gb.rgb(0.9, 0.9, 0.88); gb.blob(0, -0.38, 0.045, 0.075, 0.055, 0.135, 0); gb.rgb(0.75, 0.75, 0.73); gb.box(0, -0.43, 0.045, 0.13, 0.025, 0.25);
  return gb.geometry();
}

// A low-poly person: five meshes (body, two arms, two legs) so the limbs can swing.
export function makeCharacter(look = DEFAULT_LOOK, shadows = true) {
  const group = new THREE.Group();
  const rig = new THREE.Group();
  group.add(rig);
  const parts = {};
  const mk = (geo, x, y) => { const m = new THREE.Mesh(geo, material); m.position.set(x, y, 0); m.castShadow = shadows; rig.add(m); return m; };
  const build = (l) => {
    for (const m of Object.values(parts)) { rig.remove(m); m.geometry.dispose(); }
    parts.body = mk(bodyGeo(l), 0, 0);
    const arm = armGeo(l), thigh = thighGeo(l), shin = shinGeo(l);
    parts.armL = mk(arm, -0.29, 1.36); parts.armR = mk(arm.clone(), 0.29, 1.36);
    parts.legL = mk(thigh, -0.1, 0.85); parts.legR = mk(thigh.clone(), 0.1, 0.85);
    for (const side of ['L', 'R']) {   // shins hang from the knees
      const m = new THREE.Mesh(side === 'L' ? shin : shin.clone(), material); m.position.set(0, -0.42, 0); m.castShadow = shadows;
      parts['leg' + side].add(m); parts['shin' + side] = m;
    }
  };
  build(look);
  const ch = { group, rig, parts, phase: Math.random() * 6, setLook: build };

  // state: {speed, air, glide, bike, sit, hero, pose, attack: {t, kind}}
  ch.animate = (dt, s) => {
    ch.locomote(dt, s);
    const { armL, armR, legL, legR } = parts;
    if (s.pose === 'spray') { armR.rotation.x = -1.45 + Math.sin(ch.phase * 5) * 0.18; armR.rotation.z = 0.1; }
    else if (s.pose === 'windup') { armR.rotation.x = -2.9; armR.rotation.z = 0.25; armL.rotation.x = -0.9; rig.rotation.x = -0.12; }
    else if (s.pose === 'guard') { armR.rotation.x = -1.5; armL.rotation.x = -1.5; armL.rotation.z = 0.35; armR.rotation.z = -0.35; }
    else if (s.pose === 'climb') { const k = Math.sin(ch.phase * 2.2); ch.phase += dt * 4; armL.rotation.x = -2.6 + k * 0.5; armR.rotation.x = -2.6 - k * 0.5; legL.rotation.x = -0.5 - k * 0.5; legR.rotation.x = -0.5 + k * 0.5; rig.rotation.x = -0.12; }
    else if (s.pose === 'reel') { armR.rotation.x = 0.9; armL.rotation.x = 0.9; rig.rotation.x = -0.35; }
    if (s.air && s.glide && s.hero) { armL.rotation.x = armR.rotation.x = 0.15; armL.rotation.z = -1.35; armR.rotation.z = 1.35; rig.rotation.x = 0.75; legL.rotation.x = legR.rotation.x = 0.2; }
    // knees: bend when the thigh is behind the body, when airborne, seated or riding
    for (const side of ['L', 'R']) {
      const th = parts['leg' + side].rotation.x, shin = parts['shin' + side];
      let want = s.bike ? 1.5 + th * 0.4 : s.sit ? 1.45 : s.pose === 'climb' ? 0.9 : s.air ? 0.7 : Math.max(0, th) * 1.25 + (s.speed > 0.25 ? 0.18 : 0.02);
      shin.rotation.x += (want - shin.rotation.x) * Math.min(1, dt * 16);
    }
    if (s.attack) {
      const k = Math.sin(Math.min(1, s.attack.t) * Math.PI);
      if (s.attack.kind === 'kick') { legR.rotation.x = -1.55 * k; rig.rotation.x = -0.25 * k; armL.rotation.x = -0.8 * k; }
      else if (s.attack.kind === 'left') { armL.rotation.x = -1.75 * k; armL.rotation.z = 0.15 * k; rig.rotation.x = 0.2 * k; armR.rotation.x = -0.9; }
      else { armR.rotation.x = -1.75 * k; armR.rotation.z = -0.15 * k; rig.rotation.x = 0.2 * k; armL.rotation.x = -0.9; }
    }
  };
  ch.locomote = (dt, s) => {
    const { body, armL, armR, legL, legR } = parts;
    const speed = s.speed || 0;
    if (s.bike) {
      ch.phase += dt * (2 + speed * 0.9);
      rig.position.y = 0.34; rig.rotation.x = 0.22;
      legL.rotation.x = -1.0 + Math.sin(ch.phase) * 0.45; legR.rotation.x = -1.0 - Math.sin(ch.phase) * 0.45;
      armL.rotation.x = armR.rotation.x = -1.05; armL.rotation.z = armR.rotation.z = 0;
      body.position.y = 0;
      return;
    }
    rig.rotation.x = 0;
    if (s.sit) {
      rig.position.y = -0.3; legL.rotation.x = legR.rotation.x = -1.45; armL.rotation.x = armR.rotation.x = -0.5; armL.rotation.z = armR.rotation.z = 0; body.position.y = 0;
      return;
    }
    if (s.air) {
      rig.position.y = 0; body.position.y = 0;
      const k = Math.min(1, dt * 12);
      legL.rotation.x += (0.45 - legL.rotation.x) * k; legR.rotation.x += (-0.3 - legR.rotation.x) * k;
      if (s.glide) { armR.rotation.x += (-3.0 - armR.rotation.x) * k; armL.rotation.x += (-0.3 - armL.rotation.x) * k; armL.rotation.z = -0.2; armR.rotation.z = 0; }
      else { armL.rotation.x += (-2.4 - armL.rotation.x) * k; armR.rotation.x += (-2.4 - armR.rotation.x) * k; armL.rotation.z = -0.35; armR.rotation.z = 0.35; }
      return;
    }
    armL.rotation.z = armR.rotation.z = 0;
    if (speed > 0.25) {
      const run = speed > 6;
      ch.phase += dt * (run ? 12.5 : 2.6 + speed * 1.55);
      const amp = run ? 0.95 : Math.min(0.62, 0.25 + speed * 0.09);
      const sw = Math.sin(ch.phase);
      legL.rotation.x = sw * amp; legR.rotation.x = -sw * amp;
      armL.rotation.x = -sw * amp * 0.85; armR.rotation.x = sw * amp * 0.85;
      rig.position.y = Math.abs(Math.cos(ch.phase)) * (run ? 0.07 : 0.035);
      rig.rotation.x = run ? 0.16 : 0.04;
      body.position.y = 0;
    } else {
      const k = Math.min(1, dt * 10);
      for (const m of [legL, legR, armL, armR]) m.rotation.x += (0 - m.rotation.x) * k;
      rig.position.y += (0 - rig.position.y) * k;
      ch.phase += dt * 1.6;
      body.position.y = Math.sin(ch.phase) * 0.008;
      armL.rotation.z = -0.04; armR.rotation.z = 0.04;
    }
  };
  return ch;
}

export function makeBike(color = '#a51c30') {
  const gb = new GeoBuilder();
  const wheel = (z) => {
    const n = 12, r0 = 0.33, r1 = 0.27;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      for (const x of [-0.025, 0.025]) {
        gb.tri(x, 0.34 + Math.sin(a0) * r0, z + Math.cos(a0) * r0, x, 0.34 + Math.sin(a1) * r0, z + Math.cos(a1) * r0, x, 0.34 + Math.sin(a1) * r1, z + Math.cos(a1) * r1);
        gb.tri(x, 0.34 + Math.sin(a0) * r0, z + Math.cos(a0) * r0, x, 0.34 + Math.sin(a1) * r1, z + Math.cos(a1) * r1, x, 0.34 + Math.sin(a0) * r1, z + Math.cos(a0) * r1);
      }
    }
  };
  gb.rgb(0.03, 0.03, 0.035); wheel(0.52); wheel(-0.52);
  gb.color(C(color));
  const bar = (y0, z0, y1, z1, t = 0.045) => {
    const len = Math.hypot(y1 - y0, z1 - z0), ang = Math.atan2(y1 - y0, z1 - z0);
    const g = new THREE.BoxGeometry(t, t, len).rotateX(-ang).translate(0, (y0 + y1) / 2, (z0 + z1) / 2).toNonIndexed();
    const p = g.attributes.position.array;
    for (let i = 0; i < p.length; i += 9) gb.tri(p[i], p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5], p[i + 6], p[i + 7], p[i + 8]);
  };
  bar(0.34, -0.52, 0.78, -0.18); bar(0.78, -0.18, 0.36, 0.02); bar(0.36, 0.02, 0.34, -0.52); bar(0.78, -0.18, 0.82, 0.36); bar(0.36, 0.02, 0.82, 0.36);
  bar(0.34, 0.52, 0.95, 0.34); 
  gb.rgb(0.08, 0.08, 0.09); gb.box(0, 0.8, -0.2, 0.14, 0.05, 0.26); gb.box(0, 0.94, 0.33, 0.5, 0.035, 0.035);
  const mesh = new THREE.Mesh(gb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  return mesh;
}

export function makeUmbrella(color = '#a51c30') {
  const gb = new GeoBuilder();
  gb.rgb(0.12, 0.1, 0.09); gb.prism(0, 0, 0, 0.018, 1.25, 0.018, 5, 0, false);
  const n = 8, c0 = C(color), c1 = C('#f1ece0');
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    gb.color(i % 2 ? c0 : c1);
    gb.tri(0, 1.3, 0, Math.cos(a0) * 1.05, 0.95, Math.sin(a0) * 1.05, Math.cos(a1) * 1.05, 0.95, Math.sin(a1) * 1.05, true);
  }
  const mesh = new THREE.Mesh(gb.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));
  mesh.castShadow = true;
  return mesh;
}

// The Night Proctor's academic gown: a small cloth grid that hangs, streams behind when running
// and spreads into a wing when gliding. Black outside, crimson lining.
export function makeCape() {
  const ROWS = 7, COLS = 5;
  const pos = new Float32Array(ROWS * COLS * 3), idx = [];
  for (let r = 0; r < ROWS - 1; r++) for (let c = 0; c < COLS - 1; c++) {
    const a = r * COLS + c, b = a + 1, d = a + COLS, e = d + 1;
    idx.push(a, d, b, b, d, e);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  const group = new THREE.Group();
  const outer = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#23232f', side: THREE.FrontSide }));
  const lining = new THREE.Mesh(geo, new THREE.MeshLambertMaterial({ color: '#a51c30', side: THREE.BackSide }));
  outer.castShadow = true; outer.frustumCulled = lining.frustumCulled = false;
  group.add(outer, lining);
  let spread = 0, flow = 0, time = Math.random() * 10;
  const update = (dt, s) => {
    time += dt;
    const speed = s.speed || 0;
    spread += ((s.glide ? 1 : 0) - spread) * Math.min(1, dt * 7);
    const wantFlow = s.air ? 1.15 : Math.min(1.1, speed * 0.1);
    flow += (wantFlow - flow) * Math.min(1, dt * 5);
    for (let r = 0; r < ROWS; r++) {
      const t = r / (ROWS - 1);
      for (let c = 0; c < COLS; c++) {
        const u = (c / (COLS - 1)) * 2 - 1, o = (r * COLS + c) * 3;
        const wave = Math.sin(time * 9 - t * 5 + u * 1.3) * 0.05 * t * (0.35 + Math.min(1.6, speed * 0.09));
        // hanging / streaming
        const w0 = 0.25 + 0.2 * t, L = 1.3, th = flow * (0.55 + 0.45 * t);
        const hx = u * w0, hy = 1.43 - L * t * Math.cos(th) + wave * 0.5, hz = -0.15 - L * t * Math.sin(th) - 0.04 * t + wave;
        // wing
        const w1 = 0.3 + 1.45 * Math.sin(Math.min(1, t * 1.25) * Math.PI / 2);
        const gx = u * w1, gy = 1.4 - 0.12 * t - Math.abs(u) * 0.16 * t + wave * 0.6, gz = -0.12 - 1.35 * t;
        pos[o] = hx + (gx - hx) * spread; pos[o + 1] = hy + (gy - hy) * spread; pos[o + 2] = hz + (gz - hz) * spread;
      }
    }
    geo.attributes.position.needsUpdate = true;
    geo.computeVertexNormals();
  };
  update(0, {});
  return { group, update };
}

export function heroLook(base) {
  return { skin: base.skin, hair: base.hair, hairStyle: base.hairStyle === 'bun' ? 'short' : base.hairStyle, top: '#2a2a38', bottom: '#1c1c26', hat: 'mortar', bag: 'none', mask: true, stole: '#a51c30' };
}

export function yalieLook(rand, captain) {
  const O = LOOK_OPTIONS, pick = (a) => a[Math.floor(rand() * a.length) % a.length];
  return { skin: pick(O.skin), hair: pick(O.hair.slice(0, 6)), hairStyle: pick(['short', 'long', 'buzz']), top: captain ? '#f1ece0' : '#0f2d5c', bottom: captain ? '#0f2d5c' : '#b9a27a', hat: captain ? 'cap' : 'none', bag: 'none', mask: true, letter: 'Y', letterColor: captain ? '#0f2d5c' : '#f5f5f0' };
}
