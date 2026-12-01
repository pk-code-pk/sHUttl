import * as THREE from 'three';
import { GeoBuilder } from './world/meshutil.js';
import { hash01, lineLength, pointAlong, orientedBox, pointInPoly, ringBounds, rng } from './shared/geom.js';

// Things that make the streets and the river feel used: parked cars, a little traffic that brakes
// for you, and crews rowing on the Charles.

const CAR_COLORS = ['#e9e9e6', '#c9ccd0', '#2a2c30', '#6f7378', '#2f4f7a', '#8f2a2a', '#2f4a3a', '#cfc3a8', '#4a6a8a', '#111316'].map((c) => new THREE.Color(c));

function carGeo() {
  const gb = new GeoBuilder();
  gb.rgb(1, 1, 1);
  gb.box(0, 0.32, 0, 1.78, 0.62, 4.3);          // body (tinted per car)
  gb.box(0, 1.42, -0.15, 1.5, 0.06, 2.0);       // roof
  gb.rgb(0.07, 0.1, 0.13); gb.box(0, 0.94, -0.15, 1.56, 0.48, 2.25); // glass
  gb.rgb(0.05, 0.05, 0.055);
  for (const x of [-0.82, 0.82]) for (const z of [-1.35, 1.35]) gb.box(x, 0, z, 0.24, 0.62, 0.66);
  gb.rgb(0.5, 0.48, 0.4); gb.box(-0.6, 0.6, 2.13, 0.34, 0.16, 0.06); gb.box(0.6, 0.6, 2.13, 0.34, 0.16, 0.06);   // headlights
  gb.rgb(0.45, 0.06, 0.05); gb.box(-0.62, 0.62, -2.13, 0.3, 0.14, 0.06); gb.box(0.62, 0.62, -2.13, 0.3, 0.14, 0.06); // tail lights
  return gb.geometry();
}

function shellGeo() {
  const gb = new GeoBuilder();
  gb.rgb(0.93, 0.9, 0.82);
  gb.box(0, 0.02, 0, 0.62, 0.24, 13);
  gb.box(0, 0.02, 7.3, 0.34, 0.2, 1.8); gb.box(0, 0.02, -7.3, 0.34, 0.2, 1.8);
  for (let i = 0; i < 8; i++) {
    const z = -4.2 + i * 1.2, side = i % 2 ? 1 : -1;
    gb.rgb(0.65, 0.11, 0.19); gb.box(0, 0.26, z, 0.4, 0.5, 0.3);
    gb.rgb(0.86, 0.68, 0.55); gb.blob(0, 0.95, z, 0.15, 0.17, 0.15, 0);
    gb.rgb(0.55, 0.5, 0.42); gb.box(side * 1.7, 0.36, z + 0.25, 3.2, 0.05, 0.07);
    gb.rgb(0.65, 0.11, 0.19); gb.box(side * 3.35, 0.3, z + 0.25, 0.5, 0.05, 0.22);
  }
  gb.rgb(0.2, 0.2, 0.22); gb.box(0, 0.26, 5.4, 0.36, 0.42, 0.3); gb.rgb(0.86, 0.68, 0.55); gb.blob(0, 0.85, 5.4, 0.14, 0.16, 0.14, 0); // cox
  return gb.geometry();
}

export function createTraffic(game, quality) {
  const { world, scene, collider } = game;
  const group = new THREE.Group();
  group.name = 'traffic';
  scene.add(group);
  const rand = rng(77);
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // only the bodywork takes the per-car colour; glass, tyres and lamps keep their own
  mat.onBeforeCompile = (sh) => { sh.vertexShader = sh.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (color.g < 0.8) vColor.rgb = color.rgb;'); };
  const geo = carGeo();
  const dummy = new THREE.Object3D();

  // ---------- parked cars: kerbside on quieter streets, and in car parks
  const parked = [];
  const density = quality === 'low' ? 0.1 : quality === 'medium' ? 0.2 : 0.28;
  world.roads.forEach((r, ri) => {
    if (!['residential', 'tertiary', 'secondary', 'living_street', 'unclassified'].includes(r.k) || r.bridge || r.w < 6.4) return;
    const len = lineLength(r.p);
    for (let d = 11; d < len - 11; d += 6.1) {
      for (const side of [-1, 1]) {
        if (hash01(ri * 131 + Math.round(d) * 7 + side) > density) continue;
        const q = pointAlong(r.p, d), off = (r.w / 2 - 1.12) * side;
        const x = q[0] - q[3] * off, z = q[1] + q[2] * off;
        if (!world.inBounds(x, z, 8) || world.isRiver(x, z) || collider.solidAt(x, z)) continue;
        parked.push({ x, z, rot: Math.atan2(q[2], q[3]) + (side > 0 ? 0 : Math.PI) });
      }
    }
  });
  if (quality !== 'low') {
    for (const a of world.areas) {
      if (a.k !== 'parking' || parked.length > 2400) continue;
      const o = orientedBox(a.ring); if (!o || o.hw < 4) continue;
      const b = ringBounds(a.ring);
      for (let u = -o.hl + 2; u < o.hl - 1.5; u += 2.75) for (let v = -o.hw + 3; v < o.hw - 2.5; v += 6.4) {
        if (rand() > 0.3) continue;
        const x = o.cx + o.ux * u - o.uz * v, z = o.cz + o.uz * u + o.ux * v;
        if (x < b[0] || x > b[2] || !pointInPoly(x, z, a.ring, a.holes) || collider.solidAt(x, z)) continue;
        parked.push({ x, z, rot: Math.atan2(-o.uz, o.ux) + (rand() < 0.5 ? Math.PI : 0) + Math.PI / 2 });
      }
    }
  }
  const cells = new Map();
  parked.forEach((c, i) => {
    c.i = i;
    const key = `${Math.floor(c.x / 380)},${Math.floor(c.z / 380)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(c);
    const fx = Math.sin(c.rot), fz = Math.cos(c.rot);
    collider.addPost(c.x + fx * 1.05, c.z + fz * 1.05, 0.85, 1.5); collider.addPost(c.x - fx * 1.05, c.z - fz * 1.05, 0.85, 1.5);
  });
  for (const list of cells.values()) {
    const mesh = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((c, n) => {
      dummy.position.set(c.x, 0.1, c.z); dummy.rotation.set(0, c.rot, 0); dummy.scale.set(1, 0.94 + hash01(c.i) * 0.2, 0.92 + hash01(c.i * 3) * 0.18); dummy.updateMatrix();
      mesh.setMatrixAt(n, dummy.matrix); mesh.setColorAt(n, CAR_COLORS[Math.floor(hash01(c.i * 17 + 3) * CAR_COLORS.length)]);
    });
    mesh.castShadow = true; mesh.receiveShadow = true; mesh.computeBoundingSphere();
    group.add(mesh);
  }

  // ---------- moving cars on the main roads, near the player
  const N = quality === 'low' ? 8 : quality === 'medium' ? 18 : 30;
  const mains = world.roads.filter((r) => r.major && !r.bridge && r.k !== 'motorway' && lineLength(r.p) > 90).map((r) => ({ r, len: lineLength(r.p), mx: r.p[Math.floor(r.p.length / 2)][0], mz: r.p[Math.floor(r.p.length / 2)][1] }));
  const moving = new THREE.InstancedMesh(geo, mat, N);
  moving.frustumCulled = false; moving.castShadow = true;
  group.add(moving);
  const cars = [];
  for (let i = 0; i < N; i++) { cars.push({ road: null, s: 0, dir: 1, v: 0, top: 7.5 + rand() * 4 }); moving.setColorAt(i, CAR_COLORS[i % CAR_COLORS.length]); }
  const respawn = (c, pos) => {
    for (let k = 0; k < 14; k++) {
      const m = mains[Math.floor(rand() * mains.length)];
      const d = Math.hypot(m.mx - pos.x, m.mz - pos.z);
      if (d > 520 || (k < 10 && d < 60)) continue;
      c.road = m; c.dir = m.r.oneway || rand() < 0.5 ? 1 : -1; c.s = c.dir > 0 ? rand() * m.len * 0.3 : m.len * (0.7 + rand() * 0.3); c.v = c.top;
      return;
    }
    c.road = null;
  };

  // ---------- crews on the Charles: follow the middle of the river
  const lane = (() => {
    const g = world.surface, R = 8, w = Math.ceil(g.w / R), h = Math.ceil(g.h / R);
    const wet = (i, j) => i >= 0 && j >= 0 && i < w && j < h && (g.data[Math.min(g.h - 1, j * R + 4) * g.w + Math.min(g.w - 1, i * R + 4)] & 1) === 1;
    const dist = new Int16Array(w * h).fill(-1);
    let q = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) if (wet(i, j) && !(wet(i - 1, j) && wet(i + 1, j) && wet(i, j - 1) && wet(i, j + 1))) { dist[j * w + i] = 0; q.push(j * w + i); }
    while (q.length) { const nq = []; for (const k of q) { const i = k % w, j = (k / w) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const n = (j + b) * w + i + a; if (wet(i + a, j + b) && dist[n] < 0) { dist[n] = dist[k] + 1; nq.push(n); } } } q = nq; }
    const A = world.landmarks.find((l) => l.id === 'weeks'); if (!A) return null;
    let si = Math.floor((A.x - g.x0) / R), sj = Math.floor((A.z - g.z0) / R);
    if (!wet(si, sj)) return null;
    const trace = (hx, hz) => {
      const pts = []; let i = si, j = sj;
      const seen = new Set([j * w + i]);
      for (let step = 0; step < 400; step++) {
        let best = null, bs = -1e9;
        for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) {
          if (!a && !b) continue;
          const ni = i + a, nj = j + b, n = nj * w + ni;
          if (!wet(ni, nj) || seen.has(n)) continue;
          const l = Math.hypot(a, b), fwd = (a * hx + b * hz) / l;
          if (fwd < 0.15) continue;
          const sc = dist[n] * 2 + fwd * 2.5;
          if (sc > bs) { bs = sc; best = [ni, nj, a / l, b / l]; }
        }
        if (!best) break;
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) seen.add((j + b) * w + i + a);
        [i, j] = best; hx = hx * 0.6 + best[2] * 0.4; hz = hz * 0.6 + best[3] * 0.4; const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
        if (dist[j * w + i] >= 2) pts.push([g.x0 + (i + 0.5) * R, g.z0 + (j + 0.5) * R]);
      }
      return pts;
    };
    const up = trace(-1, 0), down = trace(1, 0.3);
    const line = up.reverse().concat(down);
    if (line.length < 12) return null;
    // smooth
    for (let pass = 0; pass < 4; pass++) for (let k = 1; k < line.length - 1; k++) { line[k] = [(line[k - 1][0] + line[k][0] * 2 + line[k + 1][0]) / 4, (line[k - 1][1] + line[k][1] * 2 + line[k + 1][1]) / 4]; }
    return { line, len: lineLength(line) };
  })();
  const nShells = lane ? (quality === 'low' ? 2 : 4) : 0;
  const shells = [];
  let shellMesh = null;
  if (nShells) {
    shellMesh = new THREE.InstancedMesh(shellGeo(), new THREE.MeshLambertMaterial({ vertexColors: true }), nShells);
    shellMesh.frustumCulled = false; shellMesh.castShadow = true;
    group.add(shellMesh);
    for (let i = 0; i < nShells; i++) shells.push({ s: (i / nShells) * lane.len, dir: i % 2 ? 1 : -1, v: 4.2 + (i % 3) * 0.5, off: (i % 2 ? 1 : -1) * (6 + i * 2) });
  }

  let first = true, time = 0;
  const api = { group, parked: parked.length, lane };
  api.update = (dt, pos) => {
    time += dt;
    cars.forEach((c, i) => {
      if (!c.road) { respawn(c, pos); if (!c.road) { dummy.position.set(0, -50, 0); dummy.updateMatrix(); moving.setMatrixAt(i, dummy.matrix); return; } }
      const m = c.road, q = pointAlong(m.r.p, c.s);
      const fx = q[2] * c.dir, fz = q[3] * c.dir, off = m.r.oneway ? 0 : m.r.w / 4;
      const x = q[0] - fz * off, z = q[1] + fx * off;
      // brake for the player (and for whoever is on a bike)
      const dx = pos.x - x, dz = pos.z - z, ahead = dx * fx + dz * fz, side = Math.abs(-dx * fz + dz * fx);
      const want = ahead > 0 && ahead < 11 && side < 2.6 && pos.y < 2 ? 0 : c.top;
      c.v += (want - c.v) * Math.min(1, dt * (want ? 1.2 : 5));
      c.s += c.v * c.dir * dt;
      if (c.s < 0 || c.s > m.len || Math.hypot(dx, dz) > 620) { c.road = null; return; }
      dummy.position.set(x, 0.12, z); dummy.rotation.set(0, Math.atan2(fx, fz), 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      moving.setMatrixAt(i, dummy.matrix);
    });
    moving.instanceMatrix.needsUpdate = true;
    if (first) { moving.instanceColor.needsUpdate = true; first = false; }
    shells.forEach((b, i) => {
      b.s += b.v * b.dir * dt * (0.82 + 0.18 * Math.sin(time * 3.2 + i)); // surge with each stroke
      if (b.s > lane.len - 30) { b.s = lane.len - 30; b.dir = -1; } else if (b.s < 30) { b.s = 30; b.dir = 1; }
      const q = pointAlong(lane.line, b.s), fx = q[2] * b.dir, fz = q[3] * b.dir;
      let x = q[0] - fz * b.off, z = q[1] + fx * b.off;
      if (!world.isRiver(x, z)) { x = q[0]; z = q[1]; }
      dummy.position.set(x, -0.5, z); dummy.rotation.set(0, Math.atan2(fx, fz), 0); dummy.scale.set(1, 1, 1); dummy.updateMatrix();
      shellMesh.setMatrixAt(i, dummy.matrix);
    });
    if (shellMesh) shellMesh.instanceMatrix.needsUpdate = true;
  };
  return api;
}
