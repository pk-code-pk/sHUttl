import * as THREE from 'three';
import { FBuf, triangulate, GeoBuilder } from './meshutil.js';
import { hash01, ringArea, simplifyRing } from '../shared/geom.js';
import { obbOf } from './data.js';

const C = (hex) => new THREE.Color(hex);
const pal = (list) => list.map(C);

const PAL = {
  uni: pal(['#95513f', '#9c5946', '#8c4b3b', '#9f604d', '#925544', '#985542']),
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
  'University Hall': '#e4e1d8', 'Harvard Science Center': '#c4b8a4', 'Smith Campus Center': '#c2bbad', 'William James Hall': '#dcd8ce',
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
const COPPER_ROOFS = new Set([]);

function parseColour(s) {
  if (!s) return null;
  s = s.trim().toLowerCase();
  if (!(/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(s) || s in THREE.Color.NAMES)) return null;
  const c = new THREE.Color(s);
  // a roof or wall tagged plain black renders as a hole in the world; keep it charcoal
  if (c.r + c.g + c.b < 0.06) c.set('#33353a');
  return c;
}

function pickWall(b) {
  if (NAMED[b.name]) return C(NAMED[b.name]);
  const tagged = parseColour(b.col);
  if (tagged) return tagged;
  const id = b.ci ?? b.i, h = hash01(id * 7 + 3);
  let cat = b.cat;
  if (b.hv && cat !== 'garage' && cat !== 'parking' && cat !== 'roof' && cat !== 'boat') cat = 'uni';
  const list = PAL[cat] || PAL.com;
  const c = list[Math.floor(h * list.length) % list.length].clone();
  const v = 0.92 + hash01(id * 13 + 1) * 0.16;
  return c.multiplyScalar(v);
}

// Roofs that are famously not grey slate.
const ROOF_NAMED = { 'Sever Hall': '#8f4435', 'Weld Boathouse': '#a5533e', 'Newell Boat House': '#5d3a36', 'Austin Hall': '#7a4a3c', 'Harvard Lampoon Building': '#5b4a41' };

function pickRoof(b, pitched) {
  if (ROOF_NAMED[b.name]) return C(ROOF_NAMED[b.name]);
  if (COPPER_ROOFS.has(b.name)) return ROOF_COPPER;
  const tagged = parseColour(b.rc);
  if (tagged) return tagged;
  if (b.hv && pitched) return ROOF_SLATE;
  const list = pitched ? ROOF_PITCH : ROOF_FLAT;
  return list[Math.floor(hash01((b.ci ?? b.i) * 5 + 11) * list.length) % list.length];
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
  // style >= 0 marks a pitched roof face: v carries the height above `base` (the eaves).
  tri(p, q, r, c, seed, kind, ox = 0, oy = 1, oz = 0, style = -1, base = 0) {
    let nx = (q[1] - p[1]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[1] - p[1]);
    let ny = (q[2] - p[2]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[2] - p[2]);
    let nz = (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
    if (nx * ox + ny * oy + nz * oz < 0) { const t = q; q = r; r = t; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    const f = style >= 0 ? 1 : 0, st = Math.max(0, style);
    // slope length rather than height, so courses keep their spacing on shallow roofs
    const k = style >= 0 ? 1 / Math.max(0.25, Math.sqrt(1 - ny * ny)) : 0;
    this.v(p[0], p[1], p[2], nx, ny, nz, c, 0, (p[1] - base) * k, seed, kind, f, st);
    this.v(q[0], q[1], q[2], nx, ny, nz, c, 0, (q[1] - base) * k, seed, kind, f, st);
    this.v(r[0], r[1], r[2], nx, ny, nz, c, 0, (r[1] - base) * k, seed, kind, f, st);
  }
  // Upright box (chimneys, parapets). kind 2 = plain masonry.
  box(x, z, y0, y1, sx, sz, rot, c, seed) {
    const co = Math.cos(rot), si = Math.sin(rot), hx = sx / 2, hz = sz / 2;
    const P = (lx, lz) => [x + lx * co + lz * si, z - lx * si + lz * co];
    const q = [P(-hx, -hz), P(hx, -hz), P(hx, hz), P(-hx, hz)];
    for (let i = 0; i < 4; i++) {
      const a = q[i], b = q[(i + 1) % 4], mx = (a[0] + b[0]) / 2 - x, mz = (a[1] + b[1]) / 2 - z, l = Math.hypot(mx, mz) || 1;
      this.wall(a[0], a[1], b[0], b[1], y0, y1, mx / l, mz / l, c, seed, 2);
    }
    this.tri([q[0][0], y1, q[0][1]], [q[1][0], y1, q[1][1]], [q[2][0], y1, q[2][1]], c, seed, 2);
    this.tri([q[0][0], y1, q[0][1]], [q[2][0], y1, q[2][1]], [q[3][0], y1, q[3][1]], c, seed, 2);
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

// Harvard buildings that really do have flat roofs (modern, or built that way).
const FLAT = new Set(['Harvard Science Center', 'Smith Campus Center', 'William James Hall', 'Mather House', 'Mather House Tower', 'Leverett F Tower', 'Leverett G Tower',
  'Peabody Terrace', 'Carpenter Center', 'Gund Hall', 'Science and Engineering Complex', 'Northwest Building', 'New Quincy', 'Currier House', 'Tata Hall', 'Klarman Hall',
  'One Western Avenue', 'Blodgett Pool', 'Bright-Landry Hockey Center', 'Gordon Indoor Track', 'Hilles Library', 'Harvard Innovation Lab, Batten Hall', 'Lamont Library',
  'Widener Library', 'Harvard Art Museums', 'Canaday Hall AB', 'Canaday Hall CD', 'Canaday Hall EFG', 'Loeb Drama Center', 'Pound Hall', 'Gutman Library', 'Larsen Hall',
  'DoubleTree', 'Wasserstein Hall', 'Langdell Hall', 'Hauser Hall', 'Biological Laboratories', 'Maxwell-Dworkin Building', 'Malkin Athletic Center', 'Harvard Coop',
  'Lavietes Basketball Pavillion', 'Murr Center', 'Shad Hall', 'CGIS North Knafel Building', 'CGIS South Building', 'Pusey Library', 'Houghton Library', 'Littauer Center',
  'Taubman Building', 'Belfer Building', 'Rubenstein Building', 'Wexner Building', 'Spangler Center', 'Mallinckrodt Hall', 'Conant Chemistry Lab', 'Converse Chemistry Lab',
  'Engineering Sciences Lab', 'Laboratory for Integrated Science and Engineering', 'Sherman Fairchild Biochemistry Building', 'Museum of Comparative Zoology Laboratories',
  'Harvard Square Parking Garage', 'Broadway Garage', 'Soldiers Field Park Garage', 'Holyoke Center', 'Memorial Hall Tower']);
const STEEP_BANDED = new Set(['Memorial Hall', 'Annenberg Hall']);

// Move every corner of a ring `w` metres towards (toSolid = -1 for an outline, 1 for a courtyard) the building.
function insetRing(ring, w, toSolid) {
  const n = ring.length, s = (ringArea(ring) > 0 ? 1 : -1) * toSolid, out = [];
  for (let i = 0; i < n; i++) {
    const a = ring[(i + n - 1) % n], c = ring[i], d = ring[(i + 1) % n];
    let d0x = c[0] - a[0], d0z = c[1] - a[1], d1x = d[0] - c[0], d1z = d[1] - c[1];
    const l0 = Math.hypot(d0x, d0z) || 1, l1 = Math.hypot(d1x, d1z) || 1;
    d0x /= l0; d0z /= l0; d1x /= l1; d1z /= l1;
    const n0x = -d0z * s, n0z = d0x * s, n1x = -d1z * s, n1z = d1x * s; // inward normals
    let mx = n0x + n1x, mz = n0z + n1z; const ml = Math.hypot(mx, mz);
    if (ml < 1e-4) { mx = n0x; mz = n0z; } else { mx /= ml; mz /= ml; }
    const k = Math.min(2.2, 1 / Math.max(0.3, mx * n0x + mz * n0z));
    out.push([c[0] + mx * w * k, c[1] + mz * w * k]);
  }
  return out;
}
// True when no two edges of the rings cross: only then can the deck be triangulated cleanly.
function ringsAreSimple(rings) {
  const segs = [];
  rings.forEach((r, ri) => { for (let i = 0; i < r.length; i++) segs.push([r[i], r[(i + 1) % r.length], ri, i, r.length]); });
  const side = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
    const [a, b, ri, ii, n] = segs[i], [c, d, rj, jj] = segs[j];
    if (ri === rj && (jj === ii + 1 || (ii === 0 && jj === n - 1))) continue;   // neighbours share a corner
    if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) || Math.max(a[1], b[1]) < Math.min(c[1], d[1]) || Math.max(c[1], d[1]) < Math.min(a[1], b[1])) continue;
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return false;
  }
  return true;
}
// The roof line and the widest sloped edge (up to `w`) whose inner deck does not fold over itself.
// Outlines full of small jogs (bays, chimney breasts) are smoothed first: a roof does not follow those.
function skirtFit(b, w) {
  for (const tol of [0, 0.6, 1.2, 2]) {
    const ring = tol ? simplifyRing(b.ring, tol) : b.ring, holes = tol ? b.holes.map((h) => simplifyRing(h, tol)) : b.holes;
    if (ring.length < 3 || holes.some((h) => h.length < 3)) continue;
    for (const f of [1, 0.75, 0.55]) {
      const top = insetRing(ring, w * f, -1), topHoles = holes.map((h) => insetRing(h, w * f, 1));
      const a0 = ringArea(ring), a1 = ringArea(top);
      if (a0 * a1 > 0 && Math.abs(a1) < Math.abs(a0) && ringsAreSimple([top, ...topHoles])) return { w: w * f, ring, holes, top, topHoles, smoothed: tol > 0 };
    }
  }
  return null;
}

// Decide what kind of roof a footprint gets.
function roofPlan(b) {
  const plan = roofPlan0(b);
  if (plan.kind !== 'skirt') return plan;
  const fit = skirtFit(b, plan.w);
  return fit ? { ...plan, ...fit } : { ...plan, kind: 'field' };
}
function roofPlan0(b) {
  if (b.minH > 0 || b.cat === 'roof' || b.cat === 'parking' || FLAT.has(b.name)) return { kind: 'flat' };
  if (b.name === 'Cambridge KiOSK') return { kind: 'flat' };
  let shape = b.roof;
  const banded = STEEP_BANDED.has(b.name);
  if (b.name === 'Memorial Church' || banded) shape = 'gabled';
  // Old Harvard brick almost always carries a slate roof even where the map does not say so.
  if (!shape && b.hv && b.cat === 'uni' && b.area > 140 && b.area < 9500 && b.h < 26) shape = 'hipped';
  if (!PITCHED.has(shape)) return { kind: 'flat' };
  let obb = obbOf(b);
  if (!obb || obb.hw < 1.2) return { kind: 'flat' };
  if (b.rx) obb = { ...obb, ux: -obb.uz, uz: obb.ux, hl: obb.hw, hw: obb.hl };   // surveyed: the ridge runs the short way
  // surveyed mansard: steep sides all round and a deck on top
  if (b.lz && shape === 'mansard' && b.roofH) return { kind: 'skirt', w: Math.min(3, Math.max(1.2, b.roofH * 0.5)), rise: b.roofH };
  const fill = b.area / (4 * obb.hl * obb.hw);
  const chimneys = b.cat === 'res' || b.cat === 'apt' || (b.hv && b.cat === 'uni');
  if (banded && !b.holes.length) return { kind: 'box', shape: 'gabled', obb, style: 1, chimneys: false };
  if (!b.holes.length && obb.hw < 14 && (fill > 0.62 || b.area < 320)) {
    const s = shape === 'pyramidal' ? 'pyramidal' : (shape === 'hipped' || shape === 'mansard' || shape === 'half-hipped') && fill > 0.8 ? 'hipped' : 'gabled';
    return { kind: 'box', shape: s, obb, style: 0, chimneys };
  }
  if (b.lz && b.roofH && b.area > 60) {
    // keep the sloped edge narrower than the narrowest wing so the deck never folds over itself
    let per = 0;
    for (const r of [b.ring, ...b.holes]) for (let i = 0; i < r.length; i++) per += Math.hypot(r[(i + 1) % r.length][0] - r[i][0], r[(i + 1) % r.length][1] - r[i][1]);
    return { kind: 'skirt', w: Math.max(1.2, Math.min(3.2, b.roofH * 0.9, 0.55 * b.area / per)), rise: b.roofH };
  }
  if (b.area > 180) return { kind: 'skirt', w: Math.min(3.4, Math.max(1.6, Math.sqrt(b.area) * 0.06)), rise: Math.min(3.4, Math.max(1.8, Math.sqrt(b.area) * 0.055)) };
  return { kind: 'flat' };
}

function emitBuilding(B, b) {
  const wallC = pickWall(b);
  const seed = Math.floor(hash01((b.ci ?? b.i) * 31 + 7) * 60);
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

  // ---- roof
  const plan = roofPlan(b);
  const chim = wallC.clone().multiplyScalar(0.82);
  let rise = null;
  if (plan.kind === 'box') {
    const obb = plan.obb, roofC = pickRoof(b, true), style = plan.style;
    const { cx, cz, ux, uz, hl, hw } = obb;
    const nx = -uz, nz = ux, rot = Math.atan2(-uz, ux);
    if (plan.shape === 'pyramidal' || plan.shape === 'hipped') {
      const rh = b.roofH || Math.min(5.5, Math.max(1.5, hw * (plan.shape === 'pyramidal' ? 1.1 : 0.62)));
      const e = 0.3; // eave overhang
      const corner = (sa, sb) => [cx + ux * (hl + e) * sa + nx * (hw + e) * sb, y1, cz + uz * (hl + e) * sa + nz * (hw + e) * sb];
      const r = Math.max(0, hl - hw);
      const R0 = [cx - ux * r, y1 + rh, cz - uz * r], R1 = [cx + ux * r, y1 + rh, cz + uz * r];
      const c00 = corner(-1, -1), c10 = corner(1, -1), c11 = corner(1, 1), c01 = corner(-1, 1);
      for (const [p, q, r3] of [[c00, c10, R1], [c00, R1, R0], [c11, c01, R0], [c11, R0, R1], [c01, c00, R0], [c10, c11, R1]]) B.tri(p, q, r3, roofC, seed, 1, 0, 1, 0, style, y1);
      rise = (x, z) => rh * Math.max(0, Math.min(1 - Math.abs((x - cx) * nx + (z - cz) * nz) / hw, (hl - Math.abs((x - cx) * ux + (z - cz) * uz)) / hw));
      if (plan.chimneys) for (const sa of r > 4 ? [-1, 1] : [hash01(b.i) < 0.5 ? -1 : 1]) {
        const a = sa * Math.max(0, r - 1), big = b.hv || b.area > 300;
        B.box(cx + ux * a + nx * hw * 0.25 * sa, cz + uz * a + nz * hw * 0.25 * sa, y1 + rh * 0.45, y1 + rh + (big ? 1.9 : 1.1), big ? 1.5 : 0.75, big ? 1.0 : 0.75, rot, chim, seed);
      }
    } else {
      const rh = b.roofH || (style === 1 ? Math.min(13, hw * 0.85) : Math.min(5.5, Math.max(1.6, hw * 0.72)));
      rise = (x, z) => rh * Math.max(0, 1 - Math.abs((x - cx) * nx + (z - cz) * nz) / hw);
      const s = ringArea(b.ring) > 0 ? 1 : -1;
      for (const sign of [1, -1]) {
        const half = clipHalf(b.ring, cx, cz, nx, nz, sign);
        if (half.length < 3) continue;
        const { pts, idx } = triangulate(half, null);
        for (let i = 0; i < idx.length; i += 3) {
          const p = pts[idx[i]], q = pts[idx[i + 1]], r = pts[idx[i + 2]];
          B.tri([p[0], y1 + rise(p[0], p[1]), p[1]], [q[0], y1 + rise(q[0], q[1]), q[1]], [r[0], y1 + rise(r[0], r[1]), r[1]], roofC, seed, 1, 0, 1, 0, style, y1);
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
      if (plan.chimneys) {
        const big = b.hv || b.area > 300, n = big && hl > 14 ? 2 : 1;
        for (let k = 0; k < n; k++) {
          const a = n === 2 ? (k ? 1 : -1) * (hl - 2.2) : (hash01(b.i * 3) - 0.5) * hl * 1.1;
          B.box(cx + ux * a, cz + uz * a, y1 + rh * 0.5, y1 + rh + (big ? 1.8 : 1.0), big ? 1.5 : 0.7, big ? 1.0 : 0.7, rot, chim, seed);
        }
      }
    }
  } else if (plan.kind === 'skirt') {
    // Sloped edge all the way round with a flat deck on top: reads as a hipped slate roof on
    // courtyard Houses and other footprints too irregular for a single ridge.
    const roofC = pickRoof(b, true), w = plan.w, rh = plan.rise;
    const { ring: eave, holes: eaveHoles, top, topHoles } = plan;
    const rings = [[eave, top], ...eaveHoles.map((h, i) => [h, topHoles[i]])];
    if (plan.smoothed) {                                           // the roof line left the walls here and there: close the gap
      const cap = triangulate(b.ring, b.holes);
      for (let i = 0; i < cap.idx.length; i += 3) {
        const p = cap.pts[cap.idx[i]], q = cap.pts[cap.idx[i + 1]], r = cap.pts[cap.idx[i + 2]];
        B.tri([p[0], y1 - 0.02, p[1]], [q[0], y1 - 0.02, q[1]], [r[0], y1 - 0.02, r[1]], roofC, seed, 1);
      }
    }
    for (const [lo, hi] of rings) for (let i = 0, n = lo.length; i < n; i++) {
      const j = (i + 1) % n;
      const A = [lo[i][0], y1, lo[i][1]], Bq = [lo[j][0], y1, lo[j][1]], C2 = [hi[j][0], y1 + rh, hi[j][1]], D = [hi[i][0], y1 + rh, hi[i][1]];
      B.tri(A, Bq, C2, roofC, seed, 1, 0, 1, 0, 0, y1); B.tri(A, C2, D, roofC, seed, 1, 0, 1, 0, 0, y1);
    }
    const deck = roofC.clone().multiplyScalar(0.8);
    const { pts, idx } = triangulate(top, topHoles);
    for (let i = 0; i < idx.length; i += 3) {
      const p = pts[idx[i]], q = pts[idx[i + 1]], r = pts[idx[i + 2]];
      B.tri([p[0], y1 + rh, p[1]], [q[0], y1 + rh, q[1]], [r[0], y1 + rh, r[1]], deck, seed, 1);
    }
    // dormer windows along the longer runs of Harvard roofs
    if (b.hv && rh > 2) {
      const white = new THREE.Color('#dedad0'), glass = new THREE.Color('#1c2a3a');
      for (let i = 0, n = eave.length; i < n; i++) {
        const p = eave[i], q = eave[(i + 1) % n], t0 = top[i], t1 = top[(i + 1) % n];
        const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
        if (l < 9) continue;
        const k = Math.floor(l / 5.2), rot = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);
        for (let j = 0; j < k; j++) {
          const f = (j + 0.5) / k;
          const ox = p[0] + (q[0] - p[0]) * f, oz = p[1] + (q[1] - p[1]) * f, ix = t0[0] + (t1[0] - t0[0]) * f, iz = t0[1] + (t1[1] - t0[1]) * f;
          B.box(ox + (ix - ox) * 0.62, oz + (iz - oz) * 0.62, y1 + rh * 0.3, y1 + rh * 0.3 + 1.5, 1.3, w * 0.75, rot, white, seed);
          B.box(ox + (ix - ox) * 0.3, oz + (iz - oz) * 0.3, y1 + rh * 0.3 + 0.3, y1 + rh * 0.3 + 1.25, 0.8, 0.12, rot, glass, seed);
        }
      }
    }
    // chimneys spaced round the roof line
    let acc = 14;
    for (let i = 0, n = top.length; i < n; i++) {
      const p = top[i], q = top[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      acc += l;
      if (l > 7 && acc > 26) { acc = 0; B.box((p[0] + q[0]) / 2, (p[1] + q[1]) / 2, y1 + rh * 0.6, y1 + rh + 2.1, 1.6, 1.0, Math.atan2(-(q[1] - p[1]), q[0] - p[0]), chim, seed); }
    }
    rise = () => rh;
  } else if (plan.kind === 'field') {
    // The same sloped-edge roof for outlines too jagged to inset: cut the footprint into small
    // triangles and lift each corner by how far it is from the nearest wall.
    const roofC = pickRoof(b, true), deck = roofC.clone().multiplyScalar(0.8), w = plan.w, rh = plan.rise;
    const edges = [];
    for (const r of [b.ring, ...b.holes]) for (let i = 0; i < r.length; i++) edges.push([r[i], r[(i + 1) % r.length]]);
    const lift = (x, z) => {
      let d = w;
      for (const [p, q] of edges) {
        const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2));
        const e = Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t);
        if (e < d) d = e;
      }
      return rh * (d / w);
    };
    const { pts, idx } = triangulate(b.ring, b.holes);
    const L = Math.max(2.6, Math.sqrt(b.area / 1200));               // edge length to split down to
    const emit = (p, q, r, depth) => {
      const lp = Math.hypot(q[0] - p[0], q[1] - p[1]) > L, lq = Math.hypot(r[0] - q[0], r[1] - q[1]) > L, lr = Math.hypot(p[0] - r[0], p[1] - r[1]) > L;
      if (depth < 9 && (lp || lq || lr)) {
        // split every long edge at its middle: neighbours make the same cut, so no cracks open
        const a = lp ? [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] : null, c = lq ? [(q[0] + r[0]) / 2, (q[1] + r[1]) / 2] : null, e = lr ? [(r[0] + p[0]) / 2, (r[1] + p[1]) / 2] : null;
        const n = (a ? 1 : 0) + (c ? 1 : 0) + (e ? 1 : 0), d = depth + 1;
        if (n === 3) { emit(p, a, e, d); emit(a, q, c, d); emit(e, c, r, d); emit(a, c, e, d); }
        else if (n === 1) { if (a) { emit(p, a, r, d); emit(a, q, r, d); } else if (c) { emit(p, q, c, d); emit(p, c, r, d); } else { emit(p, q, e, d); emit(e, q, r, d); } }
        else if (!a) { emit(c, r, e, d); emit(p, q, c, d); emit(p, c, e, d); }
        else if (!c) { emit(p, a, e, d); emit(a, q, r, d); emit(a, r, e, d); }
        else { emit(a, q, c, d); emit(p, a, c, d); emit(p, c, r, d); }
        return;
      }
      const hp = lift(p[0], p[1]), hq = lift(q[0], q[1]), hr = lift(r[0], r[1]);
      const flat = hp > rh - 0.01 && hq > rh - 0.01 && hr > rh - 0.01;
      if (flat) B.tri([p[0], y1 + rh, p[1]], [q[0], y1 + rh, q[1]], [r[0], y1 + rh, r[1]], deck, seed, 1);
      else B.tri([p[0], y1 + hp, p[1]], [q[0], y1 + hq, q[1]], [r[0], y1 + hr, r[1]], roofC, seed, 1, 0, 1, 0, 0, y1);
    };
    for (let i = 0; i < idx.length; i += 3) emit(pts[idx[i]], pts[idx[i + 1]], pts[idx[i + 2]], 0);
    // dormers and chimneys on the long straight runs
    const s = ringArea(b.ring) > 0 ? 1 : -1;
    let acc = 14;
    for (let i = 0, n = b.ring.length; i < n; i++) {
      const p = b.ring[i], q = b.ring[(i + 1) % n], l = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (l < 9) continue;
      const ix = (-(q[1] - p[1]) / l) * s, iz = ((q[0] - p[0]) / l) * s, rot = Math.atan2(-(q[1] - p[1]), q[0] - p[0]);   // into the building
      const mx = (p[0] + q[0]) / 2 + ix * w * 1.3, mz = (p[1] + q[1]) / 2 + iz * w * 1.3;
      if (lift(mx, mz) < rh - 0.01) continue;                       // a run facing a narrow gap, not a real roof slope
      if (b.hv && rh > 2) {
        const white = new THREE.Color('#dedad0'), glass = new THREE.Color('#1c2a3a'), k = Math.floor(l / 5.2);
        for (let j = 0; j < k; j++) {
          const f = (j + 0.5) / k, ox = p[0] + (q[0] - p[0]) * f, oz = p[1] + (q[1] - p[1]) * f;
          B.box(ox + ix * w * 0.62, oz + iz * w * 0.62, y1 + rh * 0.3, y1 + rh * 0.3 + 1.5, 1.3, w * 0.75, rot, white, seed);
          B.box(ox + ix * w * 0.3, oz + iz * w * 0.3, y1 + rh * 0.3 + 0.3, y1 + rh * 0.3 + 1.25, 0.8, 0.12, rot, glass, seed);
        }
      }
      acc += l;
      if (acc > 26) { acc = 0; B.box(mx, mz, y1 + rh * 0.6, y1 + rh + 2.1, 1.6, 1.0, rot, chim, seed); }
    }
    rise = lift;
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
          // front door in the middle bay of longer walls
          float bay = floor(nx * 0.5);
          if (vDim.x > 9.0 && id.y < 0.5 && abs(id.x - bay) < 0.5) {
            vec2 dlo = vec2(0.3, 0.0), dhi = vec2(0.7, 0.74);
            vec2 da = smoothstep(dlo - fw, dlo + fw, vec2(f.x, f.y + 0.02)) * (1.0 - smoothstep(dhi - fw, dhi + fw, f));
            vec2 dlo2 = dlo - vec2(0.07, 0.1), dhi2 = dhi + vec2(0.07, 0.06);
            vec2 db = smoothstep(dlo2 - fw, dlo2 + fw, vec2(f.x, f.y + 0.2)) * (1.0 - smoothstep(dhi2 - fw, dhi2 + fw, f));
            vec3 doorC = h < 0.33 ? vec3(0.03, 0.09, 0.06) : h < 0.66 ? vec3(0.05, 0.05, 0.06) : vec3(0.2, 0.04, 0.05);
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.84, 0.78), db.x * db.y * fade);
            diffuseColor.rgb = mix(diffuseColor.rgb, doorC, da.x * da.y * fade);
            litWin *= 1.0 - db.x * db.y;
          }
          // masonry courses up close, a lighter cornice, and a granite base
          float course = fract(vInfo.y / 0.3);
          float cfw = fwidth(vInfo.y / 0.3);
          float mortar = (1.0 - smoothstep(0.0, 0.1 + cfw, course)) * (1.0 - smoothstep(0.15, 0.5, cfw)) * (1.0 - win);
          diffuseColor.rgb *= 1.0 - 0.1 * mortar;
          float top = smoothstep(vDim.y - 0.7, vDim.y - 0.6, vInfo.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.25 + 0.06, top * (1.0 - win));
          float base = 1.0 - smoothstep(0.7, 0.78, vInfo.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.49, 0.47), base * 0.85);
        } else if (vInfo.w < 1.5) {
          if (vDim.x > 0.5) {
            float rfw = fwidth(vInfo.y / 0.45);
            float row = fract(vInfo.y / 0.45);
            float line = (1.0 - smoothstep(0.0, 0.14 + rfw, row)) * (1.0 - smoothstep(0.2, 0.6, rfw));
            if (vDim.y > 0.5) {
              // Memorial Hall's polychrome slate: grey, red and buff bands
              float band = mod(floor(vInfo.y / 1.25), 4.0);
              vec3 bc = band < 0.5 ? vec3(0.2, 0.22, 0.27) : band < 1.5 ? vec3(0.42, 0.16, 0.13) : band < 2.5 ? vec3(0.2, 0.22, 0.27) : vec3(0.5, 0.46, 0.36);
              diffuseColor.rgb = bc;
            }
            diffuseColor.rgb *= 1.0 - 0.2 * line;
          }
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
    if (b.minH < 2.4 || b.tier) {
      collider.currentOwner = b.i;
      collider.addRing(b.ring, b.h, b.minH);
      for (const h of b.holes) collider.addRing(h, b.h, b.minH);
      collider.currentOwner = -1;
    }
    if (b.minH === 0 || b.tier) collider.addSolid(b);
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
