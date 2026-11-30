// Geometry helpers shared by the offline world builder (Node) and the game (browser).
// Coordinates are metres on the ground plane: x = east, z = south.

export const LAT0 = 42.3744;
export const LON0 = -71.117;
export const M_PER_DEG_LAT = 111132;
export const M_PER_DEG_LON = 111320 * Math.cos((LAT0 * Math.PI) / 180);

export function project(lat, lon) {
  return [(lon - LON0) * M_PER_DEG_LON, -(lat - LAT0) * M_PER_DEG_LAT];
}

export function ringArea(r) {
  let a = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function ringCentroid(r) {
  let a = 0, cx = 0, cz = 0;
  for (let i = 0, n = r.length; i < n; i++) {
    const p = r[i], q = r[(i + 1) % n];
    const f = p[0] * q[1] - q[0] * p[1];
    a += f; cx += (p[0] + q[0]) * f; cz += (p[1] + q[1]) * f;
  }
  if (Math.abs(a) < 1e-9) {
    let sx = 0, sz = 0;
    for (const p of r) { sx += p[0]; sz += p[1]; }
    return [sx / r.length, sz / r.length];
  }
  return [cx / (3 * a), cz / (3 * a)];
}

export function pointInRing(x, z, r) {
  let inside = false;
  for (let i = 0, n = r.length, j = n - 1; i < n; j = i++) {
    const xi = r[i][0], zi = r[i][1], xj = r[j][0], zj = r[j][1];
    if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function pointInPoly(x, z, outer, holes) {
  if (!pointInRing(x, z, outer)) return false;
  if (holes) for (const h of holes) if (pointInRing(x, z, h)) return false;
  return true;
}

export function ringBounds(r) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of r) {
    if (p[0] < x0) x0 = p[0]; if (p[0] > x1) x1 = p[0];
    if (p[1] < z0) z0 = p[1]; if (p[1] > z1) z1 = p[1];
  }
  return [x0, z0, x1, z1];
}

export function lineLength(l) {
  let d = 0;
  for (let i = 1; i < l.length; i++) d += Math.hypot(l[i][0] - l[i - 1][0], l[i][1] - l[i - 1][1]);
  return d;
}

// Douglas-Peucker on an open polyline.
export function simplifyLine(pts, tol) {
  if (pts.length <= 2) return pts.slice();
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  const t2 = tol * tol;
  while (stack.length) {
    const [a, b] = stack.pop();
    let worst = -1, wd = t2;
    const ax = pts[a][0], az = pts[a][1], dx = pts[b][0] - ax, dz = pts[b][1] - az;
    const len2 = dx * dx + dz * dz || 1e-12;
    for (let i = a + 1; i < b; i++) {
      let t = ((pts[i][0] - ax) * dx + (pts[i][1] - az) * dz) / len2;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const ex = pts[i][0] - ax - t * dx, ez = pts[i][1] - az - t * dz;
      const d = ex * ex + ez * ez;
      if (d > wd) { wd = d; worst = i; }
    }
    if (worst > 0) { keep[worst] = 1; stack.push([a, worst], [worst, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

export function simplifyRing(ring, tol) {
  if (ring.length <= 4) return ring.slice();
  // Split at the farthest point from the first so both halves have fixed anchors.
  let far = 0, fd = -1;
  for (let i = 1; i < ring.length; i++) {
    const d = (ring[i][0] - ring[0][0]) ** 2 + (ring[i][1] - ring[0][1]) ** 2;
    if (d > fd) { fd = d; far = i; }
  }
  const a = simplifyLine(ring.slice(0, far + 1), tol);
  const b = simplifyLine(ring.slice(far).concat([ring[0]]), tol);
  const out = a.concat(b.slice(1, -1));
  return out.length >= 3 ? out : ring.slice();
}

export function dedupe(pts, eps = 0.05) {
  const out = [];
  for (const p of pts) {
    const q = out[out.length - 1];
    if (!q || Math.abs(p[0] - q[0]) > eps || Math.abs(p[1] - q[1]) > eps) out.push(p);
  }
  return out;
}

// Point at arclength d along a polyline; returns [x, z, dirX, dirZ].
export function pointAlong(l, d) {
  for (let i = 1; i < l.length; i++) {
    const dx = l[i][0] - l[i - 1][0], dz = l[i][1] - l[i - 1][1];
    const s = Math.hypot(dx, dz);
    if (d <= s || i === l.length - 1) {
      const t = s > 0 ? Math.min(1, d / s) : 0;
      return [l[i - 1][0] + dx * t, l[i - 1][1] + dz * t, s ? dx / s : 1, s ? dz / s : 0];
    }
    d -= s;
  }
  return [l[0][0], l[0][1], 1, 0];
}

// Minimum-area oriented bounding box. Returns {cx, cz, ux, uz, hl, hw} where (ux,uz) is the
// unit vector of the long axis, hl = half length along it and hw = half width across it.
export function orientedBox(ring) {
  let best = null;
  for (let i = 0, n = ring.length; i < n; i++) {
    const p = ring[i], q = ring[(i + 1) % n];
    let ux = q[0] - p[0], uz = q[1] - p[1];
    const l = Math.hypot(ux, uz);
    if (l < 0.3) continue;
    ux /= l; uz /= l;
    let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
    for (const v of ring) {
      const a = v[0] * ux + v[1] * uz, b = -v[0] * uz + v[1] * ux;
      if (a < a0) a0 = a; if (a > a1) a1 = a; if (b < b0) b0 = b; if (b > b1) b1 = b;
    }
    const area = (a1 - a0) * (b1 - b0);
    if (!best || area < best.area) best = { area, ux, uz, a0, a1, b0, b1 };
  }
  if (!best) return null;
  let { ux, uz, a0, a1, b0, b1 } = best;
  const ca = (a0 + a1) / 2, cb = (b0 + b1) / 2;
  const cx = ca * ux - cb * uz, cz = ca * uz + cb * ux;
  let hl = (a1 - a0) / 2, hw = (b1 - b0) / 2;
  if (hw > hl) { [hl, hw] = [hw, hl]; [ux, uz] = [-uz, ux]; }
  return { cx, cz, ux, uz, hl, hw, area: best.area };
}

// ---- Rasterising into a Uint8Array grid --------------------------------------------------
// grid = {data, w, h, x0, z0, res}; cell (i, j) covers x0 + i*res .. , z0 + j*res ..

export function makeGrid(x0, z0, x1, z1, res) {
  const w = Math.ceil((x1 - x0) / res), h = Math.ceil((z1 - z0) / res);
  return { data: new Uint8Array(w * h), w, h, x0, z0, res };
}

export function gridAt(g, x, z) {
  const i = Math.floor((x - g.x0) / g.res), j = Math.floor((z - g.z0) / g.res);
  if (i < 0 || j < 0 || i >= g.w || j >= g.h) return 0;
  return g.data[j * g.w + i];
}

// Even-odd scanline fill of a set of rings (outer + holes). `op(old) -> new` or a constant.
export function fillRings(g, rings, val, orMode = false) {
  let zmin = Infinity, zmax = -Infinity;
  for (const r of rings) for (const p of r) { if (p[1] < zmin) zmin = p[1]; if (p[1] > zmax) zmax = p[1]; }
  const j0 = Math.max(0, Math.floor((zmin - g.z0) / g.res)), j1 = Math.min(g.h - 1, Math.ceil((zmax - g.z0) / g.res));
  const xs = [];
  for (let j = j0; j <= j1; j++) {
    const z = g.z0 + (j + 0.5) * g.res;
    xs.length = 0;
    for (const r of rings) {
      for (let a = 0, n = r.length, b = n - 1; a < n; b = a++) {
        const za = r[a][1], zb = r[b][1];
        if ((za > z) !== (zb > z)) xs.push(r[a][0] + ((z - za) / (zb - za)) * (r[b][0] - r[a][0]));
      }
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      let i0 = Math.ceil((xs[k] - g.x0) / g.res - 0.5), i1 = Math.floor((xs[k + 1] - g.x0) / g.res - 0.5);
      if (i0 < 0) i0 = 0; if (i1 >= g.w) i1 = g.w - 1;
      const row = j * g.w;
      if (orMode) for (let i = i0; i <= i1; i++) g.data[row + i] |= val;
      else for (let i = i0; i <= i1; i++) g.data[row + i] = val;
    }
  }
}

export function strokeLine(g, line, width, val, orMode = false) {
  const hw = width / 2;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1], b = line[i];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const l = Math.hypot(dx, dz);
    if (l < 1e-6) continue;
    dx /= l; dz /= l;
    const nx = -dz * hw, nz = dx * hw, ex = dx * hw, ez = dz * hw;
    fillRings(g, [[
      [a[0] - ex + nx, a[1] - ez + nz], [b[0] + ex + nx, b[1] + ez + nz],
      [b[0] + ex - nx, b[1] + ez - nz], [a[0] - ex - nx, a[1] - ez - nz],
    ]], val, orMode);
  }
}

// Deterministic PRNG (mulberry32) and integer hash.
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash01(n) {
  let x = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  x ^= x >>> 13; x = Math.imul(x, 0xc2b2ae35); x ^= x >>> 16;
  return (x >>> 0) / 4294967296;
}

// Flat int array (decimetres) <-> [[x,z],...]
export function packPts(pts) {
  const out = new Array(pts.length * 2);
  for (let i = 0; i < pts.length; i++) { out[i * 2] = Math.round(pts[i][0] * 10); out[i * 2 + 1] = Math.round(pts[i][1] * 10); }
  return out;
}

export function unpackPts(flat) {
  const out = new Array(flat.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = [flat[i * 2] / 10, flat[i * 2 + 1] / 10];
  return out;
}
