#!/bin/bash
# Downloads the OpenStreetMap extract used by tools/build-world.mjs into tools/osm-cache/.
# Run from the harvard-sim folder: bash tools/fetch-osm.sh
cd "$(dirname "$0")/osm-cache" 2>/dev/null || { mkdir -p "$(dirname "$0")/osm-cache" && cd "$(dirname "$0")/osm-cache"; }
# bbox: S 42.3600 N 42.3850  W -71.1330 E -71.1070 ; tile 5 rows x 4 cols
S=42.3600; N=42.3850; W=-71.1330; E=-71.1070; ROWS=5; COLS=4
for r in $(seq 0 $((ROWS-1))); do for c in $(seq 0 $((COLS-1))); do
  s=$(python3 -c "print(round($S+($N-$S)*$r/$ROWS,6))"); n=$(python3 -c "print(round($S+($N-$S)*($r+1)/$ROWS,6))")
  w=$(python3 -c "print(round($W+($E-$W)*$c/$COLS,6))"); e=$(python3 -c "print(round($W+($E-$W)*($c+1)/$COLS,6))")
  f="tile_${r}_${c}.json"
  [ -s "$f" ] && continue
  for try in 1 2 3; do
    code=$(curl -sS -m 120 -A "campus-map-builder/1.0" -H "Accept: application/json" -o "$f" -w "%{http_code}" "https://api.openstreetmap.org/api/0.6/map.json?bbox=$w,$s,$e,$n")
    echo "$f $code $(stat -c %s $f)"
    [ "$code" = "200" ] && break; rm -f "$f"; sleep 5
  done
  sleep 1
done; done
