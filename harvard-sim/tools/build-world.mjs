// Offline world builder: OpenStreetMap extract + shuttle routes -> data/world.json
//
//   node tools/build-world.mjs
//
// Input:  tools/osm-cache/tile_*.json  (OSM API 0.6 /map.json responses, see tools/fetch-osm.sh)
//         tools/shuttle.json           (routes + stops dumped from the shuttle feed)
// Output: data/world.json              (compact, decimetre-quantised, origin near the Yard)

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  project, ringArea, ringCentroid, pointInRing, pointInPoly, ringBounds, lineLength, simplifyLine,
  simplifyRing, dedupe, pointAlong, makeGrid, gridAt, fillRings, strokeLine, rng, hash01, packPts, orientedBox,
} from '../src/shared/geom.js';
import { LANDMARKS, HEIGHTS } from './landmarks.mjs';

const ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const BBOX = { s: 42.36, n: 42.385, w: -71.133, e: -71.107 };
const [X0, Z1] = project(BBOX.s, BBOX.w);
const [X1, Z0] = project(BBOX.n, BBOX.e);
const MARGIN = 80;

// ---- LiDAR (optional) -----------------------------------------------------------------------
// tools/fetch-lidar.py leaves 1 m rasters of measured roof and canopy height above ground, plus a
// list of tree tops. With them, buildings and trees get their surveyed heights; without them the
// builder falls back to map tags and guesses.
const LIDAR_DIR = process.env.LIDAR_CACHE || path.join(ROOT, 'tools/lidar-cache');
let lidar = null;
if (!process.env.NO_LIDAR && fs.existsSync(path.join(LIDAR_DIR, 'lidar.json'))) {
  const rd = (f) => { const b = fs.readFileSync(path.join(LIDAR_DIR, f)); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  lidar = { ...JSON.parse(fs.readFileSync(path.join(LIDAR_DIR, 'lidar.json'), 'utf8')), roof: rd('roof.bin'), canopy: rd('canopy.bin') };
  console.log(`lidar: ${lidar.source}, ${lidar.w} x ${lidar.h} m, ${lidar.trees.length} tree tops`);
} else console.log('lidar: none (run tools/fetch-lidar.py for surveyed heights)');
const lidarAt = (arr, x, z) => {
  const i = Math.floor(x - lidar.origin[0]), j = Math.floor(z - lidar.origin[1]);
  return i < 0 || j < 0 || i >= lidar.w || j >= lidar.h ? 0 : arr[j * lidar.w + i] * lidar.unit;
};

// ---- load -------------------------------------------------------------------------------
const nodes = new Map(), ways = new Map(), rels = new Map();
for (const f of fs.readdirSync(path.join(ROOT, 'tools/osm-cache')).filter((f) => f.endsWith('.json')).sort()) {
  for (const e of JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/osm-cache', f), 'utf8')).elements) {
    if (e.type === 'node') nodes.set(e.id, e);
    else if (e.type === 'way') ways.set(e.id, e);
    else rels.set(e.id, e);
  }
}
console.log(`osm: ${nodes.size} nodes, ${ways.size} ways, ${rels.size} relations`);

const xz = new Map();
for (const n of nodes.values()) xz.set(n.id, project(n.lat, n.lon));
const pts = (ids) => ids.map((id) => xz.get(id)).filter(Boolean);
const inWorld = (p, m = MARGIN) => p[0] >= X0 - m && p[0] <= X1 + m && p[1] >= Z0 - m && p[1] <= Z1 + m;
const anyInWorld = (ps, m) => ps.some((p) => inWorld(p, m));
const num = (v) => { const f = parseFloat(v); return Number.isFinite(f) ? f : undefined; };
const r1 = (v) => Math.round(v * 10) / 10;

function stitch(wayIds) {
  const segs = wayIds.map((id) => ways.get(id)?.nodes).filter((a) => a && a.length > 1).map((a) => a.slice());
  const rings = [], open = [];
  while (segs.length) {
    let cur = segs.pop(), changed = true;
    while (cur[0] !== cur[cur.length - 1] && changed) {
      changed = false;
      for (let i = 0; i < segs.length; i++) {
        const s = segs[i], head = cur[0], tail = cur[cur.length - 1];
        if (s[0] === tail) cur = cur.concat(s.slice(1));
        else if (s[s.length - 1] === tail) cur = cur.concat(s.slice(0, -1).reverse());
        else if (s[s.length - 1] === head) cur = s.slice(0, -1).concat(cur);
        else if (s[0] === head) cur = s.slice(1).reverse().concat(cur);
        else continue;
        segs.splice(i, 1); changed = true; break;
      }
    }
    (cur.length >= 4 && cur[0] === cur[cur.length - 1] ? rings : open).push(cur);
  }
  return { rings, open };
}

const closedRing = (ids) => { const p = pts(ids); if (p.length > 1) p.pop(); return dedupe(p); };

// Polygons (outer + holes) for a way or multipolygon relation.
function polygonsOf(el) {
  if (el.type === 'way') {
    if (el.nodes.length < 4 || el.nodes[0] !== el.nodes[el.nodes.length - 1]) return [];
    const r = closedRing(el.nodes);
    return r.length >= 3 ? [{ outer: r, holes: [] }] : [];
  }
  const outerIds = [], innerIds = [];
  for (const m of el.members || []) if (m.type === 'way') (m.role === 'inner' ? innerIds : outerIds).push(m.ref);
  const outers = stitch(outerIds).rings.map(closedRing).filter((r) => r.length >= 3);
  const inners = stitch(innerIds).rings.map(closedRing).filter((r) => r.length >= 3);
  const polys = outers.map((outer) => ({ outer, holes: [] }));
  for (const h of inners) {
    const c = h[0];
    const host = polys.find((p) => pointInRing(c[0], c[1], p.outer));
    if (host) host.holes.push(h);
  }
  return polys;
}

const names = [''], nameIdx = new Map([['', 0]]);
const nameId = (s) => { if (!s) return 0; if (!nameIdx.has(s)) { nameIdx.set(s, names.length); names.push(s); } return nameIdx.get(s); };

// ---- campus polygons (to decide what is a Harvard building) -------------------------------
const campus = [];
for (const el of [...ways.values(), ...rels.values()]) {
  const t = el.tags || {};
  if ((t.amenity === 'university' || t.amenity === 'college') && /harvard|radcliffe/i.test(t.name || t.operator || '')) {
    for (const p of polygonsOf(el)) campus.push(p);
  }
}
const inCampus = (x, z) => campus.some((p) => pointInPoly(x, z, p.outer, p.holes));

// ---- buildings ----------------------------------------------------------------------------
const CAT = {
  university: 'uni', college: 'uni', dormitory: 'uni', school: 'civic', library: 'civic', public: 'civic', civic: 'civic',
  government: 'civic', hospital: 'civic', museum: 'civic', fire_station: 'civic', sports_centre: 'civic', sports_hall: 'civic',
  house: 'res', detached: 'res', semidetached_house: 'res', residential: 'res', terrace: 'res', bungalow: 'res',
  apartments: 'apt', hotel: 'apt',
  retail: 'com', commercial: 'com', office: 'com', supermarket: 'com', kiosk: 'com',
  church: 'church', chapel: 'church', cathedral: 'church', synagogue: 'church', mosque: 'church', temple: 'church',
  industrial: 'ind', warehouse: 'ind', service: 'ind', boathouse: 'boat',
  garage: 'garage', garages: 'garage', shed: 'garage', carport: 'garage', hut: 'garage', roof: 'roof',
  parking: 'parking', stadium: 'civic', grandstand: 'civic',
};
const LEVELS = { uni: 4, civic: 3, res: 2, apt: 3.6, com: 2, church: 3, ind: 2, boat: 2, garage: 1, roof: 1, parking: 3 };

const buildings = [];
function addBuilding(el, poly, part) {
  const t = el.tags || {};
  if (t.location === 'underground' || num(t.layer) < 0) return;
  let outer = simplifyRing(poly.outer, 0.12);
  if (outer.length < 3) return;
  const area = Math.abs(ringArea(outer));
  if (area < 6) return;
  const c = ringCentroid(outer);
  if (!inWorld(c, 40)) return;
  if (ringArea(outer) < 0) outer.reverse();
  const holes = poly.holes.map((h) => simplifyRing(h, 0.12)).filter((h) => h.length >= 3 && Math.abs(ringArea(h)) > 4);
  const kind = t.building && t.building !== 'yes' ? t.building : (t['building:part'] && t['building:part'] !== 'yes' ? t['building:part'] : 'yes');
  let cat = CAT[kind];
  if (!cat) {
    if (t.amenity === 'place_of_worship') cat = 'church';
    else if (t.shop || t.amenity === 'restaurant') cat = 'com';
    else cat = area < 260 ? 'res' : area < 900 ? 'apt' : 'com';
  }
  const name = t.name || '';
  let harvard = cat === 'uni' || /harvard|radcliffe/i.test(`${name} ${t.operator || ''}`) || inCampus(c[0], c[1]);
  if (/lesley|episcopal divinity|school of theology/i.test(`${name} ${t.operator || ''}`)) harvard = false;
  if (harvard && (cat === 'res' || cat === 'apt' || cat === 'com')) cat = 'uni';
  const jitter = hash01(el.id);
  let h = num(t.height);
  let lv = num(t['building:levels']);
  if (h === undefined && HEIGHTS[name] !== undefined) h = HEIGHTS[name];
  if (h === undefined) {
    if (lv === undefined) {
      lv = LEVELS[cat];
      if (cat === 'res') lv = jitter < 0.3 ? 2 : jitter < 0.9 ? 2.5 : 3;
      else if (cat === 'apt') lv = 3 + Math.floor(jitter * 2.2);
      else if (cat === 'uni') lv = 3 + Math.floor(jitter * 2.4);
      else if (cat === 'com') lv = 1 + Math.floor(jitter * 2.6);
    }
    const per = cat === 'uni' || cat === 'civic' ? 3.9 : cat === 'com' ? 3.7 : cat === 'garage' ? 2.8 : 3.2;
    h = lv * per + (cat === 'garage' ? 0 : 0.9);
    if (cat === 'church') h = Math.max(h, 10 + jitter * 3);
    if (cat === 'roof') h = 4.2;
  }
  let minH = num(t.min_height);
  if (minH === undefined && num(t['building:min_level']) !== undefined) minH = num(t['building:min_level']) * 3.4;
  if (cat === 'roof') minH = h - 0.5;
  let roof = t['roof:shape'] || '';
  if (!roof && (cat === 'res' || (cat === 'church' && area < 1500) || (cat === 'garage' && area > 14)) && area < 520) roof = jitter < 0.75 ? 'gabled' : 'hipped';
  if (roof === 'flat') roof = '';
  let roofH = num(t['roof:height']);
  buildings.push({
    id: el.id, outer, holes, area, c, h, minH: minH || 0, cat, name, roof, roofH, harvard, part: !!part,
    colour: t['building:colour'] || '', material: t['building:material'] || '', roofColour: t['roof:colour'] || '',
  });
}
for (const el of [...ways.values(), ...rels.values()]) {
  const t = el.tags || {};
  const isB = t.building && t.building !== 'no';
  const isP = t['building:part'] && t['building:part'] !== 'no';
  if (!isB && !isP) continue;
  if (el.type === 'relation' && t.type !== 'multipolygon') continue;
  for (const poly of polygonsOf(el)) addBuilding(el, poly, !isB && isP);
}
// Simple 3D buildings: parts replace their outline when they cover it, otherwise only parts that
// rise above the outline are kept (towers).
{
  const outlines = buildings.filter((b) => !b.part);
  const drop = new Set();
  const byHost = new Map();
  for (const p of buildings.filter((b) => b.part)) {
    const host = outlines.find((o) => pointInPoly(p.c[0], p.c[1], o.outer, o.holes));
    if (!host) continue;
    if (!byHost.has(host)) byHost.set(host, []);
    byHost.get(host).push(p);
  }
  for (const [host, parts] of byHost) {
    const cover = parts.reduce((s, p) => s + p.area, 0) / host.area;
    if (cover > 0.7) {
      drop.add(host);
      for (const p of parts) { p.harvard = host.harvard; if (!p.name) p.name = host.name; p.cat = host.cat; }
    } else {
      for (const p of parts) {
        if (p.h <= host.h + 1 && !p.minH) drop.add(p);
        else { p.harvard = host.harvard; p.cat = host.cat; if (!p.minH) p.minH = Math.max(0, host.h - 0.5); }
      }
    }
  }
  for (let i = buildings.length - 1; i >= 0; i--) if (drop.has(buildings[i])) buildings.splice(i, 1);
}

// Surveyed roofs. For every footprint the LiDAR returns inside the outline give the wall height,
// how far the roof rises above it, whether that roof is flat, pitched or a mansard, and, where a
// flat building steps up (a tower on a podium, a penthouse), an outline for each step.
const PITCHED_TAGS = new Set(['gabled', 'hipped', 'pyramidal', 'mansard', 'gambrel', 'half-hipped', 'skillion', 'round', 'saltbox']);
const KEEP_HAND = new Set(['Harvard Science Center', 'Harvard Stadium', 'Memorial Hall']);   // built from bespoke geometry
if (lidar) {
  const pct = (a, q) => a[Math.min(a.length - 1, Math.max(0, Math.round(q * (a.length - 1))))];
  const segDist = (x, z, p, q) => {
    const dx = q[0] - p[0], dz = q[1] - p[1], l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (z - p[1]) * dz) / l2));
    return Math.hypot(x - p[0] - dx * t, z - p[1] - dz * t);
  };
  const roofAt = (x, z) => lidarAt(lidar.roof, x, z);
  const count = { measured: 0, flat: 0, pitched: 0, mansard: 0, turned: 0, steps: 0 };
  let dh = 0;
  const report = [], added = [];

  // Stepped flat roofs, worked out on a 1 m grid turned to line up with the building's walls so
  // the outlines come out square to them.
  function steps(b) {
    const o = orientedBox(b.outer);
    if (!o) return null;
    const nx = -o.uz, nz = o.ux, W = Math.ceil(2 * o.hl), H = Math.ceil(2 * o.hw);
    if (W * H > 250000) return null;
    const toWorld = (i, j) => [o.cx + o.ux * (i - o.hl) + nx * (j - o.hw), o.cz + o.uz * (i - o.hl) + nz * (j - o.hw)];
    const g = new Float32Array(W * H);
    const all = [];
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const [x, z] = toWorld(i + 0.5, j + 0.5);
      if (!pointInPoly(x, z, b.outer, b.holes)) continue;
      const h = roofAt(x, z);
      if (h >= 2) { g[j * W + i] = h; all.push(j * W + i); }
    }
    const parts = [];
    const outline = (set) => {
      const next = new Map();
      const edge = (x0, y0, x1, y1) => { const k = x0 + ',' + y0; if (!next.has(k)) next.set(k, []); next.get(k).push([x1, y1]); };
      for (const k of set) {
        const i = k % W, j = (k - i) / W;
        if (i === 0 || !set.has(k - 1)) edge(i, j + 1, i, j);
        if (i === W - 1 || !set.has(k + 1)) edge(i + 1, j, i + 1, j + 1);
        if (j === 0 || !set.has(k - W)) edge(i, j, i + 1, j);
        if (j === H - 1 || !set.has(k + W)) edge(i + 1, j + 1, i, j + 1);
      }
      let best = null, bestA = 0;
      while (next.size) {
        const start = next.keys().next().value;
        const loop = []; let cur = start;
        for (let guard = 0; guard < 100000; guard++) {
          const outs = next.get(cur);
          if (!outs) break;
          const [x, y] = outs.pop();
          if (!outs.length) next.delete(cur);
          loop.push(cur.split(',').map(Number));
          cur = x + ',' + y;
          if (cur === start) break;
        }
        const a = Math.abs(ringArea(loop));
        if (a > bestA) { bestA = a; best = loop; }
      }
      if (!best || bestA < 50) return null;
      // drop collinear points, then take out the one-cell jogs
      let ring = best.filter((p, i) => { const a = best[(i + best.length - 1) % best.length], c = best[(i + 1) % best.length]; return (p[0] - a[0]) * (c[1] - p[1]) !== (p[1] - a[1]) * (c[0] - p[0]); });
      ring = simplifyRing(ring, 1.05).map(([i, j]) => toWorld(i, j));
      // where a step comes within a wall's thickness of the outline, sit it on the outline
      ring = ring.map((p) => {
        let bd = 1.4, q = p;
        for (const r of [b.outer, ...b.holes]) for (let i = 0; i < r.length; i++) {
          const s = r[i], e = r[(i + 1) % r.length], dx = e[0] - s[0], dz = e[1] - s[1], l2 = dx * dx + dz * dz || 1;
          const t = Math.max(0, Math.min(1, ((p[0] - s[0]) * dx + (p[1] - s[1]) * dz) / l2));
          const c = [s[0] + dx * t, s[1] + dz * t], d = Math.hypot(p[0] - c[0], p[1] - c[1]);
          if (d < bd) { bd = d; q = c; }
        }
        return q;
      });
      ring = dedupe(ring, 0.3);
      if (ring.length > 3 && Math.hypot(ring[0][0] - ring[ring.length - 1][0], ring[0][1] - ring[ring.length - 1][1]) < 0.3) ring.pop();
      return ring.length >= 3 && Math.abs(ringArea(ring)) >= 50 ? ring : null;
    };
    const level = (cells, minH, depth) => {
      const hs = cells.map((k) => g[k]).sort((p, q) => p - q), n = hs.length;
      let split = null;
      if (depth < 3 && n >= 120 && pct(hs, 0.95) - pct(hs, 0.05) >= 4.5) {
        // the cut that best separates a low group from a high one
        let pre = 0, total = 0, bestV = 0; for (const h of hs) total += h;
        for (let i = 0; i < n - 1; i++) {
          pre += hs[i];
          if (hs[i + 1] - hs[i] < 0.05) continue;
          const nl = i + 1, nh = n - nl, ml = pre / nl, mh = (total - pre) / nh, v = nl * nh * (mh - ml) ** 2;
          if (v > bestV && nl >= Math.max(40, 0.05 * n) && nh >= Math.max(60, 0.05 * n) && mh - ml >= 4.5) { bestV = v; split = (hs[i] + hs[i + 1]) / 2; }
        }
      }
      if (split === null) return { h: pct(hs, 0.65), kids: [] };
      const low = hs.filter((h) => h <= split), base = pct(low, 0.6);
      const high = new Set(cells.filter((k) => g[k] > split)), kids = [];
      while (high.size) {                                           // connected runs of the high cells
        const seed = high.values().next().value, comp = [seed]; high.delete(seed);
        for (let q = 0; q < comp.length; q++) {
          const k = comp[q], i = k % W;
          for (const m of [i > 0 ? k - 1 : -1, i < W - 1 ? k + 1 : -1, k - W, k + W]) if (m >= 0 && high.has(m)) { high.delete(m); comp.push(m); }
        }
        if (comp.length < 60) continue;
        const ring = outline(new Set(comp));
        if (!ring) continue;
        const sub = level(comp, base, depth + 1);
        kids.push({ ring, minH: base, ...sub });
      }
      return { h: base, kids };
    };
    const root = level(all, 0, 0);
    const walk = (node) => { for (const k of node.kids) { parts.push({ ring: k.ring, h: k.h, minH: k.minH }); walk(k); } };
    walk(root);
    return { h: root.h, parts };
  }

  for (const b of buildings) {
    if (KEEP_HAND.has(b.name) || b.cat === 'roof') continue;
    const rings = [b.outer, ...b.holes];
    const [bx0, bz0, bx1, bz1] = ringBounds(b.outer);
    let cells = [], inside = 0;
    for (let z = Math.floor(bz0) + 0.5; z < bz1; z++) for (let x = Math.floor(bx0) + 0.5; x < bx1; x++) {
      if (!pointInPoly(x, z, b.outer, b.holes)) continue;
      let d = 1e9;
      for (const r of rings) for (let i = 0; i < r.length; i++) d = Math.min(d, segDist(x, z, r[i], r[(i + 1) % r.length]));
      inside++;
      const h = roofAt(x, z);
      if (h >= 2) cells.push([x, z, h, d]);
    }
    if (inside < 3 || cells.length < 0.5 * inside) continue;      // built after the survey, or hidden under trees
    const core = cells.filter((c) => c[3] >= 0.5);                  // cells on the wall line mix roof and ground
    if (core.length >= 6) cells = core;
    const all = cells.map((c) => c[2]).sort((p, q) => p - q);
    const edge = cells.filter((c) => c[3] < 2.2).map((c) => c[2]).sort((p, q) => p - q);
    const top = pct(all, 0.96), med = pct(all, 0.5), eave = edge.length >= 5 ? pct(edge, 0.2) : pct(all, 0.15);
    const rise = top - eave, D = Math.max(...cells.map((c) => c[3]));
    const before = b.h + (b.roofH || 0) * 0.5;
    b.lidar = true; count.measured++;
    if (b.minH > 0) {                                              // a storey held up over a gap: only its top is known
      if (top > b.minH + 1.5) b.h = pct(all, 0.65);
      continue;
    }
    // A pitched roof slopes nearly everywhere; a flat one with plant on top only jumps at the edges.
    let sloped = 0, sampled = 0;
    for (const c of cells) {
      const e = roofAt(c[0] + 1, c[1]), w = roofAt(c[0] - 1, c[1]), s = roofAt(c[0], c[1] + 1), n = roofAt(c[0], c[1] - 1);
      if (e < 2 || w < 2 || s < 2 || n < 2) continue;
      const g = Math.hypot((e - w) / 2, (s - n) / 2);
      sampled++; if (g >= 0.2 && g <= 2.5) sloped++;
    }
    const slopeShare = sampled >= 8 ? sloped / sampled : 0;
    const o = orientedBox(b.outer);
    const steep = b.name === 'Memorial Hall' || b.cat === 'church';
    // ...and it climbs steadily away from the walls, which stacked terraces and rooftop plant do not
    let sd = 0, sh = 0; for (const c of cells) { sd += c[3]; sh += c[2]; }
    sd /= cells.length; sh /= cells.length;
    let cdh = 0, cdd = 0, chh = 0; for (const c of cells) { cdh += (c[3] - sd) * (c[2] - sh); cdd += (c[3] - sd) ** 2; chh += (c[2] - sh) ** 2; }
    const climbs = cdd > 0 && chh > 0 ? cdh / Math.sqrt(cdd * chh) : 0;
    const isPitched = slopeShare >= 0.5 && climbs >= 0.35 && med - eave >= 0.2 * rise && rise >= 1.6 && rise <= (steep ? 30 : 14) && rise / D >= 0.25
      && (eave <= 22 || steep) && cells.length >= 12 && o;
    const flatTop = all.filter((h) => Math.abs(h - med) <= 1).length / all.length;
    const lowEdge = edge.filter((h) => h < med - 1.2).length / Math.max(1, edge.length);
    const isMansard = !isPitched && eave <= 22 && edge.length >= 8 && b.area >= 120 && med - eave >= 1.8 && med - eave <= 7 && flatTop >= 0.4 && lowEdge >= 0.5;
    if (isPitched) {
      // which way does the ridge run? Fit "height falls away from the centre line" along both axes.
      let across = false;
      if (o.hl < 14 && o.hl < o.hw * 2.2) {
        const err = [];
        for (const [fx, fz] of [[o.ux, o.uz], [-o.uz, o.ux]]) {
          let sx = 0, sy = 0, sxx = 0, sxy = 0, syy = 0; const n = cells.length;
          for (const c of cells) { const t = Math.abs((c[0] - o.cx) * fx + (c[1] - o.cz) * fz); sx += t; sy += c[2]; sxx += t * t; sxy += t * c[2]; syy += c[2] * c[2]; }
          const vxx = sxx - sx * sx / n, vxy = sxy - sx * sy / n, vyy = syy - sy * sy / n;
          err.push(vyy - (vxx > 0 ? vxy * vxy / vxx : 0));
        }
        if (err[0] < err[1] * 0.6) across = true;                // the roof falls away along the long axis instead
      }
      const half = across ? o.hl : o.hw, fill = b.area / (4 * o.hl * o.hw);
      const single = !b.holes.length && half < 14 && (fill > 0.62 || b.area < 320);   // one ridge fits (matches the renderer)
      if (single) {
        b.h = Math.max(2.4, eave); b.roofH = Math.max(1.2, Math.min(rise, steep ? 30 : 1.3 * half + 1));
        if (!PITCHED_TAGS.has(b.roof)) b.roof = edge.filter((h) => h > eave + 0.6 * rise).length / Math.max(1, edge.length) >= 0.1 ? 'gabled' : 'hipped';
        if (across) { b.ridgeAcross = true; count.turned++; }
      } else {
        // too big or too irregular for one ridge: a sloped edge all round with a deck on top
        const crest = pct(all, 0.85), r = Math.max(1.2, Math.min(6, crest - eave));
        b.h = Math.max(2.4, eave, crest - r); b.roofH = r;
        if (!PITCHED_TAGS.has(b.roof)) b.roof = 'hipped';
      }
      count.pitched++;
    } else if (isMansard) {
      b.h = Math.max(2.4, eave); b.roofH = med - eave; b.roof = 'mansard'; count.mansard++;
    } else {
      const st = b.area >= 400 ? steps(b) : null;
      b.h = Math.max(2.4, st ? st.h : pct(all, 0.65)); b.roof = 'flat'; b.roofH = undefined; count.flat++;
      if (st) for (const p of st.parts) {
        if (p.h - p.minH < 2.5) continue;
        added.push({
          id: b.id, outer: p.ring, holes: [], area: Math.abs(ringArea(p.ring)), c: ringCentroid(p.ring), h: p.h, minH: p.minH, cat: b.cat, name: b.name,
          roof: 'flat', roofH: undefined, harvard: b.harvard, part: true, colour: b.colour, material: b.material, roofColour: b.roofColour, lidar: true, step: true, host: b,
        });
        count.steps++;
      }
    }
    dh += Math.abs(b.h + (b.roofH || 0) * 0.5 - before);
    if (b.name && b.harvard) report.push(`${b.name}: ${before.toFixed(1)} -> ${b.h.toFixed(1)}${b.roofH ? ' + ' + b.roofH.toFixed(1) + ' ' + b.roof : ' flat'}${added.filter((p) => p.host === b).map((p) => ` [${p.minH.toFixed(0)}-${p.h.toFixed(0)} m over ${p.area.toFixed(0)} m2]`).join('')}`);
  }
  for (const p of added) { if (ringArea(p.outer) < 0) p.outer.reverse(); buildings.push(p); }
  console.log(`lidar roofs: ${count.measured} of ${buildings.length - added.length} footprints measured: ${count.pitched} pitched (${count.turned} ridges turned), ${count.mansard} mansard, ${count.flat} flat with ${count.steps} upper steps; mean change ${(dh / Math.max(1, count.measured)).toFixed(1)} m`);
  if (process.env.LIDAR_REPORT) console.log(report.join('\n'));
}
console.log(`buildings: ${buildings.length} (${buildings.filter((b) => b.harvard).length} Harvard)`);

// ---- highways -----------------------------------------------------------------------------
const ROAD_W = {
  motorway: 12, trunk: 11, primary: 10.5, secondary: 9.5, tertiary: 8.5, residential: 7, unclassified: 7, living_street: 6,
  service: 4, busway: 6.5, motorway_link: 6.5, trunk_link: 6.5, primary_link: 6.5, secondary_link: 6, tertiary_link: 6,
};
const PATH_W = { footway: 2.4, path: 1.8, pedestrian: 5, cycleway: 2.6, steps: 2.6, track: 3, bridleway: 2 };
const roads = [], paths = [], bridgeLines = [];
const highwayNodes = new Map(); // node id -> widest highway width through it (for fence gaps)

function clipLine(line, m = MARGIN) {
  const out = []; let cur = [];
  for (const p of line) {
    if (inWorld(p, m)) cur.push(p);
    else { if (cur.length > 1) out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

for (const w of ways.values()) {
  const t = w.tags || {};
  const hw = t.highway;
  if (!hw) continue;
  if (t.area === 'yes') continue;
  const isRoad = hw in ROAD_W, isPath = hw in PATH_W;
  if (!isRoad && !isPath) continue;
  if (t.tunnel && t.tunnel !== 'building_passage' && t.tunnel !== 'no') continue;
  if (num(t.layer) < 0 || t.indoor === 'yes' || t.location === 'underground') continue;
  if (t.access === 'no' && hw === 'service') continue;
  let width = isRoad ? ROAD_W[hw] : PATH_W[hw];
  const lanes = num(t.lanes);
  if (isRoad && lanes) width = Math.max(width * 0.6, Math.min(lanes * 3.3 + 1.5, 20));
  if (hw === 'service' && (t.service === 'parking_aisle' || t.service === 'driveway')) width = 3.4;
  if (hw === 'footway' && t.footway === 'sidewalk') width = 2.2;
  if (num(t.width) && num(t.width) < 30) width = Math.max(1.2, num(t.width));
  for (const id of w.nodes) highwayNodes.set(id, Math.max(highwayNodes.get(id) || 0, width));
  const bridge = t.bridge && t.bridge !== 'no';
  for (const seg of clipLine(dedupe(pts(w.nodes)))) {
    const line = simplifyLine(seg, isRoad ? 0.25 : 0.2);
    if (line.length < 2) continue;
    const rec = { p: line, w: width, n: t.name || '', bridge };
    if (isRoad) {
      rec.k = hw.endsWith('_link') ? 'link' : hw;
      rec.oneway = t.oneway === 'yes';
      rec.major = ['motorway', 'trunk', 'primary', 'secondary', 'tertiary'].includes(hw);
      roads.push(rec);
    } else {
      rec.k = t.footway === 'crossing' ? 'crossing' : t.footway === 'sidewalk' ? 'sidewalk' : hw;
      paths.push(rec);
    }
    if (bridge) bridgeLines.push({ p: line, w: width + (isRoad ? 2.5 : 1.2) });
  }
}
console.log(`roads: ${roads.length}, paths: ${paths.length}`);

// ---- areas --------------------------------------------------------------------------------
const areas = [];
const stadiums = [];
function areaKind(t) {
  if (t.building || t['building:part']) return null;
  if (t.natural === 'water' || t.waterway === 'riverbank') return null;
  if (t.leisure === 'pitch') return 'pitch';
  if (t.leisure === 'track') return 'track';
  if (t.leisure === 'swimming_pool') return 'pool';
  if (t.leisure === 'playground') return 'playground';
  if (t.leisure === 'garden') return 'garden';
  if (t.leisure === 'park' || t.leisure === 'common' || t.landuse === 'recreation_ground' || t.landuse === 'village_green') return 'park';
  if (t.landuse === 'grass' || t.landuse === 'meadow' || t.natural === 'grassland') return 'grass';
  if (t.landuse === 'flowerbed') return 'flowerbed';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'cemetery';
  if (t.natural === 'wood' || t.landuse === 'forest') return 'wood';
  if (t.natural === 'scrub') return 'scrub';
  if (t.natural === 'sand' || t.natural === 'beach') return 'sand';
  if (t.amenity === 'parking' && t.parking !== 'underground' && t.parking !== 'multi-storey') return 'parking';
  if ((t.highway === 'pedestrian' || t.highway === 'footway') && t.area === 'yes') return 'plaza';
  if (t.place === 'square' && t.area !== 'no') return 'plaza';
  if (t.landuse === 'construction') return 'construction';
  return null;
}
for (const el of [...ways.values(), ...rels.values()]) {
  const t = el.tags || {};
  if (el.type === 'relation' && t.type !== 'multipolygon') continue;
  if (t.leisure === 'stadium' && el.type === 'way') {
    const r = simplifyRing(closedRing(el.nodes), 0.3);
    if (r.length > 8) stadiums.push({ name: t.name || '', r });
    continue;
  }
  const k = areaKind(t);
  if (!k) continue;
  if (num(t.layer) < 0) continue;
  for (const poly of polygonsOf(el)) {
    const outer = simplifyRing(poly.outer, 0.3);
    if (outer.length < 3 || !anyInWorld(outer, 0)) continue;
    const area = Math.abs(ringArea(outer));
    if (area < 4) continue;
    areas.push({
      k, outer, holes: poly.holes.map((h) => simplifyRing(h, 0.3)).filter((h) => h.length >= 3),
      area, n: t.name || '', sport: t.sport || '', surface: t.surface || '',
    });
  }
}
console.log(`areas: ${areas.length}`, Object.entries(areas.reduce((m, a) => ((m[a.k] = (m[a.k] || 0) + 1), m), {})).map((e) => e.join(':')).join(' '));

// ---- water --------------------------------------------------------------------------------
const water = [];
{
  const riverWayCount = new Map();
  for (const el of rels.values()) {
    const t = el.tags || {};
    if (t.type !== 'multipolygon' || !(t.natural === 'water' || t.waterway === 'riverbank')) continue;
    for (const m of el.members) if (m.type === 'way' && m.role !== 'inner') riverWayCount.set(m.ref, (riverWayCount.get(m.ref) || 0) + 1);
  }
  // Ways shared by two water relations are internal seams; drop them and merge the rest.
  const ids = [...riverWayCount].filter(([, c]) => c === 1).map(([id]) => id);
  const { rings, open } = stitch(ids);
  for (const r of rings) water.push({ outer: closedRing(r), holes: [] });
  // The river runs off the edge of the extract, so its banks arrive as open chains. Close them by
  // repeatedly joining the two nearest loose ends (the two banks where the river leaves the map).
  let chains = open.map((c) => dedupe(pts(c)));
  console.log(`water: ${rings.length} closed rings, ${chains.length} open bank chains`);
  while (chains.length) {
    let best = null;
    for (let i = 0; i < chains.length; i++) {
      for (let j = i; j < chains.length; j++) {
        for (const ei of [0, 1]) for (const ej of [0, 1]) {
          if (i === j && ei >= ej) continue;
          const a = ei ? chains[i][chains[i].length - 1] : chains[i][0];
          const b = ej ? chains[j][chains[j].length - 1] : chains[j][0];
          const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
          if (!best || d < best.d) best = { d, i, j, ei, ej };
        }
      }
    }
    if (!best) break;
    const { i, j, ei, ej } = best;
    if (i === j) { water.push({ outer: chains[i], holes: [] }); chains.splice(i, 1); continue; }
    const A = ei ? chains[i] : chains[i].slice().reverse();
    const B = ej ? chains[j].slice().reverse() : chains[j];
    const merged = A.concat(B);
    chains = chains.filter((_, k) => k !== i && k !== j);
    chains.push(merged);
  }
  for (const w of ways.values()) {
    const t = w.tags || {};
    if (t.natural === 'water' && w.nodes[0] === w.nodes[w.nodes.length - 1]) {
      const r = closedRing(w.nodes);
      if (r.length >= 3 && anyInWorld(r, 0)) water.push({ outer: r, holes: [], pool: t.water === 'reflecting_pool' || Math.abs(ringArea(r)) < 1500 });
    }
  }
  for (const w of water) { w.outer = simplifyRing(w.outer, 0.6); if (ringArea(w.outer) < 0) w.outer.reverse(); }
}

// ---- decks: bridges and piers ----------------------------------------------------------------
const decks = [];
for (const el of [...ways.values(), ...rels.values()]) {
  const t = el.tags || {};
  if (t.man_made !== 'bridge' && t.man_made !== 'pier') continue;
  if (el.type === 'way' && el.nodes[0] !== el.nodes[el.nodes.length - 1]) {
    if (t.man_made === 'pier') bridgeLines.push({ p: dedupe(pts(el.nodes)), w: num(t.width) || 2.5, pier: true });
    continue;
  }
  for (const poly of polygonsOf(el)) {
    if (anyInWorld(poly.outer, 0)) decks.push({ r: simplifyRing(poly.outer, 0.2), n: t.name || '', pier: t.man_made === 'pier' });
  }
}
console.log(`decks: ${decks.length} polygons, ${bridgeLines.length} bridge lines`);

// ---- barriers -----------------------------------------------------------------------------
const barriers = [];
for (const w of ways.values()) {
  const t = w.tags || {};
  const k = t.barrier;
  if (!['fence', 'wall', 'hedge', 'retaining_wall', 'city_wall'].includes(k)) continue;
  let cur = [];
  const flush = () => { if (cur.length > 1) for (const seg of clipLine(cur, 0)) barriers.push({ k: k === 'hedge' ? 'hedge' : k === 'fence' ? 'fence' : 'wall', p: seg, h: num(t.height) }); cur = []; };
  const ids = w.nodes;
  for (let i = 0; i < ids.length; i++) {
    const n = nodes.get(ids[i]), p = xz.get(ids[i]);
    if (!p) continue;
    const gapW = highwayNodes.get(ids[i]) || (n.tags && (n.tags.barrier || n.tags.entrance) ? 3 : 0);
    if (!gapW) { cur.push(p); continue; }
    // open a gap: trim back along the line on both sides
    const half = gapW / 2 + 0.6;
    if (cur.length) {
      const last = cur[cur.length - 1];
      const d = Math.hypot(p[0] - last[0], p[1] - last[1]);
      if (d > half + 0.2) cur.push([p[0] + ((last[0] - p[0]) / d) * half, p[1] + ((last[1] - p[1]) / d) * half]);
    }
    flush();
    const nx = xz.get(ids[i + 1]);
    if (nx) {
      const d = Math.hypot(nx[0] - p[0], nx[1] - p[1]);
      if (d > half + 0.2) cur.push([p[0] + ((nx[0] - p[0]) / d) * half, p[1] + ((nx[1] - p[1]) / d) * half]);
    }
  }
  flush();
}
console.log(`barriers: ${barriers.length}`);

// ---- point features ---------------------------------------------------------------------------
const pois = [], shops = [];
for (const n of nodes.values()) {
  const t = n.tags;
  if (!t) continue;
  const p = xz.get(n.id);
  if (!inWorld(p, 0)) continue;
  let k = null;
  if (t.amenity === 'bench') k = 'bench';
  else if (t.highway === 'street_lamp') k = 'lamp';
  else if (t.barrier === 'gate' && t.name) k = 'gate';
  else if (t.barrier === 'bollard') k = 'bollard';
  else if (t.man_made === 'flagpole') k = 'flag';
  else if (t.amenity === 'bicycle_rental') k = 'bikeshare';
  else if (t.amenity === 'bicycle_parking') k = 'rack';
  else if (t.highway === 'traffic_signals') k = 'signal';
  else if (t.amenity === 'post_box') k = 'postbox';
  else if (t.leisure === 'picnic_table') k = 'table';
  else if (t.amenity === 'waste_basket' || t.amenity === 'recycling') k = 'bin';
  else if (t.emergency === 'fire_hydrant') k = 'hydrant';
  else if (t.historic === 'cannon') k = 'cannon';
  else if (t.tourism === 'artwork' || (t.historic === 'memorial' && t.memorial === 'statue')) k = /mural/.test(t.artwork_type || '') ? null : 'statue';
  if (k) {
    const rec = { k, x: r1(p[0]), z: r1(p[1]) };
    if (t.name) rec.n = t.name;
    if (num(t.direction) !== undefined) rec.d = num(t.direction);
    pois.push(rec);
  }
  if (t.name && (t.shop || ['restaurant', 'cafe', 'fast_food', 'bar', 'pub', 'ice_cream', 'bank', 'theatre', 'cinema', 'library', 'pharmacy'].includes(t.amenity) || ['museum', 'hotel', 'gallery'].includes(t.tourism))) {
    shops.push({ n: t.name, x: r1(p[0]), z: r1(p[1]), k: t.amenity || t.tourism || 'shop' });
  }
}
console.log(`pois: ${pois.length}, shops: ${shops.length}`);

// ---- trees ------------------------------------------------------------------------------------
// A 1 m raster of everything a tree must not grow on, then OSM trees + street trees + scatter.
const blocked = makeGrid(X0, Z0, X1, Z1, 1);
for (const b of buildings) fillRings(blocked, [b.outer, ...b.holes], 1);
for (const w of water) fillRings(blocked, [w.outer], 1);
for (const a of areas) if (['pitch', 'parking', 'plaza', 'pool', 'track', 'playground', 'construction', 'sand'].includes(a.k)) fillRings(blocked, [a.outer], 1);
for (const a of areas) if (['grass', 'park', 'garden'].includes(a.k)) fillRings(blocked, [a.outer], 0); // lawns mapped inside squares
for (const a of areas) if (['pitch', 'pool', 'track', 'playground', 'sand'].includes(a.k)) fillRings(blocked, [a.outer], 1);
for (const b of buildings) fillRings(blocked, [b.outer, ...b.holes], 1);
for (const w of water) fillRings(blocked, [w.outer], 1);
for (const s of stadiums) fillRings(blocked, [s.r], 1);
for (const r of roads) strokeLine(blocked, r.p, r.w + 2.4, 1);
for (const p of paths) strokeLine(blocked, p.p, p.w + 1.6, 1);
for (const d of decks) fillRings(blocked, [d.r], 1);
const isBlocked = (x, z, rad = 1.2) => gridAt(blocked, x, z) || gridAt(blocked, x + rad, z) || gridAt(blocked, x - rad, z) || gridAt(blocked, x, z + rad) || gridAt(blocked, x, z - rad);

const trees = [];
const treeCells = new Map();
function addTree(x, z, kind, size, minGap = 5, force = false) {
  if (x < X0 + 2 || x > X1 - 2 || z < Z0 + 2 || z > Z1 - 2) return false;
  if (!force && isBlocked(x, z)) return false;
  if (force && gridAt(blocked, x, z) && buildings.some((b) => Math.abs(b.c[0] - x) < 80 && Math.abs(b.c[1] - z) < 80 && pointInPoly(x, z, b.outer, b.holes))) return false;
  const ci = Math.floor(x / 8), cj = Math.floor(z / 8);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    for (const t of treeCells.get(`${ci + a},${cj + b}`) || []) if (Math.hypot(t[0] - x, t[1] - z) < minGap) return false;
  }
  const rec = [x, z, kind, size];
  trees.push(rec);
  const key = `${ci},${cj}`;
  if (!treeCells.has(key)) treeCells.set(key, []);
  treeCells.get(key).push(rec);
  return true;
}
const rand = rng(1636);
const pickKind = (allowConifer) => { const r = rand(); return allowConifer && r < 0.14 ? 2 : r < 0.6 ? 0 : 1; };
let osmTrees = 0, surveyed = 0;
if (lidar) {
  // Surveyed canopy: every tree stands where the LiDAR found a crown and is as tall as it measured.
  const BASE_H = [13.5, 17, 13.4];                                 // model height of each tree kind at size 1
  const sizeFor = (kind, h) => Math.max(0.42, Math.min(1.7, h / BASE_H[kind]));
  const kindFor = (h) => { const r = rand(); return h > 15 ? (r < 0.72 ? 1 : 0) : h > 10 ? (r < 0.4 ? 1 : 0) : (r < 0.15 ? 1 : 0); };
  const canopyNear = (x, z) => { let m = 0; for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) m = Math.max(m, lidarAt(lidar.canopy, x + a, z + b)); return m; };
  // where a trunk cannot stand: inside buildings, water, courts, and on the carriageway or a path
  const hard = makeGrid(X0, Z0, X1, Z1, 1);
  for (const b of buildings) fillRings(hard, [b.outer, ...b.holes], 1);
  for (const w of water) fillRings(hard, [w.outer], 1);
  for (const a of areas) if (['pitch', 'pool', 'track', 'playground', 'sand', 'construction'].includes(a.k)) fillRings(hard, [a.outer], 1);
  for (const s of stadiums) fillRings(hard, [s.r], 1);
  for (const d of decks) fillRings(hard, [d.r], 1);
  for (const r of roads) strokeLine(hard, r.p, r.w + 0.6, 1);
  for (const p of paths) strokeLine(hard, p.p, p.w + 0.4, 1);
  const walls = makeGrid(X0, Z0, X1, Z1, 1);
  for (const b of buildings) fillRings(walls, [b.outer, ...b.holes], 1);
  // free ground for a trunk: nothing hard underfoot, and no wall within a couple of metres
  const free = (x, z) => {
    if (gridAt(hard, x, z) || gridAt(hard, x + 0.6, z) || gridAt(hard, x - 0.6, z) || gridAt(hard, x, z + 0.6) || gridAt(hard, x, z - 0.6)) return false;
    for (let k = 0; k < 8; k++) if (gridAt(walls, x + Math.cos(k * 0.7854) * 2, z + Math.sin(k * 0.7854) * 2)) return false;
    return true;
  };
  const place = (x, z, kind, size, gap) => {
    if (x < X0 + 2 || x > X1 - 2 || z < Z0 + 2 || z > Z1 - 2) return false;
    if (!free(x, z)) {                                             // the crown's peak hangs over something: find the nearest free ground
      let best = null;
      for (let r = 1; r <= 5 && !best; r++) for (let k = 0; k < 8 * r; k++) {
        const a = (k / (8 * r)) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
        if (free(px, pz)) { best = [px, pz]; break; }
      }
      if (!best) return false;
      [x, z] = best;
    }
    const ci = Math.floor(x / 8), cj = Math.floor(z / 8);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (const t of treeCells.get(`${ci + a},${cj + b}`) || []) if (Math.hypot(t[0] - x, t[1] - z) < gap) return false;
    const rec = [x, z, kind, size];
    trees.push(rec);
    const key = `${ci},${cj}`;
    if (!treeCells.has(key)) treeCells.set(key, []);
    treeCells.get(key).push(rec);
    return true;
  };
  // trees people mapped keep their exact spot and species hint, and take the surveyed height
  for (const n of nodes.values()) {
    if (n.tags?.natural !== 'tree') continue;
    const p = xz.get(n.id), h = canopyNear(p[0], p[1]);
    const kind = n.tags.leaf_type === 'needleleaved' ? 2 : kindFor(h || 9);
    if (place(p[0], p[1], kind, h >= 3.5 ? sizeFor(kind, h) : 0.5 + rand() * 0.2, 2.5)) osmTrees++;
  }
  const MIN_H = +(process.env.TREE_MIN_H || 5.5);
  for (const [x, z, h] of lidar.trees.filter((t) => t[2] >= MIN_H).sort((p, q) => q[2] - p[2])) {
    const kind = h > 7 && h < 20 && rand() < 0.04 ? 2 : kindFor(h);   // the survey cannot tell species: a few conifers, as in the city
    if (place(x, z, kind, sizeFor(kind, h), Math.max(4.5, Math.min(7.5, 3.6 + 0.16 * h)))) surveyed++;
  }
  // shrubs are below what the survey separates from the ground: keep scattering those
  for (const a of areas) {
    if (a.k !== 'scrub') continue;
    const [bx0, bz0, bx1, bz1] = ringBounds(a.outer);
    for (let i = 0, want = Math.round(a.area / 70); i < want * 6 && want > 0; i++) {
      const x = bx0 + rand() * (bx1 - bx0), z = bz0 + rand() * (bz1 - bz0);
      if (pointInPoly(x, z, a.outer, a.holes)) addTree(x, z, 3, 0.85 + rand() * 0.6, 7);
    }
  }
  console.log(`lidar trees: ${surveyed} surveyed crowns + ${osmTrees} mapped trees`);
} else {
  for (const n of nodes.values()) {
    if (n.tags?.natural !== 'tree') continue;
    const p = xz.get(n.id);
    const conifer = n.tags.leaf_type === 'needleleaved';
    addTree(p[0], p[1], conifer ? 2 : pickKind(false), 0.85 + rand() * 0.5, 2.5, true);
  }
  osmTrees = trees.length;
  for (const w of ways.values()) {
    if (w.tags?.natural !== 'tree_row') continue;
    const l = dedupe(pts(w.nodes)), len = lineLength(l);
    for (let d = 0; d <= len; d += 8) { const q = pointAlong(l, d); addTree(q[0], q[1], 0, 0.8 + rand() * 0.4, 4, true); }
  }
  for (const r of roads) {
    if (!['residential', 'tertiary', 'secondary', 'primary', 'living_street', 'unclassified'].includes(r.k) || r.bridge) continue;
    const len = lineLength(r.p);
    for (let d = 6 + rand() * 8; d < len - 4; d += 11 + rand() * 9) {
      const q = pointAlong(r.p, d);
      for (const side of [-1, 1]) {
        if (rand() < 0.3) continue;
        const off = r.w / 2 + 3.3 + rand() * 0.8;
        addTree(q[0] - q[3] * off * side, q[1] + q[2] * off * side, rand() < 0.65 ? 0 : 1, 0.8 + rand() * 0.45, 6);
      }
    }
  }
  const DENSITY = { wood: 40, park: 220, garden: 190, cemetery: 200, grass: 300, scrub: 70 };
  for (const a of areas) {
    const per = DENSITY[a.k];
    if (!per || (a.k === 'grass' && a.area < 180)) continue;
    const [bx0, bz0, bx1, bz1] = ringBounds(a.outer);
    const want = Math.round(a.area / per + rand() * 0.8);
    for (let i = 0, placed = 0; i < want * 8 && placed < want; i++) {
      const x = bx0 + rand() * (bx1 - bx0), z = bz0 + rand() * (bz1 - bz0);
      if (!pointInPoly(x, z, a.outer, a.holes)) continue;
      const kind = a.k === 'scrub' ? 3 : pickKind(a.k !== 'grass');
      if (addTree(x, z, kind, (a.k === 'wood' ? 0.9 : 0.85) + rand() * 0.6, a.k === 'wood' ? 4.5 : 7)) placed++;
    }
  }
  // Leafy back yards across the rest of the city.
  for (let i = 0, want = Math.round(((X1 - X0) * (Z1 - Z0)) / 1500); i < want; i++) {
    const x = X0 + rand() * (X1 - X0), z = Z0 + rand() * (Z1 - Z0);
    addTree(x, z, rand() < 0.2 ? 3 : pickKind(true), 0.7 + rand() * 0.6, 7);
  }
}
console.log(`trees: ${trees.length} (${osmTrees} mapped)`);

// ---- shuttle ------------------------------------------------------------------------------
const shuttleRaw = JSON.parse(fs.readFileSync(path.join(ROOT, 'tools/shuttle.json'), 'utf8'));
const shuttle = {
  stops: shuttleRaw.stops.map((s) => { const p = project(s.lat, s.lng); return { id: s.id, n: s.name.replace('Radcliff ', 'Radcliffe '), x: r1(p[0]), z: r1(p[1]) }; }),
  routes: shuttleRaw.routes.filter((r) => r.shape && r.shape.length > 10).map((r) => {
    const line = simplifyLine(dedupe(r.shape.map(([la, lo]) => project(la, lo)), 0.5), 0.8);
    return { id: r.id, n: r.name, c: r.color, p: packPts(line), s: (r.stopCoords || []).map(([la, lo]) => project(la, lo).map(r1)) };
  }),
};

// ---- landmarks ------------------------------------------------------------------------------
const landmarks = [];
for (const L of LANDMARKS) {
  let x, z, rad = L.r || 0, found = null;
  for (const m of L.match || []) {
    const cands = buildings.filter((b) => b.name === m);
    if (cands.length) { found = cands.sort((a, b) => b.area - a.area)[0]; break; }
  }
  if (found) {
    [x, z] = ringCentroid(found.outer);
    if (!rad) rad = Math.sqrt(found.area) / 2 + 16;
  } else if (L.at) {
    [x, z] = project(L.at[0], L.at[1]);
    if (!rad) rad = 22;
    if (L.match) console.warn(`  landmark "${L.name}": no building match, using fallback coordinates`);
  } else { console.warn(`  landmark "${L.name}" unresolved, skipped`); continue; }
  if (L.at && L.preferAt) [x, z] = project(L.at[0], L.at[1]);
  landmarks.push({ id: L.id, n: L.name, x: r1(x), z: r1(z), r: Math.round(rad), t: L.blurb, g: L.group || '', b: found ? found.name : '' });
}
console.log(`landmarks: ${landmarks.length}`);

// ---- write ----------------------------------------------------------------------------------
const out = {
  v: 1,
  bounds: [r1(X0), r1(Z0), r1(X1), r1(Z1)],
  names,
  buildings: buildings.map((b) => {
    const o = { r: packPts(b.outer), h: r1(b.h), c: b.cat };
    if (b.holes.length) o.o = b.holes.map(packPts);
    if (b.minH) o.m = r1(b.minH);
    if (b.name) o.n = nameId(b.name);
    if (b.roof) o.rs = b.roof;
    if (b.roofH) o.rh = r1(b.roofH);
    if (b.lidar) o.lz = 1;
    if (b.ridgeAcross) o.rx = 1;
    if (b.step) { o.t = 1; o.ho = buildings.indexOf(b.host); }
    if (b.harvard) o.hv = 1;
    if (b.colour) o.col = b.colour;
    if (b.material) o.mat = b.material;
    if (b.roofColour) o.rc = b.roofColour;
    return o;
  }),
  roads: roads.map((r) => ({ p: packPts(r.p), k: r.k, w: r1(r.w), n: nameId(r.n), f: (r.bridge ? 1 : 0) | (r.oneway ? 2 : 0) | (r.major ? 4 : 0) })),
  paths: paths.map((r) => ({ p: packPts(r.p), k: r.k, w: r1(r.w), n: nameId(r.n), f: r.bridge ? 1 : 0 })),
  areas: areas.map((a) => {
    const o = { k: a.k, r: packPts(a.outer) };
    if (a.holes.length) o.o = a.holes.map(packPts);
    if (a.n) o.n = nameId(a.n);
    if (a.sport) o.s = a.sport;
    return o;
  }),
  water: water.map((w) => ({ r: packPts(w.outer), pool: w.pool ? 1 : 0 })),
  decks: decks.map((d) => ({ r: packPts(d.r), n: d.n, pier: d.pier ? 1 : 0 })),
  bridgeLines: bridgeLines.map((b) => ({ p: packPts(b.p), w: r1(b.w), pier: b.pier ? 1 : 0 })),
  barriers: barriers.map((b) => ({ k: b.k, p: packPts(b.p) })),
  stadiums: stadiums.map((s) => ({ n: s.name, r: packPts(s.r) })),
  trees: trees.flatMap((t) => [Math.round(t[0] * 10), Math.round(t[1] * 10), t[2], Math.round(t[3] * 100)]),
  pois, shops, shuttle, landmarks,
};
fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
const json = JSON.stringify(out);
fs.writeFileSync(path.join(ROOT, 'data/world.json'), json);
console.log(`wrote data/world.json  ${(json.length / 1e6).toFixed(2)} MB`);

// ---- debug overview (SVG) ---------------------------------------------------------------------
if (process.argv.includes('--svg')) {
  const s = 0.5, W = (X1 - X0) * s, H = (Z1 - Z0) * s;
  const P = (r) => r.map((p) => `${((p[0] - X0) * s).toFixed(1)},${((p[1] - Z0) * s).toFixed(1)}`).join(' ');
  const COL = { grass: '#9c6', park: '#8b5', garden: '#7b6', pitch: '#5a4', wood: '#484', scrub: '#6a5', parking: '#bbb', plaza: '#dcb', pool: '#6cf', track: '#c75', playground: '#ec8', cemetery: '#9a8', flowerbed: '#e9b', sand: '#ed9', construction: '#ca8' };
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="100%" height="100%" fill="#e8e4da"/>`;
  for (const a of areas) svg += `<polygon points="${P(a.outer)}" fill="${COL[a.k]}"/>`;
  for (const w of water) svg += `<polygon points="${P(w.outer)}" fill="#59c"/>`;
  for (const d of decks) svg += `<polygon points="${P(d.r)}" fill="#987"/>`;
  for (const st of stadiums) svg += `<polygon points="${P(st.r)}" fill="none" stroke="#f0f" stroke-width="1"/>`;
  for (const r of roads) svg += `<polyline points="${P(r.p)}" fill="none" stroke="#666" stroke-width="${r.w * s}"/>`;
  for (const r of paths) svg += `<polyline points="${P(r.p)}" fill="none" stroke="${r.k === 'crossing' ? '#fff' : '#b98'}" stroke-width="${r.w * s}"/>`;
  for (const b of buildings) svg += `<polygon points="${P(b.outer)}" fill="${b.harvard ? '#a33' : '#876'}" fill-opacity="${Math.min(1, 0.45 + b.h / 60)}"/>`;
  for (const b of barriers) svg += `<polyline points="${P(b.p)}" fill="none" stroke="#000" stroke-width="0.5"/>`;
  for (const t of trees) svg += `<circle cx="${(t[0] - X0) * s}" cy="${(t[1] - Z0) * s}" r="1.3" fill="#262"/>`;
  for (const r of shuttle.routes) { const l = []; for (let i = 0; i < r.p.length; i += 2) l.push([r.p[i] / 10, r.p[i + 1] / 10]); svg += `<polyline points="${P(l)}" fill="none" stroke="${r.c}" stroke-width="1.5"/>`; }
  for (const L of landmarks) svg += `<circle cx="${(L.x - X0) * s}" cy="${(L.z - Z0) * s}" r="${L.r * s}" fill="none" stroke="#fc0" stroke-width="1"/><text x="${(L.x - X0) * s}" y="${(L.z - Z0) * s}" font-size="7" text-anchor="middle">${L.n.replace(/&/g, '+')}</text>`;
  svg += '</svg>';
  fs.writeFileSync(path.join(ROOT, 'data/debug.svg'), svg);
  console.log('wrote data/debug.svg');
}
