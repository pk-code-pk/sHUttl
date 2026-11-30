import * as THREE from 'three';
import { GeoBuilder } from './world/meshutil.js';
import { makeCharacter, randomLook } from './character.js';
import { rng } from './shared/geom.js';

const C = (h) => new THREE.Color(h);
const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });

function turkeyMesh() {
  const gb = new GeoBuilder();
  gb.color(C('#4a3526')); gb.blob(0, 0.55, 0, 0.3, 0.3, 0.42, 1);
  gb.color(C('#6b4a30'));
  for (let i = 0; i < 7; i++) {
    const a0 = -1.15 + (i / 7) * 2.3, a1 = -1.15 + ((i + 1) / 7) * 2.3;
    gb.color(i % 2 ? C('#6b4a30') : C('#3a2a1e'));
    gb.tri(0, 0.55, -0.3, Math.sin(a0) * 0.62, 0.62 + Math.cos(a0) * 0.62, -0.5, Math.sin(a1) * 0.62, 0.62 + Math.cos(a1) * 0.62, -0.5);
    gb.tri(0, 0.55, -0.3, Math.sin(a1) * 0.62, 0.62 + Math.cos(a1) * 0.62, -0.5, Math.sin(a0) * 0.62, 0.62 + Math.cos(a0) * 0.62, -0.5);
  }
  gb.color(C('#5a6f86')); gb.box(0, 0.7, 0.34, 0.09, 0.36, 0.09); gb.blob(0, 1.1, 0.38, 0.09, 0.1, 0.11, 0);
  gb.color(C('#c73a2e')); gb.box(0, 0.93, 0.44, 0.05, 0.14, 0.04);
  gb.color(C('#d9a441')); gb.box(0, 1.07, 0.5, 0.03, 0.03, 0.08);
  gb.color(C('#8a6a4a')); gb.box(-0.1, 0, 0, 0.04, 0.3, 0.04); gb.box(0.1, 0, 0, 0.04, 0.3, 0.04);
  const m = new THREE.Mesh(gb.geometry(), lambert);
  m.castShadow = true;
  return m;
}

function catMesh() {
  const gb = new GeoBuilder();
  const o = C('#d9822b'), w = C('#f1e2c9');
  gb.color(o); gb.blob(0, 0.2, -0.05, 0.14, 0.17, 0.2, 1); gb.blob(0, 0.42, 0.12, 0.11, 0.1, 0.11, 1);
  gb.tri(-0.09, 0.48, 0.1, -0.03, 0.5, 0.12, -0.07, 0.6, 0.11); gb.tri(-0.03, 0.5, 0.12, -0.09, 0.48, 0.1, -0.07, 0.6, 0.11);
  gb.tri(0.09, 0.48, 0.1, 0.03, 0.5, 0.12, 0.07, 0.6, 0.11); gb.tri(0.03, 0.5, 0.12, 0.09, 0.48, 0.1, 0.07, 0.6, 0.11);
  gb.color(w); gb.blob(0, 0.16, 0.08, 0.09, 0.12, 0.08, 0); gb.box(0, 0.37, 0.21, 0.07, 0.05, 0.03);
  gb.color(o); gb.box(0.12, 0.02, -0.2, 0.05, 0.05, 0.3, 0.5);
  gb.rgb(0.05, 0.08, 0.05); gb.box(-0.045, 0.44, 0.215, 0.025, 0.03, 0.01); gb.box(0.045, 0.44, 0.215, 0.025, 0.03, 0.01);
  const m = new THREE.Mesh(gb.geometry(), lambert);
  m.castShadow = true;
  return m;
}

export function createLife(game, quality) {
  const { world, scene, collider } = game;
  const rand = rng(Math.floor(Math.random() * 1e9));
  const group = new THREE.Group();
  group.name = 'life';
  scene.add(group);

  // ---------- walking graph from the footpaths
  const nodes = [], index = new Map(), cells = new Map();
  const nodeOf = (p) => {
    const k = `${Math.round(p[0] * 2)},${Math.round(p[1] * 2)}`;
    let id = index.get(k);
    if (id === undefined) {
      id = nodes.length; index.set(k, id); nodes.push({ x: p[0], z: p[1], adj: [] });
      const ck = `${Math.floor(p[0] / 40)},${Math.floor(p[1] / 40)}`;
      if (!cells.has(ck)) cells.set(ck, []);
      cells.get(ck).push(id);
    }
    return id;
  };
  for (const p of world.paths) {
    if (p.k === 'steps') continue;
    let prev = -1;
    for (const q of p.p) {
      if (!world.inBounds(q[0], q[1], 10)) { prev = -1; continue; }
      const id = nodeOf(q);
      if (prev >= 0 && prev !== id) { nodes[prev].adj.push(id); nodes[id].adj.push(prev); }
      prev = id;
    }
  }

  const count = quality === 'low' ? 9 : quality === 'medium' ? 20 : 32;
  const walkers = [];
  for (let i = 0; i < count; i++) {
    const ch = makeCharacter(randomLook(rand), quality === 'high');
    ch.group.visible = false;
    group.add(ch.group);
    walkers.push({ ch, a: -1, b: -1, t: 0, len: 1, speed: 1.2 + rand() * 0.8, heading: 0, alive: false });
  }
  const spawn = (w, pos, anywhere) => {
    for (let tries = 0; tries < 12; tries++) {
      const ang = rand() * Math.PI * 2, r = anywhere ? 10 + rand() * 110 : 70 + rand() * 70;
      const ck = `${Math.floor((pos.x + Math.cos(ang) * r) / 40)},${Math.floor((pos.z + Math.sin(ang) * r) / 40)}`;
      const list = cells.get(ck);
      if (!list) continue;
      const a = list[Math.floor(rand() * list.length)];
      if (!nodes[a].adj.length) continue;
      w.a = a; w.b = nodes[a].adj[Math.floor(rand() * nodes[a].adj.length)];
      w.t = 0; w.len = Math.hypot(nodes[w.b].x - nodes[a].x, nodes[w.b].z - nodes[a].z) || 1;
      w.alive = true; w.ch.group.visible = true;
      w.side = (rand() - 0.5) * 1.1;
      return;
    }
    w.alive = false; w.ch.group.visible = false;
  };

  // ---------- tourists at the statue
  const tourists = [];
  if (world.johnHarvard) {
    const j = world.johnHarvard, n = quality === 'low' ? 3 : 6;
    for (let i = 0; i < n; i++) {
      const a = Math.atan2(j.dx, j.dz) + (i - (n - 1) / 2) * 0.42, r = 5 + (i % 2) * 1.6;
      const ch = makeCharacter(randomLook(rand), quality !== 'low');
      ch.group.position.set(j.x + Math.sin(a) * r, 0.1, j.z + Math.cos(a) * r);
      ch.group.rotation.y = a + Math.PI;
      group.add(ch.group);
      tourists.push({ ch, photo: i % 3 === 0 });
      collider.addPost(ch.group.position.x, ch.group.position.z, 0.3, 1.8);
    }
  }

  // ---------- turkeys
  const turkeys = [];
  const haunts = [[-60, 55], [95, 20], [-250, -205], [-560, -830], [60, 430], [150, -230]];
  for (const [x, z] of haunts.slice(0, quality === 'low' ? 3 : 6)) {
    let hx = x, hz = z;
    for (let k = 0; k < 20 && (collider.solidAt(hx, hz) || world.isRiver(hx, hz)); k++) { hx = x + (rand() - 0.5) * 60; hz = z + (rand() - 0.5) * 60; }
    const m = turkeyMesh();
    m.position.set(hx, 0.1, hz);
    group.add(m);
    turkeys.push({ m, hx, hz, tx: hx, tz: hz, wait: rand() * 3, bob: rand() * 6 });
  }

  // ---------- Remy
  let remy = null;
  {
    const spots = ['widener', 'science-center', 'lamont', 'sever', 'memorial-church', 'emerson', 'houghton', 'holden'];
    const pick = world.landmarks.find((l) => l.id === spots[Math.floor(rand() * spots.length)]) || world.landmarks[0];
    let best = null, bd = 1e9;
    for (const n of nodes) {
      const d = Math.hypot(n.x - pick.x, n.z - pick.z);
      if (d < bd && d > 6 && !collider.solidAt(n.x + 1.6, n.z + 1.2)) { bd = d; best = n; }
    }
    if (best) {
      const m = catMesh();
      m.scale.setScalar(1.25);
      m.position.set(best.x + 1.6, 0.12, best.z + 1.2);
      m.rotation.y = rand() * 6;
      group.add(m);
      remy = { m, x: m.position.x, z: m.position.z, near: pick.name };
    }
  }

  const api = { walkers, turkeys, remy, tourists, group };
  let first = true;
  api.update = (dt, pos, t) => {
    for (const w of walkers) {
      if (!w.alive) { spawn(w, pos, first); continue; }
      const A = nodes[w.a], B = nodes[w.b];
      w.t += (w.speed * dt) / w.len;
      if (w.t >= 1) {
        const opts = B.adj.filter((n) => n !== w.a);
        const next = opts.length ? opts[Math.floor(rand() * opts.length)] : w.a;
        w.a = w.b; w.b = next; w.t = 0;
        w.len = Math.hypot(nodes[w.b].x - nodes[w.a].x, nodes[w.b].z - nodes[w.a].z) || 1;
        continue;
      }
      const dx = B.x - A.x, dz = B.z - A.z, l = w.len;
      const x = A.x + dx * w.t - (dz / l) * w.side, z = A.z + dz * w.t + (dx / l) * w.side;
      const g = w.ch.group;
      if (Math.hypot(x - pos.x, z - pos.z) > 190) { w.alive = false; g.visible = false; continue; }
      g.position.set(x, 0.1, z);
      const want = Math.atan2(dx, dz);
      let d = want - w.heading; d = Math.atan2(Math.sin(d), Math.cos(d));
      w.heading += d * Math.min(1, dt * 6);
      g.rotation.y = w.heading;
      w.ch.animate(dt, { speed: w.speed * 1.6 });
    }
    first = false;
    for (const tr of tourists) {
      tr.ch.animate(dt, { speed: 0 });
      if (tr.photo) { tr.ch.parts.armR.rotation.x = -1.9 + Math.sin(t * 0.7) * 0.05; tr.ch.parts.armL.rotation.x = -1.7; }
    }
    for (const k of turkeys) {
      const m = k.m;
      if (k.wait > 0) { k.wait -= dt; m.rotation.x = Math.sin(t * 3 + k.bob) > 0.6 ? 0.35 : 0; continue; }
      const dx = k.tx - m.position.x, dz = k.tz - m.position.z, d = Math.hypot(dx, dz);
      if (d < 0.3) {
        k.wait = 1 + rand() * 4;
        for (let i = 0; i < 6; i++) {
          const nx = k.hx + (rand() - 0.5) * 22, nz = k.hz + (rand() - 0.5) * 22;
          if (!collider.solidAt(nx, nz) && !world.isRiver(nx, nz)) { k.tx = nx; k.tz = nz; break; }
        }
        continue;
      }
      const flee = Math.hypot(pos.x - m.position.x, pos.z - m.position.z) < 2.2 ? 2.2 : 1;
      m.position.x += (dx / d) * 0.9 * flee * dt; m.position.z += (dz / d) * 0.9 * flee * dt;
      m.rotation.y = Math.atan2(dx, dz); m.rotation.x = 0;
      m.position.y = 0.1 + Math.abs(Math.sin(t * 9 + k.bob)) * 0.03;
    }
    if (remy) {
      const m = remy.m, d = Math.hypot(pos.x - remy.x, pos.z - remy.z);
      if (d < 9) { const want = Math.atan2(pos.x - remy.x, pos.z - remy.z); let dd = want - m.rotation.y; dd = Math.atan2(Math.sin(dd), Math.cos(dd)); m.rotation.y += dd * Math.min(1, dt * 3); }
      m.scale.y = 1.25 + Math.sin(t * 2.2) * 0.02;
    }
  };
  api.nearestNode = (x, z) => {
    let best = null, bd = 1e9;
    const ci = Math.floor(x / 40), cj = Math.floor(z / 40);
    for (let r = 1; r <= 3 && !best; r++) {
      for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
        for (const id of cells.get(`${ci + a},${cj + b}`) || []) {
          const n = nodes[id], d = Math.hypot(n.x - x, n.z - z);
          if (d < bd && !collider.solidAt(n.x, n.z) && !world.isWater(n.x, n.z)) { bd = d; best = n; }
        }
      }
    }
    return best;
  };
  api.nearTurkey = (pos) => turkeys.find((k) => Math.hypot(pos.x - k.m.position.x, pos.z - k.m.position.z) < 3.4) || null;
  return api;
}
