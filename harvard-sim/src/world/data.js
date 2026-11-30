import { unpackPts, ringBounds, ringCentroid, ringArea, orientedBox, pointInPoly, makeGrid, fillRings, strokeLine, gridAt } from '../shared/geom.js';

// Turns the compact world.json into runtime structures.
export function decodeWorld(raw) {
  const names = raw.names;
  const [x0, z0, x1, z1] = raw.bounds;
  const world = { bounds: { x0, z0, x1, z1 }, names };

  world.buildings = raw.buildings.map((b, i) => {
    const ring = unpackPts(b.r);
    const o = {
      i, ring, holes: (b.o || []).map(unpackPts), h: b.h, minH: b.m || 0, cat: b.c, name: b.n ? names[b.n] : '',
      roof: b.rs || '', roofH: b.rh || 0, hv: !!b.hv, col: b.col || '', mat: b.mat || '', rc: b.rc || '',
      bounds: ringBounds(ring), area: Math.abs(ringArea(ring)),
    };
    const c = ringCentroid(ring);
    o.cx = c[0]; o.cz = c[1];
    return o;
  });
  world.buildingByName = new Map();
  for (const b of world.buildings) {
    if (!b.name) continue;
    const cur = world.buildingByName.get(b.name);
    if (!cur || cur.area < b.area) world.buildingByName.set(b.name, b);
  }

  const line = (r) => ({ p: unpackPts(r.p), k: r.k, w: r.w, name: r.n ? names[r.n] : '', bridge: !!(r.f & 1), oneway: !!(r.f & 2), major: !!(r.f & 4) });
  world.roads = raw.roads.map(line);
  world.paths = raw.paths.map(line);
  world.areas = raw.areas.map((a) => ({ k: a.k, ring: unpackPts(a.r), holes: (a.o || []).map(unpackPts), name: a.n ? names[a.n] : '', sport: a.s || '' }));
  world.water = raw.water.map((w) => ({ ring: unpackPts(w.r), pool: !!w.pool }));
  world.decks = raw.decks.map((d) => ({ ring: unpackPts(d.r), name: d.n, pier: !!d.pier }));
  world.bridgeLines = raw.bridgeLines.map((b) => ({ p: unpackPts(b.p), w: b.w, pier: !!b.pier }));
  world.barriers = raw.barriers.map((b) => ({ k: b.k, p: unpackPts(b.p) }));
  world.stadiums = raw.stadiums.map((s) => ({ name: s.n, ring: unpackPts(s.r) }));
  // The stadium is modelled by hand, so drop the footprints mapped inside it.
  for (const st of world.stadiums) for (const b of world.buildings) if (pointInPoly(b.cx, b.cz, st.ring, null)) b.skip = true;
  world.trees = [];
  for (let i = 0; i < raw.trees.length; i += 4) world.trees.push({ x: raw.trees[i] / 10, z: raw.trees[i + 1] / 10, kind: raw.trees[i + 2], size: raw.trees[i + 3] / 100 });
  world.pois = raw.pois;
  world.shops = raw.shops;
  world.landmarks = raw.landmarks.map((l) => ({ id: l.id, name: l.n, x: l.x, z: l.z, r: l.r, blurb: l.t, group: l.g, building: l.b }));
  world.shuttle = {
    stops: raw.shuttle.stops.map((s) => ({ id: s.id, name: s.n, x: s.x, z: s.z })),
    routes: raw.shuttle.routes.map((r) => ({ id: r.id, name: r.n, color: r.c, line: unpackPts(r.p), stopPts: r.s })),
  };

  // 1 m raster: bit 1 = open water, bit 2 = bridge deck or pier.
  const g = makeGrid(x0, z0, x1, z1, 1);
  for (const w of world.water) if (!w.pool) fillRings(g, [w.ring], 1, true);
  for (const d of world.decks) fillRings(g, [d.ring], 2, true);
  for (const b of world.bridgeLines) strokeLine(g, b.p, b.w, 2, true);
  world.surface = g;
  world.isWater = (x, z) => (gridAt(g, x, z) & 3) === 1;
  world.isRiver = (x, z) => (gridAt(g, x, z) & 1) === 1;
  world.isDeck = (x, z) => (gridAt(g, x, z) & 2) === 2;
  world.inBounds = (x, z, m = 0) => x > x0 + m && x < x1 - m && z > z0 + m && z < z1 - m;
  return world;
}

export function obbOf(b) {
  if (b.obb === undefined) b.obb = orientedBox(b.ring) || null;
  return b.obb;
}

export { pointInPoly };
