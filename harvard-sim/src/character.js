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
  gb.color(bottom); gb.box(0, 0.78, 0, 0.4, 0.14, 0.25);
  gb.color(top); gb.box(0, 0.9, 0, 0.45, 0.54, 0.27);
  gb.color(top.clone().multiplyScalar(0.82)); gb.box(0, 1.36, -0.02, 0.3, 0.1, 0.24); // hood / collar
  gb.color(skin); gb.box(0, 1.4, 0, 0.12, 0.1, 0.12);
  gb.blob(0, 1.64, 0, 0.19, 0.21, 0.19, 1);
  gb.rgb(0.05, 0.05, 0.06); gb.box(-0.07, 1.64, 0.172, 0.035, 0.045, 0.02); gb.box(0.07, 1.64, 0.172, 0.035, 0.045, 0.02);
  if (look.hat === 'beanie') { gb.color(C(look.top).offsetHSL(0.5, -0.1, 0.05)); gb.blob(0, 1.73, -0.01, 0.205, 0.17, 0.205, 1); }
  else {
    gb.color(hair);
    if (look.hairStyle === 'buzz') gb.blob(0, 1.7, -0.02, 0.195, 0.16, 0.2, 1);
    else gb.blob(0, 1.72, -0.035, 0.205, 0.17, 0.21, 1);
    if (look.hairStyle === 'long') gb.box(0, 1.34, -0.14, 0.34, 0.36, 0.12);
    if (look.hairStyle === 'bun') gb.blob(0, 1.86, -0.1, 0.09, 0.09, 0.09, 0);
    if (look.hat === 'cap') { gb.color(C(look.top)); gb.blob(0, 1.76, -0.01, 0.2, 0.12, 0.2, 1); gb.box(0, 1.74, 0.2, 0.2, 0.025, 0.16); }
  }
  if (look.bag === 'backpack') { gb.color(C('#3a3d44')); gb.box(0, 0.98, -0.21, 0.32, 0.4, 0.15); gb.color(C('#55585f')); gb.box(0, 1.02, -0.3, 0.2, 0.16, 0.05); }
  return gb.geometry();
}
function armGeo(look) {
  const gb = new GeoBuilder();
  gb.color(C(look.top)); gb.box(0, -0.4, 0, 0.125, 0.42, 0.13);
  gb.color(C(look.skin)); gb.box(0, -0.54, 0, 0.1, 0.14, 0.1);
  return gb.geometry();
}
function legGeo(look) {
  const gb = new GeoBuilder();
  gb.color(C(look.bottom)); gb.box(0, -0.72, 0, 0.16, 0.72, 0.17);
  gb.rgb(0.9, 0.9, 0.88); gb.box(0, -0.84, 0.035, 0.17, 0.12, 0.27);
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
    const arm = armGeo(l), leg = legGeo(l);
    parts.armL = mk(arm, -0.29, 1.4); parts.armR = mk(arm.clone(), 0.29, 1.4);
    parts.legL = mk(leg, -0.11, 0.84); parts.legR = mk(leg.clone(), 0.11, 0.84);
  };
  build(look);
  const ch = { group, rig, parts, phase: Math.random() * 6, setLook: build };

  // state: {speed, air, glide, bike, sit}
  ch.animate = (dt, s) => {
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
