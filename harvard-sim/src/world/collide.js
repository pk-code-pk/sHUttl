import { pointInPoly } from '../shared/geom.js';

// Static collision world: wall segments and round posts in a uniform grid, plus a coarse grid of
// building footprints for "what am I standing on" queries.
export class Collider {
  constructor(bounds, cell = 16) {
    this.x0 = bounds.x0; this.z0 = bounds.z0; this.cell = cell;
    this.w = Math.ceil((bounds.x1 - bounds.x0) / cell); this.h = Math.ceil((bounds.z1 - bounds.z0) / cell);
    this.cells = new Array(this.w * this.h);
    this.segs = [];   // ax, az, bx, bz, top, bottom
    this.owner = []; this.currentOwner = -1; // building index per wall segment
    this.posts = [];  // x, z, r, top
    this.postCells = new Array(this.w * this.h);
    this.bcell = 32;
    this.bw = Math.ceil((bounds.x1 - bounds.x0) / this.bcell); this.bh = Math.ceil((bounds.z1 - bounds.z0) / this.bcell);
    this.bcells = new Array(this.bw * this.bh);
    this.solids = [];
  }
  _ci(x) { const i = Math.floor((x - this.x0) / this.cell); return i < 0 ? 0 : i >= this.w ? this.w - 1 : i; }
  _cj(z) { const j = Math.floor((z - this.z0) / this.cell); return j < 0 ? 0 : j >= this.h ? this.h - 1 : j; }

  addSeg(ax, az, bx, bz, top, bottom = 0) {
    const id = this.segs.length / 6;
    this.segs.push(ax, az, bx, bz, top, bottom);
    this.owner.push(this.currentOwner);
    const i0 = this._ci(Math.min(ax, bx) - 0.1), i1 = this._ci(Math.max(ax, bx) + 0.1);
    const j0 = this._cj(Math.min(az, bz) - 0.1), j1 = this._cj(Math.max(az, bz) + 0.1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.w + i;
      (this.cells[k] || (this.cells[k] = [])).push(id);
    }
  }
  addRing(ring, top, bottom = 0) {
    for (let i = 0, n = ring.length; i < n; i++) { const a = ring[i], b = ring[(i + 1) % n]; this.addSeg(a[0], a[1], b[0], b[1], top, bottom); }
  }
  addLine(line, top, bottom = 0) {
    for (let i = 1; i < line.length; i++) this.addSeg(line[i - 1][0], line[i - 1][1], line[i][0], line[i][1], top, bottom);
  }
  addPost(x, z, r, top = 3) {
    const id = this.posts.length / 4;
    this.posts.push(x, z, r, top);
    const k = this._cj(z) * this.w + this._ci(x);
    (this.postCells[k] || (this.postCells[k] = [])).push(id);
  }
  // A solid you can stand on: {ring, holes, bounds, top(x, z), minH}
  addSolid(s) {
    const id = this.solids.length;
    this.solids.push(s);
    const b = s.bounds, c = this.bcell;
    const i0 = Math.max(0, Math.floor((b[0] - this.x0) / c)), i1 = Math.min(this.bw - 1, Math.floor((b[2] - this.x0) / c));
    const j0 = Math.max(0, Math.floor((b[1] - this.z0) / c)), j1 = Math.min(this.bh - 1, Math.floor((b[3] - this.z0) / c));
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
      const k = j * this.bw + i;
      (this.bcells[k] || (this.bcells[k] = [])).push(id);
    }
  }
  solidAt(x, z) {
    const i = Math.floor((x - this.x0) / this.bcell), j = Math.floor((z - this.z0) / this.bcell);
    if (i < 0 || j < 0 || i >= this.bw || j >= this.bh) return null;
    const list = this.bcells[j * this.bw + i];
    if (!list) return null;
    let best = null, bestTop = -1;
    for (const id of list) {
      const s = this.solids[id], b = s.bounds;
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      if (!pointInPoly(x, z, s.ring, s.holes)) continue;
      const t = s.top(x, z);
      if (t > bestTop) { best = s; bestTop = t; }
    }
    return best;
  }
  // Highest surface under the feet that is reachable from height y (small step-up allowed).
  floorAt(x, z, y, step = 0.55) {
    const i = Math.floor((x - this.x0) / this.bcell), j = Math.floor((z - this.z0) / this.bcell);
    let floor = 0;
    if (i < 0 || j < 0 || i >= this.bw || j >= this.bh) return floor;
    const list = this.bcells[j * this.bw + i];
    if (!list) return floor;
    for (const id of list) {
      const s = this.solids[id], b = s.bounds;
      if (x < b[0] || x > b[2] || z < b[1] || z > b[3]) continue;
      if (!pointInPoly(x, z, s.ring, s.holes)) continue;
      const t = s.top(x, z);
      if (t <= y + step && t > floor) floor = t;
    }
    return floor;
  }

  // Where a path or road passes right through a building (an archway, a gate house), open the
  // walls it crosses so courtyards can be reached. Returns the openings for drawing doorways.
  cutPassages(lines) {
    const S = this.segs, out = [];
    for (const ln of lines) {
      const hits = [];
      const p = ln.p;
      for (let i = 1; i < p.length; i++) {
        const ox = p[i - 1][0], oz = p[i - 1][1], dx = p[i][0] - ox, dz = p[i][1] - oz;
        const i0 = this._ci(Math.min(ox, ox + dx)), i1 = this._ci(Math.max(ox, ox + dx));
        const j0 = this._cj(Math.min(oz, oz + dz)), j1 = this._cj(Math.max(oz, oz + dz));
        const seen = new Set();
        for (let j = j0; j <= j1; j++) for (let ii = i0; ii <= i1; ii++) {
          const list = this.cells[j * this.w + ii];
          if (!list) continue;
          for (const id of list) {
            if (seen.has(id) || this.owner[id] < 0) continue;
            seen.add(id);
            const o = id * 6, ax = S[o], az = S[o + 1], ex = S[o + 2] - ax, ez = S[o + 3] - az;
            const den = dx * ez - dz * ex;
            if (Math.abs(den) < 1e-9) continue;
            const t = ((ax - ox) * ez - (az - oz) * ex) / den, u = ((ax - ox) * dz - (az - oz) * dx) / den;
            if (t < 0 || t > 1 || u < 0 || u > 1) continue;
            hits.push({ x: ox + dx * t, z: oz + dz * t, owner: this.owner[id] });
          }
        }
      }
      if (hits.length < 2) continue;
      const count = new Map();
      for (const h of hits) count.set(h.owner, (count.get(h.owner) || 0) + 1);
      for (const h of hits) if (count.get(h.owner) >= 2) { const r = this.openAt(h.x, h.z, h.owner, Math.max(1.4, ln.w / 2 + 0.55)); if (r) out.push(r); }
    }
    return out;
  }
  openAt(x, z, owner, hw) {
    const S = this.segs;
    const list = this.cells[this._cj(z) * this.w + this._ci(x)];
    if (!list) return null;
    let res = null;
    for (const id of list.slice()) {
      if (this.owner[id] !== owner) continue;
      const o = id * 6, ax = S[o], az = S[o + 1], bx = S[o + 2], bz = S[o + 3], dx = bx - ax, dz = bz - az;
      const L = Math.hypot(dx, dz);
      if (L < 0.05) continue;
      const t = ((x - ax) * dx + (z - az) * dz) / (L * L);
      if (t < -0.01 || t > 1.01) continue;
      if (Math.hypot(x - ax - dx * t, z - az - dz * t) > 0.08) continue;
      const s0 = t * L - hw, s1 = t * L + hw;
      if (s0 > 0.05) { S[o + 2] = ax + (dx / L) * s0; S[o + 3] = az + (dz / L) * s0; } else { S[o + 2] = ax; S[o + 3] = az; }
      if (s1 < L - 0.05) { const prev = this.currentOwner; this.currentOwner = owner; this.addSeg(ax + (dx / L) * s1, az + (dz / L) * s1, bx, bz, S[o + 4], S[o + 5]); this.currentOwner = prev; }
      res = { x, z, dx: dx / L, dz: dz / L, hw, top: S[o + 4] };
    }
    return res;
  }

  // Push a vertical cylinder (feet at y, height `tall`) out of walls. Mutates p {x, z}.
  resolve(p, r, y, tall = 1.7) {
    let hit = false;
    const S = this.segs, P = this.posts;
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const i0 = this._ci(p.x - r), i1 = this._ci(p.x + r), j0 = this._cj(p.z - r), j1 = this._cj(p.z + r);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const k = j * this.w + i;
        const list = this.cells[k];
        if (list) for (let q = 0; q < list.length; q++) {
          const o = list[q] * 6;
          if (y > S[o + 4] - 0.3 || y + tall < S[o + 5]) continue;
          const ax = S[o], az = S[o + 1], dx = S[o + 2] - ax, dz = S[o + 3] - az;
          const l2 = dx * dx + dz * dz;
          let t = l2 > 0 ? ((p.x - ax) * dx + (p.z - az) * dz) / l2 : 0;
          t = t < 0 ? 0 : t > 1 ? 1 : t;
          const ex = p.x - (ax + dx * t), ez = p.z - (az + dz * t);
          const d2 = ex * ex + ez * ez;
          if (d2 >= r * r) continue;
          const d = Math.sqrt(d2);
          if (d > 1e-5) { p.x += (ex / d) * (r - d); p.z += (ez / d) * (r - d); }
          else { const l = Math.sqrt(l2) || 1; p.x += (-dz / l) * r; p.z += (dx / l) * r; }
          moved = hit = true;
        }
        const pl = this.postCells[k];
        if (pl) for (let q = 0; q < pl.length; q++) {
          const o = pl[q] * 4;
          if (y > P[o + 3]) continue;
          const ex = p.x - P[o], ez = p.z - P[o + 1], rr = r + P[o + 2];
          const d2 = ex * ex + ez * ez;
          if (d2 >= rr * rr || d2 < 1e-10) continue;
          const d = Math.sqrt(d2);
          p.x += (ex / d) * (rr - d); p.z += (ez / d) * (rr - d);
          moved = hit = true;
        }
      }
      if (!moved) break;
    }
    return hit;
  }

  // Nearest tree trunk (or other thick post) along a ray, so the camera can stay in front of it.
  raycastPosts(ox, oz, dx, dz, maxD, heightAt) {
    const P = this.posts;
    let best = maxD;
    const seen = new Set(), step = this.cell * 0.5;
    for (let d = 0; d <= maxD + step; d += step) {
      for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const k = this._cj(oz + dz * d + b * 1.5) * this.w + this._ci(ox + dx * d + a * 1.5);
        if (seen.has(k)) continue;
        seen.add(k);
        const list = this.postCells[k];
        if (!list) continue;
        for (let q = 0; q < list.length; q++) {
          const o = list[q] * 4, r = P[o + 2];
          if (r < 0.2) continue;                       // lamp posts and the like are too thin to matter
          const t = (P[o] - ox) * dx + (P[o + 1] - oz) * dz;
          if (t < 0.6 || t >= best) continue;
          const px = ox + dx * t - P[o], pz = oz + dz * t - P[o + 1];
          if (px * px + pz * pz > (r + 0.3) * (r + 0.3)) continue;
          if (heightAt && heightAt(t) > P[o + 3] + 3) continue;
          best = t - r;
        }
      }
    }
    return best;
  }

  // Nearest wall hit along a ray on the ground plane. heightAt(t) gives the ray's height at
  // distance t so that walls lower than the ray are ignored. Returns distance or maxD.
  raycast(ox, oz, dx, dz, maxD, heightAt) {
    const S = this.segs;
    let best = maxD;
    this.hitSeg = -1;
    const step = this.cell * 0.5;
    const seen = new Set();
    for (let d = 0; d <= maxD + step; d += step) {
      const k = this._cj(oz + dz * d) * this.w + this._ci(ox + dx * d);
      if (seen.has(k)) continue;
      seen.add(k);
      const list = this.cells[k];
      if (!list) continue;
      for (let q = 0; q < list.length; q++) {
        const o = list[q] * 6;
        const ax = S[o], az = S[o + 1], ex = S[o + 2] - ax, ez = S[o + 3] - az;
        const den = dx * ez - dz * ex;
        if (Math.abs(den) < 1e-9) continue;
        const t = ((ax - ox) * ez - (az - oz) * ex) / den;
        const u = ((ax - ox) * dz - (az - oz) * dx) / den;
        if (t < 0.05 || t >= best || u < 0 || u > 1 || S[o + 4] < 2.4) continue;
        const hy = heightAt ? heightAt(t) : 1;
        if (hy > S[o + 4] || hy < S[o + 5]) continue;
        best = t; this.hitSeg = list[q];
      }
    }
    return best;
  }
}
