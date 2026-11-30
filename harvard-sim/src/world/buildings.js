import * as THREE from 'three';
import { FBuf, triangulate, GeoBuilder } from './meshutil.js';
import { hash01, ringArea } from '../shared/geom.js';
import { obbOf } from './data.js';

const C = (hex) => new THREE.Color(hex);
const pal = (list) => list.map(C);

const PAL = {
  uni: pal(['#a05c48', '#a8644e', '#99573f', '#ab6b54', '#9d5f4b', '#a36047']),
  res: pal(['#e9e1d0', '#d8c7a6', '#c8d0c2', '#b6c2ce', '#f1eee6', '#9b3f35', '#7f8c6c', '#e2cf8e', '#8993a0', '#756659', '#c9bba3', '#dfd6c6', '#a9b5a2']),
  apt: pal(['#a9644c', '#b37458', '#bf9373', '#cdbda2', '#9d5a46', '#d4c7b1', '#ad5f49']),
  com: pal(['#c8beae', '#b6a38d', '#a5513d', '#d5cfc3', '#96918a', '#bfae98', '#8d4a3a']),
  church: pal(['#b3a999', '#9d9082', '#a55b46', '#c2b8a8']),
  civic: pal(['#b8ad9b', '#a35a44', '#c8c0b1', '#93503f']),
  ind: pal(['#a9a59c', '#8f8c86', '#bdb5a6']),
  garage: pal(['#b9b3a7', '#9c968b', '#d0c8b8', '#8d877d']),
  parking: pal(['#b5b0a6']),
  boat: pal(['#b9a488', '#7b3b32']),
  roof: pal(['#8f959b']),
};
const ROOF_FLAT = pal(['#5f6166', '#6b6a68', '#57595e', '#72706c']);
const ROOF_PITCH = pal(['#4a4b50', '#5b4a41', '#3f4651', '#6a5a4f', '#51545a', '#44403d']);
const ROOF_SLATE = C('#474c55');
const ROOF_COPPER = C('#6f9c8b');

// Buildings that are not red brick.
const NAMED = {
  'University Hall': '#d9d5ca', 'Harvard Science Center': '#cbc4b6', 'Smith Campus Center': '#c2bbad', 'William James Hall': '#dcd8ce',
  'Mather House': '#b8b0a2', 'Mather House Tower': '#bcb4a6', 'Leverett F Tower': '#cdc5b6', 'Leverett G Tower': '#cdc5b6',
  'Peabody Terrace': '#c9c2b4', 'Carpenter Center': '#c6c0b3', 'Gund Hall': '#c0b9ab', 'Science and Engineering Complex': '#c3c9ce',
  'Northwest Building': '#aebbc2', 'Widener Library': '#b0705a', 'Memorial Hall': '#94412f', 'Memorial Hall Tower': '#94412f',
  'Annenberg Hall': '#94412f', 'Sever Hall': '#9c4634', 'Austin Hall': '#b38a63', 'Langdell Hall': '#d1cbbd',
  'Littauer Center': '#d5d0c4', 'Holyoke Center': '#c2bbad', 'New Quincy': '#b9b0a0', 'Currier House': '#9a6a55',
  'Harvard Art Museums': '#a85a45', 'Tata Hall': '#c8c2b3', 'Klarman Hall': '#cfd3d6', 'One Western Avenue': '#b7ada0',
  'Blodgett Pool': '#b0a898', 'Bright-Landry Hockey Center': '#b3ab9c', 'Gordon Indoor Track': '#b5ad9e', 'Hilles Library': '#c9c1b2',
  'Harvard Innovation Lab, Batten Hall': '#9f5a45', 'Swartz Hall': '#a79f93', 'Holden Chapel': '#a8553e', 'Memorial Church': '#a8563f',
  'Weld Boathouse': '#c2ad8e', 'Newell Boat House': '#7b3b32', 'Cambridge Public Library': '#b89a7a', 'Wasserstein Hall': '#cfc6b4',
  'Hauser Hall': '#a45a45', 'Pound Hall': '#b9b1a3', 'Larsen Hall': '#9a5946', 'Gutman Library': '#b7afa1', 'DoubleTree': '#b9a995',
  'Biological Laboratories': '#a85a45', 'Harvard Lampoon Building': '#a25340', 'Loeb Drama Center': '#b9b1a3', 'Canaday Hall AB': '#9a5340',
  'Canaday Hall CD': '#9a5340', 'Canaday Hall EFG': '#9a5340', 'Harvard Coop': '#a5553f', 'Baker Library | Bloomberg Center': '#a8553f',
};
const COPPER_ROOFS = new Set(['Austin Hall']);

function parseColour(s) {
  if (!s) return null;
  s = s.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(s) || s in THREE.Color.NAMES) return new THREE.Color(s);
  return null;
}

function pickWall(b) {
  if (NAMED[b.name]) return C(NAMED[b.name]);
  const tagged = parseColour(b.col);
  if (tagged) return tagged;
  const h = hash01(b.i * 7 + 3);
  let cat = b.cat;
  if (b.hv && cat !== 'garage' && cat !== 'parking' && cat !== 'roof' && cat !== 'boat') cat = 'uni';
  const list = PAL[cat] || PAL.com;
  const c = list[Math.floor(h * list.length) % list.length].clone();
  const v = 0.92 + hash01(b.i * 13 + 1) * 0.16;
  return c.multiplyScalar(v);
}

function pickRoof(b, pitched) {
  if (COPPER_ROOFS.has(b.name)) return ROOF_COPPER;
  const tagged = parseColour(b.rc);
  if (tagged) return tagged;
  if (b.hv && pitched) return ROOF_SLATE;
  const list = pitched ? ROOF_PITCH : ROOF_FLAT;
  return list[Math.floor(hash01(b.i * 5 + 11) * list.length) % list.length];
}

class BBuf {
  constructor() { this.pos = new FBuf(); this.nor = new FBuf(); this.col = new FBuf(); this.info = new FBuf(); this.dim = new FBuf(); }
  v(x, y, z, nx, ny, nz, c, u, v, seed, kind, len, H) {
    this.pos.p3(x, y, z); this.nor.p3(nx, ny, nz); this.col.p3(c.r, c.g, c.b); this.info.p4(u, v, seed, kind); this.dim.p2(len, H);
  }
  wall(ax, az, bx, bz, y0, y1, nx, nz, c, seed, kind) {
    const dx = bx - ax, dz = bz - az;
    if (-dz * nx + dx * nz < 0) { let t = ax; ax = bx; bx = t; t = az; az = bz; bz = t; }
    const len = Math.hypot(dx, dz), H = y1 - y0;
    this.v(ax, y0, az, nx, 0, nz, c, 0, 0, seed, kind, len, H); this.v(bx, y0, bz, nx, 0, nz, c, len, 0, seed, kind, len, H); this.v(bx, y1, bz, nx, 0, nz, c, len, H, seed, kind, len, H);
    this.v(ax, y0, az, nx, 0, nz, c, 0, 0, seed, kind, len, H); this.v(bx, y1, bz, nx, 0, nz, c, len, H, seed, kind, len, H); this.v(ax, y1, az, nx, 0, nz, c, 0, H, seed, kind, len, H);
  }
  // Triangle of arbitrary 3D points [x,y,z]; `out` is a direction the normal should agree with.
  tri(p, q, r, c, seed, kind, ox = 0, oy = 1, oz = 0) {
    let nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]);
    let ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
    let nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (nx * ox + ny * oy + nz * oz < 0) { const t = q; q = r; r = t; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    this.v(p[0], p[1], p[2], nx, ny, nz, c, 0, 0, seed, kind, 0, 0);
    this.v(q[0], q[1], q[2], nx, ny, nz, c, 0, 0, seed, kind, 0, 0);
    this.v(r[0], r[1], r[2], nx, ny, nz, c, 0, 0, seed, kind, 0, 0);
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.out(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.out(), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.out(), 3));
    g.setAttribute('aInfo', new THREE.BufferAttribute(this.info.out(), 4));
    g.setAttribute('aDim', new THREE.BufferAttribute(this.dim.out(), 2));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

function clipHalf(ring, cx, cz, nx, nz, sign) {
  const out = [];
  for (let i = 0, n = ring.length; i < n; i++) {
    const a = ring[i], b = ring[(i + 1) % n];
    const da = ((a[0] - cx) * nx + (a[1] - cz) * nz) * sign, db = ((b[0] - cx) * nx + (b[1] - cz) * nz) * sign;
    if (da >= 0) out.push(a);
    if ((da > 0 && db < 0) || (da < 0 && db > 0)) {
      const t = da / (da - db);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
    }
  }
  return out;
}

const PITCHED = new Set(['gabled', 'hipped', 'mansard', 'gambrel', 'quadruple_saltbox', 'double_saltbox', 'saltbox', 'half-hipped', 'skillion', 'many', 'pyramidal', 'side_hipped']);

function emitBuilding(B, b) {
  const wallC = pickWall(b);
  const seed = Math.floor(hash01(b.i * 31 + 7) * 60);
  const blank = b.cat === 'garage' || b.cat === 'roof' || b.cat === 'parking' || b.h - b.minH < 2.6;
  const wkind = blank ? 2 : 0;
  const y0 = b.minH, y1 = b.h;
  const rings = [b.ring, ...b.holes];
  for (let ri = 0; ri < rings.length; ri++) {
    const ring = rings[ri];
    const s = ringArea(ring) > 0 ? 1 : -1;
    const flip = ri === 0 ? s : -s;
    for (let i = 0, n = ring.length; i < n; i++) {
      const a = ring[i], c = ring[(i + 1) % n];
      const dx = c[0] - a[0], dz = c[1] - a[1], l = Math.hypot(dx, dz);
      if (l < 0.02) continue;
      B.wall(a[0], a[1], c[0], c[1], y0, y1, (dz / l) * flip, (-dx / l) * flip, wallC, seed, wkind);
    }
  }

  const obb = PITCHED.has(b.roof) && !b.holes.length && b.minH === 0 ? obbOf(b) : null;
  let rise = null;
  if (obb && obb.hw > 1.2 && obb.hw < 14) {
    const roofC = pickRoof(b, true);
    const { cx, cz, ux, uz, hl, hw } = obb;
    const nx = -uz, nz = ux;
    const fill = b.area / (4 * hl * hw);
    if (b.roof === 'pyramidal' || (b.roof === 'hipped' && fill > 0.8)) {
      const rh = b.roofH || Math.min(5, Math.max(1.5, hw * (b.roof === 'pyramidal' ? 1.1 : 0.62)));
      const e = 0.25; // eave overhang
      const corner = (sa, sb) => [cx + ux * (hl + e) * sa + nx * (hw + e) * sb, y1, cz + uz * (hl + e) * sa + nz * (hw + e) * sb];
      const r = Math.max(0, hl - hw);
      const R0 = [cx - ux * r, y1 + rh, cz - uz * r], R1 = [cx + ux * r, y1 + rh, cz + uz * r];
      const c00 = corner(-1, -1), c10 = corner(1, -1), c11 = corner(1, 1), c01 = corner(-1, 1);
      B.tri(c00, c10, R1, roofC, seed, 1); B.tri(c00, R1, R0, roofC, seed, 1);
      B.tri(c11, c01, R0, roofC, seed, 1); B.tri(c11, R0, R1, roofC, seed, 1);
      B.tri(c01, c00, R0, roofC, seed, 1); B.tri(c10, c11, R1, roofC, seed, 1);
      rise = (x, z) => rh * Math.max(0, Math.min(1 - Math.abs((x - cx) * nx + (z - cz) * nz) / hw, (hl - Math.abs((x - cx) * ux + (z - cz) * uz)) / hw));
    } else {
      const rh = b.roofH || Math.min(5.5, Math.max(1.6, hw * 0.72));
      rise = (x, z) => rh * Math.max(0, 1 - Math.abs((x - cx) * nx + (z - cz) * nz) / hw);
      const s = ringArea(b.ring) > 0 ? 1 : -1;
      for (const sign of [1, -1]) {
        const half = clipHalf(b.ring, cx, cz, nx, nz, sign);
        if (half.length < 3) continue;
        const { pts, idx } = triangulate(half, null);
        for (let i = 0; i < idx.length; i += 3) {
          const p = pts[idx[i]], q = pts[idx[i + 1]], r = pts[idx[i + 2]];
          B.tri([p[0], y1 + rise(p[0], p[1]), p[1]], [q[0], y1 + rise(q[0], q[1]), q[1]], [r[0], y1 + rise(r[0], r[1]), r[1]], roofC, seed, 1);
        }
        for (let i = 0, n = half.length; i < n; i++) {
          const p = half[i], q = half[(i + 1) % n];
          const rp = rise(p[0], p[1]), rq = rise(q[0], q[1]);
          if (rp < 0.03 && rq < 0.03) continue;
          const dp = Math.abs((p[0] - cx) * nx + (p[1] - cz) * nz), dq = Math.abs((q[0] - cx) * nx + (q[1] - cz) * nz);
          if (dp < 0.02 && dq < 0.02) continue; // the cut along the ridge
          const dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1;
          const ox = (dz / l) * s, oz = (-dx / l) * s;
          const P0 = [p[0], y1, p[1]], Q0 = [q[0], y1, q[1]], Q1 = [q[0], y1 + rq, q[1]], P1 = [p[0], y1 + rp, p[1]];
          B.tri(P0, Q0, Q1, wallC, seed, 2, ox, 0, oz);
          B.tri(P0, Q1, P1, wallC, seed, 2, ox, 0, oz);
        }
      }
    }
  } else {
    const roofC = b.cat === 'roof' ? wallC : pickRoof(b, false);
    const { pts, idx } = triangulate(b.ring, b.holes);
    for (let i = 0; i < idx.length; i += 3) {
      const p = pts[idx[i]], q = pts[idx[i + 1]], r = pts[idx[i + 2]];
      B.tri([p[0], y1, p[1]], [q[0], y1, q[1]], [r[0], y1, r[1]], roofC, seed, 1);
    }
    if (b.minH > 0) {
      for (let i = 0; i < idx.length; i += 3) {
        const p = pts[idx[i]], q = pts[idx[i + 1]], r = pts[idx[i + 2]];
        B.tri([p[0], y0, p[1]], [q[0], y0, q[1]], [r[0], y0, r[1]], wallC, seed, 2, 0, -1, 0);
      }
    }
  }
  b.wallColor = wallC;
  b.top = rise ? (x, z) => b.h + rise(x, z) : () => b.h;
}

export function makeBuildingMaterial(env) {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uNight = env.uniforms.uNight;
    sh.uniforms.uSnow = env.uniforms.uSnow;
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aInfo; attribute vec2 aDim; varying vec4 vInfo; varying vec2 vDim; varying float vUp;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInfo = aInfo; vDim = aDim; vUp = normal.y;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vInfo; varying vec2 vDim; varying float vUp; uniform float uNight; uniform float uSnow;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float litWin = 0.0;
        if (vInfo.w < 0.5) {
          float nx = max(1.0, floor(vDim.x / 2.9 + 0.5));
          float ny = max(1.0, floor(vDim.y / 3.5 + 0.5));
          vec2 cell = vec2(vInfo.x / max(vDim.x, 0.01) * nx, vInfo.y / max(vDim.y, 0.01) * ny);
          vec2 id = floor(cell), f = fract(cell);
          vec2 fw = fwidth(cell) * 0.75;
          vec2 lo = vec2(0.27, 0.22), hi = vec2(0.73, 0.76);
          vec2 a = smoothstep(lo - fw, lo + fw, f) * (1.0 - smoothstep(hi - fw, hi + fw, f));
          float win = a.x * a.y;
          vec2 lo2 = lo - vec2(0.07, 0.045), hi2 = hi + vec2(0.07, 0.045);
          vec2 t2 = smoothstep(lo2 - fw, lo2 + fw, f) * (1.0 - smoothstep(hi2 - fw, hi2 + fw, f));
          float fade = (1.0 - smoothstep(0.3, 0.75, max(fw.x, fw.y))) * step(2.3, vDim.x);
          float trim = (t2.x * t2.y - win) * fade;
          win *= fade;
          vec2 hid = mod(id + floor(vInfo.z + 0.5) * vec2(7.0, 13.0), 251.0);
          float h = fract(sin(dot(hid, vec2(12.9898, 78.233))) * 43758.5453);
          // mullions
          vec2 m = abs(f - vec2(0.5, 0.49));
          float bars = (1.0 - smoothstep(0.012, 0.012 + fw.x, m.x)) + (1.0 - smoothstep(0.012, 0.012 + fw.y, m.y));
          vec3 glass = mix(vec3(0.045, 0.07, 0.11), vec3(0.16, 0.25, 0.36), 0.25 + 0.5 * h + 0.3 * (f.y - 0.5));
          vec3 trimC = mix(vec3(0.86, 0.84, 0.78), diffuseColor.rgb * 1.35 + 0.05, 0.25);
          diffuseColor.rgb = mix(diffuseColor.rgb, trimC, trim * 0.9);
          diffuseColor.rgb = mix(diffuseColor.rgb, glass, win);
          diffuseColor.rgb = mix(diffuseColor.rgb, trimC, win * clamp(bars, 0.0, 1.0) * 0.8 * fade);
          litWin = win * step(1.0 - uNight * 0.5, h) * (1.0 - clamp(bars, 0.0, 1.0) * 0.6);
          float top = smoothstep(vDim.y - 0.7, vDim.y - 0.6, vInfo.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + 0.06, top * (1.0 - win));
          diffuseColor.rgb *= 1.0 - 0.22 * (1.0 - smoothstep(0.45, 0.55, vInfo.y));
        } else if (vInfo.w < 1.5) {
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.9, 0.93, 0.97), uSnow * smoothstep(0.2, 0.5, vUp) * 0.92);
        }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0, 0.72, 0.36) * litWin * (0.75 + 0.35 * fract(floor(vInfo.z + 0.5) * 0.37));');
  };
  return mat;
}

const CHUNK = 340;

// Builds all building meshes, registers their walls and roofs with the collider.
export function buildBuildings(world, env, collider) {
  const chunks = new Map();
  const { x0, z0 } = world.bounds;
  for (const b of world.buildings) {
    if (b.skip) continue;
    const key = `${Math.floor((b.cx - x0) / CHUNK)},${Math.floor((b.cz - z0) / CHUNK)}`;
    let B = chunks.get(key);
    if (!B) chunks.set(key, (B = new BBuf()));
    emitBuilding(B, b);
    if (b.cat === 'roof') continue;
    if (b.minH < 2.4) {
      collider.currentOwner = b.i;
      collider.addRing(b.ring, b.h, b.minH);
      for (const h of b.holes) collider.addRing(h, b.h, b.minH);
      collider.currentOwner = -1;
    }
    if (b.minH === 0) collider.addSolid(b);
  }
  const mat = makeBuildingMaterial(env);
  const group = new THREE.Group();
  group.name = 'buildings';
  for (const B of chunks.values()) {
    const mesh = new THREE.Mesh(B.geometry(), mat);
    mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    group.add(mesh);
  }
  return { group, material: mat };
}

// Dark recessed doorways where paths pass through buildings.
export function buildPassages(openings) {
  const gb = new GeoBuilder();
  for (const o of openings) {
    const h = Math.min(3.1, o.top - 0.5), w = Math.min(3.4, o.hw * 2 - 0.3), rot = Math.atan2(-o.dz, o.dx);
    if (h < 1.8) continue;
    gb.rgb(0.62, 0.58, 0.5); gb.box(o.x, 0.02, o.z, w + 0.5, h + 0.25, 0.36, rot);
    gb.rgb(0.05, 0.04, 0.035); gb.box(o.x, 0.02, o.z, w, h, 0.5, rot);
  }
  const m = new THREE.Mesh(gb.geometry(), new THREE.MeshBasicMaterial({ vertexColors: true }));
  m.name = 'passages';
  return m;
}
