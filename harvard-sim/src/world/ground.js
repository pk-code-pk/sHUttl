import * as THREE from 'three';
import { GeoBuilder, ribbon, ribbonMesh, disc, triangulate } from './meshutil.js';
import { lineLength, pointAlong, ringArea, orientedBox } from '../shared/geom.js';

const LEVEL = {
  park: 0.015, wood: 0.02, grass: 0.03, cemetery: 0.03, garden: 0.035, parking: 0.04, playground: 0.045, sand: 0.045,
  construction: 0.04, track: 0.05, pitch: 0.055, flowerbed: 0.06, plaza: 0.01, pool: 0.07,
  service: 0.08, road: 0.095, marking: 0.115, path: 0.125, stripe: 0.14,
};
const FIXED = {
  parking: '#55575c', playground: '#c9a56a', sand: '#d8c698', construction: '#a38e6b', track: '#b4543b', plaza: '#a5a29b',
  pool: '#4fb1d8', service: '#4e5055', road: '#3d3f45', sidewalk: '#9e7566', footway: '#8f8d89', cycleway: '#7d807c',
  pedestrian: '#a09d97', steps: '#b3aea4', path: '#9a917f', stripe: '#e9e7e0', yellow: '#d9b23c',
  court: '#3c7b6c', hardcourt: '#7f8388', brickplaza: '#9a6452',
};

// Adds world-space variation to a ground material: `amount` of soft mottling, `blades` of fine
// streaking for lawns. Purely procedural, so it costs no textures.
export function grain(mat, amount = 0.16, blades = 0) {
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vGp;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvGp = position.xz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vGp;
      float gh(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
      float gn(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(gh(i), gh(i + vec2(1, 0)), f.x), mix(gh(i + vec2(0, 1)), gh(i + vec2(1, 1)), f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        float n = gn(vGp * 0.11) * 0.5 + gn(vGp * 0.47) * 0.32 + gn(vGp * 2.1) * 0.18;
        float fade = 1.0 - smoothstep(0.25, 1.4, fwidth(vGp.x) + fwidth(vGp.y));
        float b = (gn(vGp * vec2(7.0, 23.0)) - 0.5) * fade;
        diffuseColor.rgb *= 1.0 + (n - 0.5) * ${amount.toFixed(3)} * 2.0 + b * ${blades.toFixed(3)};
      }`);
  };
  mat.customProgramCacheKey = () => `grain-${amount}-${blades}`;
  return mat;
}

function flatMat(color, level, extra = {}) {
  return grain(new THREE.MeshLambertMaterial({ color, polygonOffset: true, polygonOffsetFactor: -level * 40, polygonOffsetUnits: -level * 80, ...extra }), 0.1);
}

export function buildGround(world, env, collider) {
  const group = new THREE.Group();
  group.name = 'ground';
  const { x0, z0, x1, z1 } = world.bounds;
  const add = (gb, mat, name) => {
    if (!gb.count) return null;
    const m = new THREE.Mesh(gb.geometry(), mat);
    m.receiveShadow = true; m.matrixAutoUpdate = false; m.name = name || '';
    group.add(m);
    return m;
  };

  // --- base ground with the river cut out
  {
    const pad = 4000;
    const outer = [[x0 - pad, z0 - pad], [x1 + pad, z0 - pad], [x1 + pad, z1 + pad], [x0 - pad, z1 + pad]];
    const gb = new GeoBuilder();
    gb.flat(outer, world.water.filter((w) => !w.pool).map((w) => w.ring), 0);
    const mat = grain(new THREE.MeshLambertMaterial({ color: env.S.ground }), 0.2, 0.22);
    env.seasonal.ground = mat;
    add(gb, mat, 'base');
  }

  // --- areas, one mesh per look
  {
    const byMat = new Map();
    const lines = new GeoBuilder();
    const get = (key) => { if (!byMat.has(key)) byMat.set(key, new GeoBuilder()); return byMat.get(key); };
    for (const a of world.areas) {
      let key = a.k;
      if (a.k === 'pitch') {
        if (/tennis/.test(a.sport)) key = 'court';
        else if (/basketball|skateboard|multi/.test(a.sport)) key = 'hardcourt';
      }
      if (a.k === 'cemetery') key = 'grass';
      if (a.k === 'plaza' && !/Yard|Theatre|Quad/.test(a.name) && Math.abs(ringArea(a.ring)) < 5000) key = 'brickplaza';
      const y = key === 'brickplaza' ? 0.066 : LEVEL[a.k] ?? 0.03;
      try { get(key).flat(a.ring, a.holes, y); } catch { /* degenerate polygon */ }
      if (a.k === 'pitch' || a.k === 'track') {
        const closed = a.ring.concat([a.ring[0]]);
        ribbonMesh(lines, closed, 0.09, y + 0.02, 0);
      }
    }
    for (const [key, gb] of byMat) {
      const seasonal = ['grass', 'park', 'garden', 'wood', 'pitch', 'flowerbed'].includes(key);
      const mat = flatMat(seasonal ? env.S[key] : FIXED[key] || '#999', key === 'brickplaza' ? 0.066 : LEVEL[key] ?? 0.05);
      if (seasonal) { env.seasonal[key] = mat; grain(mat, key === 'pitch' ? 0.08 : 0.2, key === 'pitch' ? 0.1 : 0.24); }
      add(gb, mat, `area-${key}`);
    }
    add(lines, flatMat(FIXED.stripe, 0.08), 'pitch-lines');
  }

  // --- roads
  {
    const road = new GeoBuilder(), service = new GeoBuilder(), yellow = new GeoBuilder(), white = new GeoBuilder();
    for (const r of world.roads) {
      const isService = r.k === 'service';
      ribbonMesh(isService ? service : road, r.p, r.w / 2, isService ? LEVEL.service : LEVEL.road, isService ? 5 : 8);
      if (r.major && r.w >= 8 && !r.oneway && !r.bridge) dashes(yellow, r.p, 0.09, 4, 0, LEVEL.marking, 3);
      else if (r.major && r.oneway && r.w >= 9.5) dashes(white, r.p, 0.07, 3, 6, LEVEL.marking, 3);
    }
    add(road, flatMat(FIXED.road, LEVEL.road), 'roads');
    add(service, flatMat(FIXED.service, LEVEL.service), 'service-roads');
    add(yellow, flatMat(FIXED.yellow, LEVEL.marking), 'centre-lines');
    add(white, flatMat(FIXED.stripe, LEVEL.marking), 'lane-lines');
  }

  // --- paths, sidewalks, crossings
  {
    const kinds = { sidewalk: new GeoBuilder(), footway: new GeoBuilder(), cycleway: new GeoBuilder(), pedestrian: new GeoBuilder(), steps: new GeoBuilder(), path: new GeoBuilder() };
    const stripes = new GeoBuilder();
    for (const p of world.paths) {
      if (p.k === 'crossing') {
        const len = lineLength(p.p);
        for (let d = 0.6; d < len - 0.3; d += 1.1) {
          const q = pointAlong(p.p, d);
          const hx = q[2] * 0.28, hz = q[3] * 0.28, wx = -q[3] * 1.5, wz = q[2] * 1.5, y = LEVEL.stripe;
          stripes.quad(q[0] - hx - wx, y, q[1] - hz - wz, q[0] + hx - wx, y, q[1] + hz - wz, q[0] + hx + wx, y, q[1] + hz + wz, q[0] - hx + wx, y, q[1] - hz + wz, true);
        }
        continue;
      }
      const gb = kinds[p.k] || kinds.footway;
      ribbonMesh(gb, p.p, p.w / 2, LEVEL.path + (p.k === 'sidewalk' ? 0 : 0.004), 6);
    }
    for (const [k, gb] of Object.entries(kinds)) add(gb, flatMat(FIXED[k], LEVEL.path), `paths-${k}`);
    add(stripes, flatMat(FIXED.stripe, LEVEL.stripe), 'crossings');
  }

  // --- river
  const water = buildWater(world, env);
  group.add(water.mesh);
  {
    const bank = new GeoBuilder();
    bank.rgb(1, 1, 1);
    for (const w of world.water) {
      if (w.pool) continue;
      const r = w.ring;
      for (let i = 0, n = r.length; i < n; i++) {
        const a = r[i], b = r[(i + 1) % n];
        if ((a[0] < x0 - 200 && b[0] < x0 - 200) || (a[1] > z1 + 200 && b[1] > z1 + 200)) continue;
        bank.quad(a[0], 0.01, a[1], b[0], 0.01, b[1], b[0], -1.6, b[1], a[0], -1.6, a[1]);
      }
    }
    const m = add(bank, new THREE.MeshLambertMaterial({ color: '#77705f', side: THREE.DoubleSide }), 'banks');
    if (m) m.receiveShadow = false;
    const pools = new GeoBuilder();
    for (const w of world.water) if (w.pool) pools.flat(w.ring, null, LEVEL.pool);
    add(pools, flatMat('#5d9fc0', LEVEL.pool), 'pools');
  }

  // --- bridge decks and piers
  {
    const stone = new GeoBuilder(), brick = new GeoBuilder(), wood = new GeoBuilder();
    const slab = (gb, ring, top, bottom) => {
      gb.flat(ring, null, top);
      const s = ringArea(ring) > 0 ? 1 : -1;
      for (let i = 0, n = ring.length; i < n; i++) {
        const a = ring[i], b = ring[(i + 1) % n];
        const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
        if (l < 0.05) continue;
        gb.wall(a[0], a[1], b[0], b[1], bottom, top, (dz / l) * s, (-dx / l) * s);
      }
    };
    for (const d of world.decks) {
      const gb = d.pier ? wood : /Weeks|Anderson/.test(d.name) ? brick : stone;
      slab(gb, d.ring, d.pier ? 0.05 : 0.07, d.pier ? -0.9 : -1.2);
      if (d.pier) continue;
      // parapets on the two long sides (the ends stay open for the road)
      const o = orientedBox(d.ring); if (!o) continue;
      for (let i = 0, n = d.ring.length; i < n; i++) {
        const a = d.ring[i], b = d.ring[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz);
        if (l < 3 || Math.abs((dx * o.ux + dz * o.uz) / l) < 0.8) continue;
        const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
        // only where the edge really is over water or at the bank, not across the roadway
        const inx = o.cx - mx, inz = o.cz - mz, il = Math.hypot(inx, inz) || 1, rot = Math.atan2(-dz, dx);
        const px = mx + (inx / il) * 0.3, pz = mz + (inz / il) * 0.3;
        gb.box(px, 0.07, pz, l, 0.95, 0.42, rot);
        stone.box(px, 1.02, pz, l + 0.1, 0.14, 0.56, rot);
        const posts = Math.max(1, Math.round(l / 9));
        for (let k = 0; k <= posts; k++) stone.box(a[0] + (dx * k) / posts + (inx / il) * 0.3, 0.07, a[1] + (dz * k) / posts + (inz / il) * 0.3, 0.7, 1.35, 0.7, rot);
        collider.addSeg(a[0], a[1], b[0], b[1], 1.1, 0);
      }
    }
    for (const b of world.bridgeLines) {
      const left = [], right = [];
      ribbon(b.p, b.w / 2, (lx, lz, rx, rz) => { left.push([lx, lz]); right.push([rx, rz]); });
      const ring = left.concat(right.reverse());
      if (ring.length >= 3) slab(b.pier ? wood : stone, ring, b.pier ? 0.05 : 0.065, b.pier ? -0.9 : -1.2);
    }
    for (const [gb, col] of [[stone, '#8f887b'], [brick, '#8c4c3c'], [wood, '#8a7054']]) {
      const m = add(gb, new THREE.MeshLambertMaterial({ color: col }), 'decks');
      if (m) m.castShadow = true;
    }
  }

  // --- fences, walls, hedges
  {
    const iron = new GeoBuilder(), wall = new GeoBuilder(), hedge = new GeoBuilder();
    for (const b of world.barriers) {
      const len = lineLength(b.p);
      if (len < 0.8) continue;
      if (b.k === 'fence') {
        for (let i = 1; i < b.p.length; i++) {
          const a = b.p[i - 1], c = b.p[i];
          const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
          if (l < 0.1) continue;
          const rot = Math.atan2(-dz, dx), mx = (a[0] + c[0]) / 2, mz = (a[1] + c[1]) / 2;
          iron.box(mx, 1.45, mz, l, 0.07, 0.06, rot);
          iron.box(mx, 0.35, mz, l, 0.06, 0.05, rot);
          const posts = Math.max(1, Math.round(l / 2.6));
          for (let k = 0; k <= posts; k++) iron.box(a[0] + (dx * k) / posts, 0, a[1] + (dz * k) / posts, 0.09, 1.65, 0.09, rot);
          const bars = Math.round(l / 0.42);
          const ex = (dx / l) * 0.02, ez = (dz / l) * 0.02;
          for (let k = 1; k < bars; k++) {
            const px = a[0] + (dx * k) / bars, pz = a[1] + (dz * k) / bars;
            iron.quad(px - ex, 0.35, pz - ez, px + ex, 0.35, pz + ez, px + ex, 1.58, pz + ez, px - ex, 1.58, pz - ez);
          }
        }
        collider.addLine(b.p, 1.6);
      } else {
        const gb = b.k === 'hedge' ? hedge : wall;
        const h = b.k === 'hedge' ? 1.15 : 1.25, t = b.k === 'hedge' ? 0.9 : 0.4;
        for (let i = 1; i < b.p.length; i++) {
          const a = b.p[i - 1], c = b.p[i];
          const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
          if (l < 0.1) continue;
          gb.box((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2, l + t * 0.5, h, t, Math.atan2(-dz, dx));
        }
        collider.addLine(b.p, h);
      }
    }
    for (const [gb, col] of [[iron, '#22242a'], [wall, '#8a5142'], [hedge, '#40683c']]) {
      const m = add(gb, new THREE.MeshLambertMaterial({ color: col, side: gb === iron ? THREE.DoubleSide : THREE.FrontSide }), 'barriers');
      if (m) m.castShadow = true;
    }
  }

  return { group, water };
}

function dashes(gb, line, halfW, on, off, y, inset = 0) {
  const len = lineLength(line);
  if (off === 0) {
    if (len < inset * 2 + 2) return;
    const pts = [];
    for (let d = inset; d <= len - inset; d += 4) pts.push(pointAlong(line, d));
    pts.push(pointAlong(line, len - inset));
    for (const side of [-0.14, 0.14]) {
      ribbonMesh(gb, pts.map((q) => [q[0] - q[3] * side, q[1] + q[2] * side]), halfW * 0.6, y, 0);
    }
    return;
  }
  for (let d = inset; d + on < len - inset; d += on + off) {
    const a = pointAlong(line, d), b = pointAlong(line, d + on);
    ribbonMesh(gb, [[a[0], a[1]], [b[0], b[1]]], halfW, y, 0);
  }
}

function buildWater(world, env) {
  const gb = new GeoBuilder();
  for (const w of world.water) if (!w.pool) gb.flat(w.ring, null, -0.55);
  const uniforms = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {
    uDeep: { value: new THREE.Color('#24506b') }, uShallow: { value: new THREE.Color('#3f7f96') }, uSky: { value: new THREE.Color('#cfe4f6') },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color('#fff') }, uIce: { value: 0 },
  }]);
  uniforms.uTime = env.uniforms.uTime;
  const mat = new THREE.ShaderMaterial({
    uniforms, fog: true,
    vertexShader: `
      varying vec3 vWorld;
      #include <fog_pars_vertex>
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorld = wp.xyz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      varying vec3 vWorld; uniform float uTime, uIce; uniform vec3 uDeep, uShallow, uSky, uSunDir, uSunColor;
      #include <fog_pars_fragment>
      void main() {
        vec2 p = vWorld.xz;
        float t = uTime;
        vec2 g = vec2(0.0);
        g += vec2(0.35, 0.10) * cos(p.x * 0.35 + p.y * 0.10 + t * 1.1) * 0.5;
        g += vec2(-0.12, 0.42) * cos(-p.x * 0.12 + p.y * 0.42 - t * 0.9) * 0.5;
        g += vec2(0.9, 0.7) * cos(p.x * 0.9 + p.y * 0.7 + t * 1.8) * 0.16;
        g += vec2(-1.7, 1.3) * cos(-p.x * 1.7 + p.y * 1.3 + t * 2.4) * 0.07;
        vec3 n = normalize(vec3(-g.x * 0.5, 1.0, -g.y * 0.5));
        vec3 v = normalize(cameraPosition - vWorld);
        float fres = pow(1.0 - max(dot(n, v), 0.0), 3.0);
        vec3 col = mix(uDeep, uShallow, 0.5 + 0.5 * n.x);
        col = mix(col, uSky, clamp(fres * 0.9 + 0.08, 0.0, 1.0));
        vec3 r = reflect(-normalize(uSunDir), n);
        col += uSunColor * pow(max(dot(r, v), 0.0), 90.0) * 0.9;
        col = mix(col, vec3(0.82, 0.88, 0.93) + 0.04 * n.x, uIce);
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const mesh = new THREE.Mesh(gb.geometry(), mat);
  mesh.name = 'river'; mesh.matrixAutoUpdate = false;
  env.listeners.push((e) => {
    const night = e.T.night;
    uniforms.uSky.value.set(e.T.skyHorizon).multiplyScalar(night > 0.5 ? 0.9 : 1);
    uniforms.uDeep.value.set(night > 0.5 ? '#0a1626' : '#24506b');
    uniforms.uShallow.value.set(night > 0.5 ? '#12263c' : '#3f7f96');
    uniforms.uSunDir.value.copy(e.sunDir); uniforms.uSunColor.value.set(e.T.sunColor).multiplyScalar(night > 0.5 ? 0.5 : 1);
    uniforms.uIce.value = e.S.snow ? 0.55 : 0;
  });
  return { mesh, uniforms };
}
