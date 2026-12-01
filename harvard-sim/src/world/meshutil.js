import * as THREE from 'three';
import { Earcut } from 'three/src/extras/Earcut.js';

// Growable Float32 buffer.
export class FBuf {
  constructor(cap = 4096) { this.a = new Float32Array(cap); this.n = 0; }
  need(k) {
    if (this.n + k > this.a.length) {
      const b = new Float32Array(Math.max(this.a.length * 2, this.n + k));
      b.set(this.a.subarray(0, this.n));
      this.a = b;
    }
  }
  p2(x, y) { this.need(2); const a = this.a, n = this.n; a[n] = x; a[n + 1] = y; this.n = n + 2; }
  p3(x, y, z) { this.need(3); const a = this.a, n = this.n; a[n] = x; a[n + 1] = y; a[n + 2] = z; this.n = n + 3; }
  p4(x, y, z, w) { this.need(4); const a = this.a, n = this.n; a[n] = x; a[n + 1] = y; a[n + 2] = z; a[n + 3] = w; this.n = n + 4; }
  out() { return this.a.slice(0, this.n); }
}

// Triangulate a polygon with holes. Rings are [[x,z],...]. Returns {pts, idx}.
export function triangulate(outer, holes) {
  const data = [], holeIdx = [], pts = [];
  for (const p of outer) { data.push(p[0], p[1]); pts.push(p); }
  if (holes) for (const h of holes) {
    holeIdx.push(pts.length);
    for (const p of h) { data.push(p[0], p[1]); pts.push(p); }
  }
  return { pts, idx: Earcut.triangulate(data, holeIdx, 2) };
}

// Non-indexed position/normal/colour geometry builder with a "current colour".
export class GeoBuilder {
  constructor() {
    this.pos = new FBuf(); this.nor = new FBuf(); this.col = new FBuf();
    this.r = 1; this.g = 1; this.b = 1;
  }
  get count() { return this.pos.n / 3; }
  color(c) { this.r = c.r; this.g = c.g; this.b = c.b; return this; }
  rgb(r, g, b) { this.r = r; this.g = g; this.b = b; return this; }
  v(x, y, z, nx, ny, nz) { this.pos.p3(x, y, z); this.nor.p3(nx, ny, nz); this.col.p3(this.r, this.g, this.b); }

  // Triangle with computed face normal; if `up` is true the winding is flipped so the normal has +y.
  tri(ax, ay, az, bx, by, bz, cx, cy, cz, up = false) {
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    if (up && ny < 0) { let t = bx; bx = cx; cx = t; t = by; by = cy; cy = t; t = bz; bz = cz; cz = t; nx = -nx; ny = -ny; nz = -nz; }
    const l = Math.hypot(nx, ny, nz) || 1;
    nx /= l; ny /= l; nz /= l;
    this.v(ax, ay, az, nx, ny, nz); this.v(bx, by, bz, nx, ny, nz); this.v(cx, cy, cz, nx, ny, nz);
  }
  quad(ax, ay, az, bx, by, bz, cx, cy, cz, dx, dy, dz, up = false) {
    this.tri(ax, ay, az, bx, by, bz, cx, cy, cz, up);
    this.tri(ax, ay, az, cx, cy, cz, dx, dy, dz, up);
  }
  // Flat polygon at height y, facing up.
  flat(outer, holes, y) {
    const { pts, idx } = triangulate(outer, holes);
    for (let i = 0; i < idx.length; i += 3) {
      const a = pts[idx[i]], b = pts[idx[i + 1]], c = pts[idx[i + 2]];
      this.tri(a[0], y, a[1], b[0], y, b[1], c[0], y, c[1], true);
    }
  }
  // Vertical wall along a→b between y0 and y1 facing (nx, nz).
  wall(ax, az, bx, bz, y0, y1, nx, nz) {
    const dx = bx - ax, dz = bz - az;
    if (-dz * nx + dx * nz < 0) { let t = ax; ax = bx; bx = t; t = az; az = bz; bz = t; }
    this.v(ax, y0, az, nx, 0, nz); this.v(bx, y0, bz, nx, 0, nz); this.v(bx, y1, bz, nx, 0, nz);
    this.v(ax, y0, az, nx, 0, nz); this.v(bx, y1, bz, nx, 0, nz); this.v(ax, y1, az, nx, 0, nz);
  }
  // Axis-aligned-in-local-frame box centred at (x, z), rotated by `rot` around Y.
  box(x, y0, z, sx, sy, sz, rot = 0) {
    const c = Math.cos(rot), s = Math.sin(rot), hx = sx / 2, hz = sz / 2, y1 = y0 + sy;
    const P = (lx, lz) => [x + lx * c + lz * s, z - lx * s + lz * c];
    const p = [P(-hx, -hz), P(hx, -hz), P(hx, hz), P(-hx, hz)];
    for (let i = 0; i < 4; i++) {
      const a = p[i], b = p[(i + 1) % 4];
      const mx = (a[0] + b[0]) / 2 - x, mz = (a[1] + b[1]) / 2 - z, l = Math.hypot(mx, mz) || 1;
      this.wall(a[0], a[1], b[0], b[1], y0, y1, mx / l, mz / l);
    }
    this.quad(p[0][0], y1, p[0][1], p[1][0], y1, p[1][1], p[2][0], y1, p[2][1], p[3][0], y1, p[3][1], true);
  }
  // Vertical prism (n-gon) from y0 (radius r0) to y1 (radius r1); r1 = 0 makes a cone/spire.
  prism(x, y0, z, r0, y1, r1, n = 8, rot = 0, cap = true) {
    for (let i = 0; i < n; i++) {
      const a0 = rot + (i / n) * Math.PI * 2, a1 = rot + ((i + 1) / n) * Math.PI * 2;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const A = [x + c0 * r0, y0, z + s0 * r0], B = [x + c1 * r0, y0, z + s1 * r0];
      const C = [x + c1 * r1, y1, z + s1 * r1], D = [x + c0 * r1, y1, z + s0 * r1];
      this.triOut(A, B, C, x, z);
      if (r1 > 0.001) this.triOut(A, C, D, x, z);
      if (cap && r1 > 0.001) this.tri(x, y1, z, D[0], D[1], D[2], C[0], C[1], C[2], true);
    }
  }
  // Triangle whose normal should point away from the vertical axis through (ox, oz).
  triOut(A, B, C, ox, oz) {
    const nx = (B[1] - A[1]) * (C[2] - A[2]) - (B[2] - A[2]) * (C[1] - A[1]);
    const nz = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
    const mx = (A[0] + B[0] + C[0]) / 3 - ox, mz = (A[2] + B[2] + C[2]) / 3 - oz;
    if (nx * mx + nz * mz < 0) this.tri(A[0], A[1], A[2], C[0], C[1], C[2], B[0], B[1], B[2]);
    else this.tri(A[0], A[1], A[2], B[0], B[1], B[2], C[0], C[1], C[2]);
  }
  // Squashed low-poly sphere.
  blob(x, y, z, rx, ry, rz, detail = 1, smooth = false) {
    const g = new THREE.IcosahedronGeometry(1, detail).toNonIndexed();
    const p = g.attributes.position.array;
    if (smooth) {
      for (let i = 0; i < p.length; i += 3) {
        let nx = p[i] / rx, ny = p[i + 1] / ry, nz = p[i + 2] / rz; const l = Math.hypot(nx, ny, nz) || 1;
        this.v(x + p[i] * rx, y + p[i + 1] * ry, z + p[i + 2] * rz, nx / l, ny / l, nz / l);
      }
      g.dispose();
      return;
    }
    for (let i = 0; i < p.length; i += 9) {
      this.tri(x + p[i] * rx, y + p[i + 1] * ry, z + p[i + 2] * rz, x + p[i + 3] * rx, y + p[i + 4] * ry, z + p[i + 5] * rz,
        x + p[i + 6] * rx, y + p[i + 7] * ry, z + p[i + 8] * rz);
    }
    g.dispose();
  }
  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos.out(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(this.nor.out(), 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col.out(), 3));
    g.computeBoundingSphere(); g.computeBoundingBox();
    return g;
  }
}

// Ribbon along a polyline with mitred joins. Calls emit(lx, lz, rx, rz, dist) per vertex pair.
export function ribbon(line, halfW, emit) {
  const n = line.length;
  let dist = 0;
  for (let i = 0; i < n; i++) {
    const p = line[i];
    let dx0 = 0, dz0 = 0, dx1 = 0, dz1 = 0;
    if (i > 0) { dx0 = p[0] - line[i - 1][0]; dz0 = p[1] - line[i - 1][1]; const l = Math.hypot(dx0, dz0) || 1; dx0 /= l; dz0 /= l; dist += l; }
    if (i < n - 1) { dx1 = line[i + 1][0] - p[0]; dz1 = line[i + 1][1] - p[1]; const l = Math.hypot(dx1, dz1) || 1; dx1 /= l; dz1 /= l; }
    if (i === 0) { dx0 = dx1; dz0 = dz1; }
    if (i === n - 1) { dx1 = dx0; dz1 = dz0; }
    let tx = dx0 + dx1, tz = dz0 + dz1;
    const tl = Math.hypot(tx, tz);
    if (tl < 1e-4) { tx = dx1; tz = dz1; } else { tx /= tl; tz /= tl; }
    const nx = -tz, nz = tx;
    const cosHalf = Math.max(0.5, nx * -dz1 + nz * dx1);
    const w = halfW / cosHalf;
    emit(p[0] + nx * w, p[1] + nz * w, p[0] - nx * w, p[1] - nz * w, dist);
  }
}

export function ribbonMesh(gb, line, halfW, y, caps = 6) {
  let pl = null;
  ribbon(line, halfW, (lx, lz, rx, rz) => {
    if (pl) gb.quad(pl[0], y, pl[1], lx, y, lz, rx, y, rz, pl[2], y, pl[3], true);
    pl = [lx, lz, rx, rz];
  });
  if (caps) for (const p of [line[0], line[line.length - 1]]) disc(gb, p[0], p[1], halfW, y, caps);
}

export function disc(gb, x, z, r, y, n = 8) {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
    gb.tri(x, y, z, x + Math.cos(a0) * r, y, z + Math.sin(a0) * r, x + Math.cos(a1) * r, y, z + Math.sin(a1) * r, true);
  }
}

export function colorOf(hex) { return new THREE.Color(hex); }
