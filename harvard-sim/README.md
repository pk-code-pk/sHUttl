# Harvard Simulator

A walkable, stylised 1:1 Harvard campus that runs in the browser: the Yard, the River Houses,
the Quad, the Law and Divinity Schools, Allston and the Charles. Unofficial student project, not
affiliated with or endorsed by Harvard University.

## What is in it

- About 4,900 buildings from OpenStreetMap footprints, with heights, pitched roofs and
  procedural windows that light up at night.
- Hand-built landmarks: John Harvard (rub the shoe), Widener's steps and colonnade, Memorial
  Church's steeple, Memorial Hall's tower, the House cupolas, the Yard gates, Harvard Stadium.
- The Charles with its bridges, 6,600 trees, four seasons and three times of day.
- The real shuttle network: nine routes and 24 stops from the public Harvard shuttle feed. Board
  at a stop, ride, get off anywhere. Stops show when the next bus is due.
- 61 places to discover, a 13-item bucket list, a map with fast travel, rooftop elevators and an
  umbrella to float back down, a bike, turkeys, and Remy the cat somewhere in the Yard.
- Keyboard and mouse, or touch (joystick and buttons). Progress is kept in the browser.

## Run it

```
npm install
npm run dev      # http://localhost:5173, rebuilds on change
npm run build    # production build in dist/
```

`dist/` is a plain static site. Deploy it anywhere; `vercel.json` is set up so that pointing
Vercel at this folder works with no further settings.

## Rebuild the map data

`data/world.json` is generated and committed. To regenerate it:

```
bash tools/fetch-osm.sh                 # OpenStreetMap extract -> tools/osm-cache/
python3 tools/dump-shuttle.py           # shuttle stops and routes -> tools/shuttle.json
npm run world                           # -> data/world.json  (add `-- --svg` for a debug map)
```

Landmarks, their blurbs and the height overrides live in `tools/landmarks.mjs`.

## Layout

```
src/main.js            boot, game loop, discoveries, bucket list
src/player.js          movement, gliding, bike, third-person camera
src/world/             buildings, ground and river, trees, props, landmarks, collision, seasons
src/shuttle.js         buses on the real routes
src/npc.js             students, tourists, turkeys, Remy
src/ui.js, src/map.js  HUD, menus, minimap and full map
tools/                 world builder and bundler
```

Map data © OpenStreetMap contributors, available under the Open Database License.
