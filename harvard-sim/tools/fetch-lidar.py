#!/usr/bin/env python3
"""Download the USGS 3DEP LiDAR points covering the campus and rasterise them at 1 m.

    pip install laspy lazrs numpy
    python3 tools/fetch-lidar.py [cache-dir]

Source: USGS 3DEP "MA_CentralEastern_1_2021" (public domain), read from the public Entwine
point tile bucket. Output: <cache-dir>/roof.bin, canopy.bin (1 m rasters of height above ground, decimetres, int16)
and lidar.json (grid header + tree tops), read by tools/build-world.mjs.
"""
import json, math, os, sys, subprocess, concurrent.futures as cf
import numpy as np, laspy

BASE = 'https://usgs-lidar-public.s3.amazonaws.com/MA_CentralEastern_1_2021'
CACHE = sys.argv[1] if len(sys.argv) > 1 else 'tools/lidar-cache'
DEPTH = int(os.environ.get('DEPTH', 10))
LAT0, LON0 = 42.3744, -71.117
S, N, W, E = 42.36, 42.385, -71.133, -71.107
R = 6378137.0
M_LAT = 111132.0                                  # the same projection as src/shared/geom.js
M_LON = 111320.0 * math.cos(math.radians(LAT0))
MARGIN = 100

def merc(lat, lon): return R * math.radians(lon), R * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
def get(url, dest):
    if os.path.exists(dest) and os.path.getsize(dest) > 0: return dest
    for i in range(5):
        r = subprocess.run(['curl', '-sf', '-m', '120', '-o', dest + '.part', url])
        if r.returncode == 0: os.replace(dest + '.part', dest); return dest
    raise RuntimeError('failed ' + url)

os.makedirs(CACHE + '/h', exist_ok=True); os.makedirs(CACHE + '/d', exist_ok=True)
ept = json.load(open(get(BASE + '/ept.json', CACHE + '/ept.json')))
bx0, by0, bz0, bx1, by1, bz1 = ept['bounds']
dlat, dlon = MARGIN / M_LAT, MARGIN / M_LON
qx0, qy0 = merc(S - dlat, W - dlon); qx1, qy1 = merc(N + dlat, E + dlon)

def nb(d, x, y, z):
    s = (bx1 - bx0) / 2 ** d
    return bx0 + x * s, by0 + y * s, bz0 + z * s, s
def hits(key):
    d, x, y, z = map(int, key.split('-')); a, b, c, s = nb(d, x, y, z)
    return a < qx1 and a + s > qx0 and b < qy1 and b + s > qy0

nodes = []
def walk(root):
    h = json.load(open(get(f'{BASE}/ept-hierarchy/{root}.json', f'{CACHE}/h/{root}.json')))
    for k, n in h.items():
        if not hits(k) or int(k.split('-')[0]) > DEPTH: continue
        if n == -1:
            if k != root: walk(k)
        elif n > 0: nodes.append((k, n))
walk('0-0-0-0')
print(f'{len(nodes)} nodes, {sum(n for _, n in nodes) / 1e6:.1f} M points before clipping', flush=True)
if os.environ.get('COUNT'): sys.exit()

with cf.ThreadPoolExecutor(12) as ex:
    list(ex.map(lambda kn: get(f'{BASE}/ept-data/{kn[0]}.laz', f'{CACHE}/d/{kn[0]}.laz'), nodes))
print('downloaded', flush=True)

# world frame: x east, z south, metres from (LAT0, LON0); raster cell = 1 m
wx0 = (W - LON0) * M_LON - MARGIN; wz0 = -(N - LAT0) * M_LAT - MARGIN
GW = int((E - W) * M_LON + 2 * MARGIN) + 1; GH = int((N - S) * M_LAT + 2 * MARGIN) + 1
ground = np.full((GH, GW), np.inf, np.float32)      # lowest ground return
top = np.full((GH, GW), -np.inf, np.float32)        # highest non-noise return
bld = np.full((GH, GW), -np.inf, np.float32)        # highest building-class return
veg = np.full((GH, GW), -np.inf, np.float32)        # highest medium/high vegetation return (canopy)
last = np.full((GH, GW), -np.inf, np.float32)       # highest last-return (solid surfaces)
classes = {}
for i, (k, n) in enumerate(nodes):
    las = laspy.read(f'{CACHE}/d/{k}.laz')
    X = np.asarray(las.x); Y = np.asarray(las.y); Z = np.asarray(las.z).astype(np.float32)
    lon = np.degrees(X / R); lat = np.degrees(2 * np.arctan(np.exp(Y / R)) - math.pi / 2)
    gx = np.floor((lon - LON0) * M_LON - wx0).astype(np.int32); gz = np.floor(-(lat - LAT0) * M_LAT - wz0).astype(np.int32)
    c = np.asarray(las.classification); rn = np.asarray(las.return_number); nr = np.asarray(las.number_of_returns)
    ok = (gx >= 0) & (gx < GW) & (gz >= 0) & (gz < GH) & (c != 7) & (c != 18)
    for u, m in zip(*np.unique(c[ok], return_counts=True)): classes[int(u)] = classes.get(int(u), 0) + int(m)
    def put(arr, mask, fn):
        m = ok & mask
        fn.at(arr, (gz[m], gx[m]), Z[m])
    put(ground, c == 2, np.minimum)
    put(top, c != 9, np.maximum)
    put(bld, c == 6, np.maximum)
    put(veg, (c == 4) | (c == 5), np.maximum)
    put(last, (rn == nr) & (c != 9), np.maximum)
    if i % 100 == 0: print(i, len(nodes), flush=True)
print('classes', classes)
np.savez_compressed(CACHE + '/rasters.npz', ground=ground, top=top, bld=bld, veg=veg, last=last, origin=np.array([wx0, wz0]))
print('saved', GW, GH)

# ---- heights above ground, as the world builder wants them ---------------------------------------
# Ground under buildings and dense canopy has no returns: grow it in from the edges.
dem = np.where(np.isfinite(ground), ground, np.nan)
for it in range(400):
    hole = np.isnan(dem)
    if not hole.any(): break
    p = np.pad(dem, 1, constant_values=np.nan)
    stack = np.stack([p[:-2, 1:-1], p[2:, 1:-1], p[1:-1, :-2], p[1:-1, 2:]])
    cnt = np.sum(~np.isnan(stack), axis=0)
    fill = np.nansum(stack, axis=0) / np.maximum(cnt, 1)
    dem = np.where(hole & (cnt > 0), fill, dem)
def box(a, r):                                   # mean over a (2r+1)^2 window
    p = np.pad(a, r, mode='edge'); out = np.zeros_like(a)
    for i in range(2 * r + 1):
        for j in range(2 * r + 1): out += p[i:i + a.shape[0], j:j + a.shape[1]]
    return out / (2 * r + 1) ** 2
dem = box(dem.astype(np.float32), 2)
bh = np.where(np.isfinite(bld), bld - dem, 0); bh[bh < 0] = 0          # roof height above ground
ch = np.where(np.isfinite(veg), veg - dem, 0); ch[ch < 2] = 0          # canopy height above ground
ch[ch > 45] = 0
def dm(a): return np.clip(np.round(a * 10), 0, 32767).astype('<i2')
dm(bh).tofile(CACHE + '/roof.bin'); dm(ch).tofile(CACHE + '/canopy.bin')

# ---- tree tops: local maxima of the smoothed canopy, in a window that grows with the tree ----------
sm = box(ch.astype(np.float32), 1)
def maxf(a, r):
    p = np.pad(a, r, constant_values=0); out = np.zeros_like(a)
    for i in range(2 * r + 1):
        for j in range(2 * r + 1): np.maximum(out, p[i:i + a.shape[0], j:j + a.shape[1]], out=out)
    return out
m2, m3, m4 = maxf(sm, 2), maxf(sm, 3), maxf(sm, 4)
win = np.where(sm < 8, m2, np.where(sm < 15, m3, m4))
peak = (sm >= 3.5) & (sm >= win - 1e-4)
zz, xx = np.nonzero(peak)
hh = maxf(ch.astype(np.float32), 1)[zz, xx]      # the tree is as tall as its highest return near the top
# crown radius: how far the canopy stays above 60% of the top, sampled along 8 spokes
rad = np.zeros(len(zz), np.float32)
for k, (dz, dx) in enumerate([(0, 1), (1, 1), (1, 0), (1, -1), (0, -1), (-1, -1), (-1, 0), (-1, 1)]):
    alive = np.ones(len(zz), bool); reach = np.zeros(len(zz), np.float32); step = math.hypot(dz, dx)
    for s in range(1, 10):
        z2 = np.clip(zz + dz * s, 0, GH - 1); x2 = np.clip(xx + dx * s, 0, GW - 1)
        alive &= sm[z2, x2] >= 0.6 * sm[zz, xx]
        reach = np.where(alive, s * step, reach)
    rad += reach / 8
trees = [[round(float(wx0 + x + 0.5), 1), round(float(wz0 + z + 0.5), 1), round(float(h), 1), round(float(r), 1)] for z, x, h, r in zip(zz, xx, hh, rad)]
json.dump({'source': 'USGS 3DEP MA_CentralEastern_1_2021', 'origin': [wx0, wz0], 'w': GW, 'h': GH, 'cell': 1, 'unit': 0.1, 'trees': trees}, open(CACHE + '/lidar.json', 'w'))
print(f'tree tops: {len(trees)}; canopy covers {100 * (ch > 0).mean():.0f}% of the map; roofs {100 * (bh > 2).mean():.0f}%')
