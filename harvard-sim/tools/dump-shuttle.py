"""Dump shuttle stops and route shapes to tools/shuttle.json for the world builder.

Run from the repository root (it reuses ridesystems_client.py):

    python3 harvard-sim/tools/dump-shuttle.py
"""
import json
import os
import sys
import types

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, ROOT)

# The client imports FastAPI and the M2 client only for the web app; neither is needed here.
if "fastapi" not in sys.modules:
    try:
        import fastapi  # noqa: F401
    except ImportError:
        stub = types.ModuleType("fastapi")
        stub.HTTPException = type("HTTPException", (Exception,), {})
        sys.modules["fastapi"] = stub
sys.modules.setdefault("m2_client", types.ModuleType("m2_client"))

import ridesystems_client as rs  # noqa: E402

md = rs._build_mapdata()
stops = md.stops.values() if isinstance(md.stops, dict) else md.stops
out = {
    "stops": [{"id": str(s.id), "name": s.name, "lat": s.latitude, "lng": s.longitude} for s in stops],
    "routes": [],
}
for r in rs.get_routes():
    rid = str(getattr(r, "myid", getattr(r, "id", None)))
    out["routes"].append({
        "id": rid, "name": r.name, "color": getattr(r, "color", None),
        "shape": rs.get_route_shape(rid), "stopCoords": rs.get_route_stop_coords(rid),
    })
dest = os.path.join(os.path.dirname(os.path.abspath(__file__)), "shuttle.json")
with open(dest, "w") as f:
    json.dump(out, f)
print(f"wrote {dest}: {len(out['stops'])} stops, {len(out['routes'])} routes")
