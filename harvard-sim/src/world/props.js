import * as THREE from 'three';
import { GeoBuilder } from './meshutil.js';
import { hash01, lineLength, pointAlong } from '../shared/geom.js';
import { makeBike } from '../character.js';

const C = (h) => new THREE.Color(h);
const lambert = new THREE.MeshLambertMaterial({ vertexColors: true });

function instanced(geo, mat, items, shadows = true) {
  const mesh = new THREE.InstancedMesh(geo, mat, items.length);
  const d = new THREE.Object3D();
  items.forEach((it, i) => {
    d.position.set(it.x, it.y || 0, it.z);
    d.rotation.set(0, it.rot || 0, it.lean || 0);
    d.scale.setScalar(it.s || 1);
    d.updateMatrix();
    mesh.setMatrixAt(i, d.matrix);
    if (it.color) mesh.setColorAt(i, it.color);
  });
  mesh.castShadow = shadows; mesh.receiveShadow = true;
  mesh.computeBoundingSphere();
  return mesh;
}

function nearestPathDir(world, x, z, maxD = 14) {
  let best = null, bd = maxD * maxD;
  for (const list of [world.paths, world.roads]) for (const p of list) {
    const l = p.p;
    for (let i = 1; i < l.length; i++) {
      const ax = l[i - 1][0], az = l[i - 1][1], dx = l[i][0] - ax, dz = l[i][1] - az;
      const l2 = dx * dx + dz * dz; if (l2 < 0.01) continue;
      let t = ((x - ax) * dx + (z - az) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = x - ax - dx * t, ez = z - az - dz * t, d = ex * ex + ez * ez;
      if (d < bd) { bd = d; const s = Math.sqrt(l2); best = { dx: dx / s, dz: dz / s, w: p.w, d: Math.sqrt(d), px: ax + dx * t, pz: az + dz * t }; }
    }
  }
  return best;
}

export function buildProps(world, env, collider, quality) {
  const group = new THREE.Group();
  group.name = 'props';
  const by = (k) => world.pois.filter((p) => p.k === k);
  const interactables = [];

  // ---------- lamps (mapped ones plus a regular rhythm along campus paths)
  const lamps = by('lamp').map((p) => ({ x: p.x, z: p.z }));
  {
    const cell = new Map();
    const key = (x, z) => `${Math.round(x / 16)},${Math.round(z / 16)}`;
    for (const l of lamps) cell.set(key(l.x, l.z), 1);
    const step = quality === 'low' ? 46 : 30;
    world.paths.forEach((p, pi) => {
      if (p.k !== 'footway' && p.k !== 'pedestrian' && p.k !== 'cycleway') return;
      const len = lineLength(p.p);
      if (len < 18) return;
      let side = pi % 2 ? 1 : -1;
      for (let d = 8 + hash01(pi) * 10; d < len - 4; d += step) {
        const q = pointAlong(p.p, d), off = p.w / 2 + 0.75;
        const x = q[0] - q[3] * off * side, z = q[1] + q[2] * off * side;
        side = -side;
        if (cell.has(key(x, z)) || collider.solidAt(x, z) || world.isRiver(x, z) || !world.inBounds(x, z, 4)) continue;
        cell.set(key(x, z), 1);
        lamps.push({ x, z });
      }
    });
    const pole = new GeoBuilder();
    pole.color(C('#1f2a26'));
    pole.prism(0, 0, 0, 0.11, 0.5, 0.075, 6, 0, false);
    pole.prism(0, 0.5, 0, 0.06, 3.25, 0.045, 5, 0, false);
    pole.prism(0, 3.25, 0, 0.14, 3.33, 0.2, 4, Math.PI / 4, false);
    pole.prism(0, 3.78, 0, 0.26, 4.05, 0.0, 4, Math.PI / 4, false);
    group.add(instanced(pole.geometry(), lambert, lamps));
    const head = new GeoBuilder();
    head.rgb(1, 1, 1); head.prism(0, 3.33, 0, 0.19, 3.78, 0.23, 4, Math.PI / 4, true);
    const headMat = new THREE.MeshBasicMaterial({ color: '#ddd6c4' });
    group.add(instanced(head.geometry(), headMat, lamps, false));
    // warm pool of light under each lamp at night
    const pool = new GeoBuilder();
    const n = 14, R = 7.5;
    for (let i = 0; i < n; i++) {
      const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
      pool.rgb(1, 0.72, 0.38); pool.pos.p3(0, 0.17, 0); pool.nor.p3(0, 1, 0); pool.col.p3(1, 0.72, 0.38);
      pool.pos.p3(Math.cos(a1) * R, 0.17, Math.sin(a1) * R); pool.nor.p3(0, 1, 0); pool.col.p3(0, 0, 0);
      pool.pos.p3(Math.cos(a0) * R, 0.17, Math.sin(a0) * R); pool.nor.p3(0, 1, 0); pool.col.p3(0, 0, 0);
    }
    const poolMat = new THREE.MeshBasicMaterial({ vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, opacity: 0.42, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -8, polygonOffsetUnits: -16 });
    const pools = instanced(pool.geometry(), poolMat, lamps, false);
    pools.receiveShadow = false; pools.renderOrder = 2;
    group.add(pools);
    env.listeners.push((e) => {
      const night = e.T.night;
      pools.visible = night > 0.5;
      headMat.color.set(night > 0.5 ? '#ffdf9e' : night > 0.05 ? '#f5dcae' : '#ddd6c4');
      headMat.toneMapped = night < 0.5;
    });
    for (const l of lamps) collider.addPost(l.x, l.z, 0.1, 4);
  }

  // ---------- benches
  {
    const gb = new GeoBuilder();
    gb.color(C('#7b5b3c'));
    gb.box(0, 0.42, 0, 1.7, 0.07, 0.46); gb.box(0, 0.56, -0.24, 1.7, 0.42, 0.06);
    gb.color(C('#2a2c30'));
    for (const x of [-0.72, 0.72]) { gb.box(x, 0, 0.14, 0.07, 0.42, 0.07); gb.box(x, 0, -0.22, 0.07, 0.98, 0.07); }
    const items = by('bench').map((p, i) => {
      let rot;
      if (p.d !== undefined) rot = (-p.d * Math.PI) / 180 + Math.PI;
      else { const n = nearestPathDir(world, p.x, p.z, 8); rot = n ? Math.atan2(-n.dz, n.dx) + (((p.x - n.px) * -n.dz + (p.z - n.pz) * n.dx) > 0 ? Math.PI : 0) : hash01(i) * 6.28; }
      return { x: p.x, z: p.z, rot };
    });
    group.add(instanced(gb.geometry(), lambert, items));
  }

  // ---------- bike racks, parked bikes, bikeshare docks
  {
    const rack = new GeoBuilder();
    rack.color(C('#8d9299'));
    rack.box(-0.4, 0, 0, 0.05, 0.85, 0.05); rack.box(0.4, 0, 0, 0.05, 0.85, 0.05); rack.box(0, 0.82, 0, 0.85, 0.05, 0.05);
    const racks = by('rack').filter((_, i) => quality !== 'low' || i % 2 === 0).map((p, i) => ({ x: p.x, z: p.z, rot: hash01(i * 3) * Math.PI }));
    group.add(instanced(rack.geometry(), lambert, racks));
    const bikeGeo = makeBike('#ffffff').geometry;
    const bikeMat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    const tints = ['#a51c30', '#2d5fa3', '#3c8d5a', '#d9a441', '#3a3d44', '#e8e4da', '#7a4fa0', '#d9642b'].map(C);
    const parked = [];
    racks.forEach((r, i) => {
      if (hash01(i * 7 + 2) > 0.62) return;
      parked.push({ x: r.x + Math.sin(r.rot) * 0.15, z: r.z + Math.cos(r.rot) * 0.15, rot: r.rot + Math.PI / 2 + (hash01(i) - 0.5) * 0.3, lean: 0.14, color: tints[Math.floor(hash01(i * 13) * tints.length)] });
    });
    const blue = C('#1e88d2');
    const dock = new GeoBuilder();
    dock.color(C('#3b4046')); dock.box(0, 0, 0, 0.16, 0.95, 0.3); dock.color(C('#1e88d2')); dock.box(0, 0.95, 0, 0.18, 0.1, 0.32);
    const docks = [];
    for (const s of by('bikeshare')) {
      const n = nearestPathDir(world, s.x, s.z, 20);
      const dx = n ? n.dx : 1, dz = n ? n.dz : 0, rot = Math.atan2(dx, dz);
      for (let k = -2; k <= 2; k++) {
        const x = s.x + dx * k * 0.95, z = s.z + dz * k * 0.95;
        docks.push({ x, z, rot });
        if (k !== 1) parked.push({ x: x - dz * 0.75, z: z + dx * 0.75, rot: rot + Math.PI / 2, lean: 0, color: blue });
      }
      interactables.push({ x: s.x, z: s.z, r: 4.5, label: 'Take a bike', kind: 'bike' });
    }
    if (docks.length) group.add(instanced(dock.geometry(), lambert, docks));
    if (parked.length) group.add(instanced(bikeGeo, bikeMat, parked));
  }

  // ---------- small street furniture
  {
    const sig = new GeoBuilder();
    sig.color(C('#2c2f33')); sig.prism(0, 0, 0, 0.09, 4.4, 0.07, 6, 0, false); sig.box(0, 3.3, 0.22, 0.34, 1.0, 0.3);
    sig.color(C('#d6392e')); sig.box(0, 3.98, 0.38, 0.2, 0.2, 0.03); sig.color(C('#e2b13a')); sig.box(0, 3.7, 0.38, 0.2, 0.2, 0.03); sig.color(C('#3aa655')); sig.box(0, 3.42, 0.38, 0.2, 0.2, 0.03);
    const sigs = by('signal').map((p) => { const n = nearestPathDir(world, p.x, p.z, 12); const off = n ? n.w / 2 + 0.6 : 0; return n ? { x: n.px - n.dz * off, z: n.pz + n.dx * off, rot: Math.atan2(-n.dx, -n.dz) } : { x: p.x, z: p.z }; })
      .filter((s) => !collider.solidAt(s.x, s.z));
    group.add(instanced(sig.geometry(), lambert, sigs));
    for (const s of sigs) collider.addPost(s.x, s.z, 0.12, 4);

    const hyd = new GeoBuilder();
    hyd.color(C('#c9a227')); hyd.prism(0, 0, 0, 0.13, 0.55, 0.12, 6, 0, true); hyd.color(C('#b23a2e')); hyd.prism(0, 0.55, 0, 0.14, 0.72, 0.03, 6, 0, false);
    group.add(instanced(hyd.geometry(), lambert, by('hydrant')));

    const box = new GeoBuilder();
    box.color(C('#27467a')); box.box(0, 0.12, 0, 0.5, 1.0, 0.5); box.prism(0, 1.12, 0, 0.3, 1.25, 0.2, 4, Math.PI / 4, true); box.color(C('#1c1f26')); box.box(0, 0, 0, 0.4, 0.12, 0.4);
    group.add(instanced(box.geometry(), lambert, by('postbox').map((p, i) => ({ x: p.x, z: p.z, rot: hash01(i) * 6 }))));

    if (quality !== 'low') {
      const bin = new GeoBuilder();
      bin.color(C('#30343a')); bin.prism(0, 0, 0, 0.24, 0.9, 0.27, 7, 0, true);
      group.add(instanced(bin.geometry(), lambert, by('bin')));
    }

    const tab = new GeoBuilder();
    tab.color(C('#8a6a48')); tab.box(0, 0.7, 0, 1.8, 0.06, 0.75); tab.box(0, 0.42, 0.62, 1.8, 0.05, 0.26); tab.box(0, 0.42, -0.62, 1.8, 0.05, 0.26);
    tab.color(C('#5d4630')); tab.box(-0.7, 0, 0, 0.08, 0.7, 1.4); tab.box(0.7, 0, 0, 0.08, 0.7, 1.4);
    group.add(instanced(tab.geometry(), lambert, by('table').map((p, i) => ({ x: p.x, z: p.z, rot: hash01(i * 5) * 3.14 }))));

    const bol = new GeoBuilder();
    bol.color(C('#3a3d42')); bol.prism(0, 0, 0, 0.09, 0.95, 0.08, 6, 0, true);
    group.add(instanced(bol.geometry(), lambert, by('bollard')));

    const flag = new GeoBuilder();
    flag.color(C('#c9c9c6')); flag.prism(0, 0, 0, 0.07, 9, 0.04, 6, 0, false);
    flag.color(C('#a51c30')); flag.quad(0.05, 8.8, 0, 1.9, 8.7, 0.12, 1.9, 7.6, 0.05, 0.05, 7.6, 0);
    const fm = instanced(flag.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), by('flag'));
    group.add(fm);
    for (const f of by('flag')) collider.addPost(f.x, f.z, 0.12, 9);
  }

  // ---------- generic statues and sculptures
  {
    const st = new GeoBuilder();
    st.color(C('#a9a498')); st.box(0, 0, 0, 1.3, 1.25, 1.3); st.box(0, 1.25, 0, 1.05, 0.14, 1.05);
    st.color(C('#4c5a4c'));
    st.box(-0.13, 1.39, 0, 0.17, 0.85, 0.2); st.box(0.13, 1.39, 0, 0.17, 0.85, 0.2);
    st.box(0, 2.2, 0, 0.5, 0.62, 0.28); st.blob(0, 3.0, 0, 0.19, 0.21, 0.19, 0);
    st.box(-0.33, 2.2, 0, 0.13, 0.6, 0.15); st.box(0.33, 2.3, 0.12, 0.13, 0.5, 0.15);
    const abstract = new GeoBuilder();
    abstract.color(C('#a9a498')); abstract.box(0, 0, 0, 1.6, 0.35, 1.6);
    abstract.color(C('#6f7b83')); abstract.blob(0, 1.2, 0, 0.75, 0.9, 0.5, 0); abstract.blob(0.45, 1.9, 0.1, 0.4, 0.5, 0.35, 0);
    const figs = [], abs = [];
    by('statue').forEach((p, i) => {
      if (/John Harvard/.test(p.n || '')) return;
      const n = nearestPathDir(world, p.x, p.z, 25);
      const rot = n ? Math.atan2(n.px - p.x, n.pz - p.z) : hash01(i) * 6;
      (/Statue|Sumner|Bridge|Hiker|Longfellow|David|Famine/.test(p.n || '') ? figs : abs).push({ x: p.x, z: p.z, rot, s: 1 });
      collider.addPost(p.x, p.z, 0.85, 3);
    });
    if (figs.length) group.add(instanced(st.geometry(), lambert, figs));
    if (abs.length) group.add(instanced(abstract.geometry(), lambert, abs));
    const cannon = new GeoBuilder();
    cannon.color(C('#3a3f3c')); cannon.box(0, 0.3, 0, 0.5, 0.35, 1.9); cannon.color(C('#5a4a3a')); cannon.box(0, 0, 0, 0.9, 0.3, 1.1);
    group.add(instanced(cannon.geometry(), lambert, by('cannon')));
  }

  // ---------- the Yard gates: brick piers and an iron arch across the path
  {
    const gb = new GeoBuilder(), iron = new GeoBuilder();
    for (const g of by('gate')) {
      const n = nearestPathDir(world, g.x, g.z, 12);
      const dx = n ? n.dx : 1, dz = n ? n.dz : 0;       // direction of travel through the gate
      const px = -dz, pz = dx;                          // across the opening
      const half = Math.max(2.3, (n ? n.w : 3) / 2 + 0.9), rot = Math.atan2(-pz, px);
      const big = /Johnston|Meyer|1857|McKean|Dexter|Morgan/.test(g.n);
      const ph = big ? 4.6 : 3.6;
      for (const s of [-1, 1]) {
        const x = g.x + px * half * s, z = g.z + pz * half * s;
        gb.color(C('#9a4f3c')); gb.box(x, 0, z, 1.05, ph, 1.05, rot);
        gb.color(C('#d9d4c7')); gb.box(x, ph, z, 1.25, 0.22, 1.25, rot); gb.box(x, 0, z, 1.2, 0.3, 1.2, rot);
        gb.blob(x, ph + 0.55, z, 0.3, 0.36, 0.3, 0);
        collider.addPost(x, z, 0.62, ph);
        if (big) {
          const x2 = g.x + px * (half + 2.4) * s, z2 = g.z + pz * (half + 2.4) * s;
          gb.color(C('#9a4f3c')); gb.box((x + x2) / 2, 0, (z + z2) / 2, 2.4, 2.6, 0.5, rot); gb.box(x2, 0, z2, 0.8, 3.2, 0.8, rot);
          gb.color(C('#d9d4c7')); gb.box(x2, 3.2, z2, 0.95, 0.18, 0.95, rot);
          collider.addSeg(x, z, x2, z2, 2.6);
        }
      }
      iron.color(C('#1c1e22'));
      iron.box(g.x, ph - 0.25, g.z, half * 2 - 1, 0.09, 0.09, rot);
      const arcN = 9;
      for (let i = 0; i < arcN; i++) {
        const t0 = i / arcN, t1 = (i + 1) / arcN;
        const a0 = Math.PI * t0, a1 = Math.PI * t1;
        const u0 = -Math.cos(a0) * (half - 0.5), u1 = -Math.cos(a1) * (half - 0.5);
        const y0 = ph - 0.2 + Math.sin(a0) * 1.25, y1 = ph - 0.2 + Math.sin(a1) * 1.25;
        const mx = g.x + px * (u0 + u1) / 2, mz = g.z + pz * (u0 + u1) / 2;
        iron.box(mx, (y0 + y1) / 2 - 0.04, mz, Math.hypot(u1 - u0, y1 - y0) + 0.05, 0.08, 0.08, rot);
        if (i > 0) iron.box(g.x + px * u0, ph - 0.2, g.z + pz * u0, 0.04, y0 - ph + 0.2, 0.04, rot);
      }
      iron.color(C('#e9d9a0')); iron.box(g.x, ph + 0.72, g.z, 0.28, 0.4, 0.28, rot);
    }
    for (const b of [gb, iron]) { if (!b.count) continue; const m = new THREE.Mesh(b.geometry(), lambert); m.castShadow = true; m.receiveShadow = true; group.add(m); }
  }

  return { group, interactables, lamps };
}
