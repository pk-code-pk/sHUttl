# Harvard Simulator

A walkable, stylised 1:1 Harvard campus that runs in the browser: the Yard, the River Houses,
the Quad, the Law and Divinity Schools, Allston and the Charles. Unofficial student project, not
affiliated with or endorsed by Harvard University.

## What is in it

- About 4,900 buildings from OpenStreetMap footprints. Wall heights, roof shapes, ridge directions
  and towers-on-podiums are measured from the 2021 USGS LiDAR survey; windows are procedural and
  light up at night.
- Hand-built landmarks: John Harvard (rub the shoe), Widener's steps and colonnade, Memorial
  Church's steeple, Memorial Hall's tower, the House cupolas, the Yard gates, Harvard Stadium.
- The Charles with its bridges, four seasons and three times of day, and about 15,000 trees, each
  standing where the LiDAR survey found a crown and as tall as it measured.
- The real shuttle network: nine routes and 24 stops from the public Harvard shuttle feed. Board
  at a stop, ride, get off anywhere. Stops show when the next bus is due.
- 61 places to discover, a 13-item bucket list, a map with fast travel, rooftop elevators and an
  umbrella to float back down, a bike, turkeys, and Remy the cat somewhere in the Yard.
- Keyboard and mouse, or touch (joystick and buttons). Progress is kept in the browser.

### The secret

There is a hidden mode. Type `veritas`, rub John Harvard's shoe after dark, or tap the
inscription on the menu five times, and you become the Night Proctor: mortarboard, mask and
academic gown. Yale pranksters are loose on campus (painting the statue blue, stealing the Game
ball, hoisting a banner on Memorial Hall) and blue beams mark where.

- **Grapple**: look at a building and press `F` to zip to its roof. Hold jump on arrival to launch.
- **Glide**: hold jump in the air to spread the gown. Hold `Shift` to dive, release to swoop up.
- **Brawl**: click or `J` to strike (you lunge to the nearest prankster), right click or `K` to
  counter when one flashes a warning. Combos hit harder; gliding into someone flattens them.

Once found, `N` or the "After dark" menu row switches it on and off. The code is in `src/night.js`.

### Everyday moves

Double jump, hold jump against any wall to climb it, `F` to grapple to a ledge (Moves: Fun),
`V` for first person. Time is "Live" by default: the sun follows the real hour in Cambridge and
the sky follows the real weather when the page can reach open-meteo.com. The List panel has
timed runs (Late for class, Gate crawl, River loop, House crawl) with personal bests.

### Other people on campus

`server/` is a small presence relay (Node, one dependency). With it running, players see each
other with name tags, can say one of eight preset phrases (keys 1 to 8; there is no free text,
so nothing to moderate) and play tag (`Y` to become "it"). Nothing is stored.

```
cd server && npm install && npm start        # listens on $PORT, default 8787
```

Host it anywhere that runs Node and allows WebSockets, then put its `wss://` address in
`src/config.js` and rebuild. For a quick try: `http://localhost:5173/?server=ws://localhost:8787`.
Without a server the game is simply single-player.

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
pip install laspy lazrs numpy
python3 tools/fetch-lidar.py            # USGS LiDAR -> tools/lidar-cache/ (about 250 MB, optional)
npm run world                           # -> data/world.json  (add `-- --svg` for a debug map)
```

The LiDAR step is optional: without `tools/lidar-cache/` the builder falls back to map tags and
guessed heights and scatters trees itself. With it, every footprint gets its surveyed eave height,
roof rise and roof type, flat buildings that step up get an outline per level, and trees are
placed on the surveyed canopy peaks at their measured heights. The ground itself stays flat.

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

Map data © OpenStreetMap contributors, available under the Open Database License. Building and
tree heights from the USGS 3D Elevation Program (MA_CentralEastern_1_2021 LiDAR, public domain).
