// Records the launch video by stepping the game one frame at a time (so the footage is smooth
// however slow the machine is) and screenshotting each frame.
//
//   node tools/film.cjs <outDir> [firstShot] [lastShot] [maxFramesPerShot]
//   ffmpeg -framerate 30 -i <outDir>/%05d.jpg -c:v libx264 -pix_fmt yuv420p -crf 18 launch.mp4
//
// END_URL=harvardsimulator.example adds a "play it at" line to the end card.
const { chromium } = require('playwright');
const http = require('http'); const fs = require('fs'); const path = require('path');
const DIST = path.join(__dirname, '..', 'dist');
const [,, OUT = 'frames', FIRST = '0', LAST = '99', MAXF = '9999'] = process.argv;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json' };

// Everything below runs inside the page.
function film(endUrl) {
  const g = window.__game, p = g.player, inp = g.input, W = g.world, N = g.night;
  g.renderer.setAnimationLoop(null);
  g.cinematic = true; // no see-through foliage in recorded footage
  const css = document.createElement('style');
  css.textContent = `#toast, #keys, #keys-hero, #prompt, #hint { display: none !important; }
    #cap { position: fixed; left: 0; right: 0; bottom: 54px; text-align: center; font: 500 34px/1.2 Cinzel, Georgia, serif; letter-spacing: 0.06em; color: #f5eddf; text-shadow: 0 2px 18px rgba(0,0,0,.85), 0 0 3px rgba(0,0,0,.7); z-index: 60; }
    #cap small { display: block; margin-top: 8px; font: 600 15px/1.2 Figtree, system-ui, sans-serif; letter-spacing: 0.22em; text-transform: uppercase; color: #dcb766; }
    #card { position: fixed; inset: 0; z-index: 61; display: grid; place-content: center; justify-items: center; gap: 14px; text-align: center; background: radial-gradient(ellipse at center, rgba(20,8,11,.25) 0%, rgba(20,8,11,.72) 100%); color: #f5eddf; }
    #card h1 { margin: 0; font: 700 96px/0.95 Cinzel, Georgia, serif; letter-spacing: 0.03em; text-transform: uppercase; text-shadow: 0 4px 40px rgba(0,0,0,.6); }
    #card p { margin: 0; font: 500 26px/1.3 Figtree, system-ui, sans-serif; color: #f5eddf; }
    #card .rule { width: 120px; height: 2px; background: #dcb766; }
    #card .eyebrow { font: 600 15px/1.2 Figtree, system-ui, sans-serif; letter-spacing: 0.24em; text-transform: uppercase; color: #dcb766; }
    #card .fine { font-size: 15px; color: #cdbfad; margin-top: 18px; }
    #black { position: fixed; inset: 0; background: #000; z-index: 70; pointer-events: none; }`;
  document.head.appendChild(css);
  const mk = (id) => { const d = document.createElement('div'); d.id = id; document.body.appendChild(d); return d; };
  const cap = mk('cap'), card = mk('card'), black = mk('black');
  card.hidden = true;
  const caption = (t, s) => { cap.innerHTML = t ? `${t}${s ? `<small>${s}</small>` : ''}` : ''; };
  const hud = (on) => document.documentElement.classList.toggle('photo', !on);
  const ease = (t) => t * t * (3 - 2 * t), mix = (a, b, t) => a + (b - a) * t;
  const cam = (a, b, t, look) => { const e = ease(t); g.freeCam = [mix(a[0], b[0], e), mix(a[1], b[1], e), mix(a[2], b[2], e), ...look]; };
  const keys = (...k) => { inp._keys.clear(); for (const x of k) inp._keys.add(x); };
  const set = (season, time) => { g.setSetting('season', season); g.setSetting('time', time); };
  const tp = (x, z, yaw, y = 0) => { p.setMode('walk'); p.teleport(x, z, y); p.cam.yaw = yaw; p.heading = yaw + Math.PI; p.vel.set(0, 0, 0); p.cam.curDist = undefined; p.cam.snap = true; };
  const B = (n) => W.buildingByName.get(n);
  const wid = B('Widener Library'), wjh = B('William James Hall'), f50 = W.fiftyYard, j = W.johnHarvard;
  let bus = null, crime = null;

  const shots = [
    { n: 96, begin() { set('autumn', 'golden'); hud(false); caption(''); card.hidden = false; card.innerHTML = '<p class="eyebrow">Cambridge, Massachusetts</p><h1>Harvard<br>Simulator</h1><div class="rule"></div><p>The whole campus. Walkable. In your browser.</p>'; },
      frame(t) { cam([-300, 170, 380], [-150, 105, 230], t, [40, 10, -20]); card.style.opacity = Math.min(1, t * 5) * (t > 0.85 ? (1 - t) / 0.15 : 1); } },
    { n: 96, begin() { card.hidden = true; set('autumn', 'day'); hud(true); g.freeCam = null; tp(j.x + j.dx * 36, j.z + j.dz * 36 + 9, Math.atan2(j.dx, j.dz) - 0.2); p.cam.pitch = 0.2; p.cam.dist = 6.5; caption('Walk the Yard', 'At 1:1 scale'); },
      frame() { keys('KeyW'); } },
    { n: 84, begin() { hud(false); keys(); caption('4,900 buildings from real map data', 'Widener Library'); },
      frame(t) { cam([wid.cx - 75, 5, wid.bounds[1] - 46], [wid.cx - 18, 9, wid.bounds[1] - 52], t, [wid.cx, 13, wid.cz - 20]); } },
    { n: 84, begin() { set('autumn', 'golden'); caption('The River Houses and the Charles'); },
      frame(t) { const mid = (x) => { let a = 0, n = 0; for (let z = 520; z < 820; z += 4) if (W.isRiver(x, z)) { a += z; n++; } return n ? a / n : 670; }; cam([-270, 7, mid(-270)], [-175, 12, mid(-175)], t, [70, 22, 648]); } },
    { n: 84, begin() { set('autumn', 'day'); bus = g.shuttles.buses.find((b) => b.state === 'drive') || g.shuttles.buses[0]; caption('Ride the real shuttle routes', bus.route.name); },
      frame(t) { const r = bus.mesh.rotation.y, fx = Math.sin(r), fz = Math.cos(r); g.freeCam = [bus.pos.x - fx * (15 - t * 4) + fz * 7, 5.5, bus.pos.z - fz * (15 - t * 4) - fx * 7, bus.pos.x, 1.6, bus.pos.z]; } },
    { n: 66, begin() { caption('Harvard Stadium'); },
      frame(t) { const a = 0.6 + t * 0.9; g.freeCam = [f50.x + Math.cos(a) * 170, 85, f50.z + Math.sin(a) * 170, f50.x, 0, f50.z]; } },
    { n: 105, begin() { hud(true); g.freeCam = null; tp(wjh.cx, wjh.bounds[1] + 6, 0, wjh.h); p.cam.pitch = 0.32; p.cam.dist = 9; caption('Climb anything. Float back down.'); },
      frame(t, k) { if (k < 16) keys('KeyW', 'ShiftLeft'); else keys('KeyW', 'Space'); } },
    { n: 78, begin() { hud(false); keys(); },
      frame(t, k) { const s = ['winter', 'spring', 'summer'][Math.min(2, Math.floor(k / 26))]; if (k % 26 === 0) { set(s, 'day'); caption('Four seasons', s); } cam([-95, 10, 70], [-88, 10, 62], t, [10, 6, -20]); } },
    { n: 66, begin() { set('autumn', 'day'); g.setSetting('watch', true); hud(true); g.freeCam = null; tp(wid.cx - 70, wid.bounds[1] - 40, Math.atan2(-(wid.cx - (wid.cx - 70)), -(wid.cz - (wid.bounds[1] - 40)))); p.cam.pitch = 0.16; p.cam.dist = 8; caption('After dark, something wakes up'); },
      frame(t, k) { keys(); if (k === 12) inp.press('grapple'); if (k > 44) keys('KeyW'); } },
    { n: 156, begin() { crime = N.crimes.find((c) => !c.done); tp(crime.x + 11, crime.z + 1, Math.atan2(11, 1)); p.cam.pitch = 0.2; p.cam.dist = 7.5; caption('Yale pranksters are loose', crime.def.text); },
      frame(t, k) { keys(); if (k < 20) { keys('KeyW'); return; } if (k % 9 === 0) { if (crime.enemies.some((e) => e.state === 'windup' && e.t > 0.22)) inp.press('counter'); else inp.press('strike'); } } },
    { n: 99, begin() { if (!N.active) g.setSetting('watch', true); hud(false); keys(); caption(''); card.hidden = false; card.innerHTML = `<h1>Harvard<br>Simulator</h1><div class="rule"></div><p>${endUrl ? `Play it free at ${endUrl}` : 'Play it free in your browser'}</p><p class="fine">Unofficial student project. Not affiliated with Harvard University.</p>`; },
      frame(t) { const a = 2.2 + t * 0.5; g.freeCam = [j.x + Math.cos(a) * 190, 95, j.z + Math.sin(a) * 190, j.x + 40, 10, j.z]; card.style.opacity = Math.min(1, t * 4); } },
  ];
  window.__film = {
    counts: shots.map((s) => s.n),
    begin(i) { shots[i].begin(); },
    frame(i, k) {
      const s = shots[i];
      s.frame(k / (s.n - 1), k);
      g.update(1 / 30);
      s.frame(k / (s.n - 1), -1 - k);         // re-assert the camera after the game moved things
      black.style.opacity = Math.max(0, 1 - k / 5);
      g.renderer.render(g.scene, g.camera);
    },
  };
  return window.__film.counts;
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const srv = http.createServer((req, res) => { let q = decodeURIComponent(req.url.split('?')[0]); if (q === '/') q = '/index.html'; const f = path.join(DIST, q); if (!f.startsWith(DIST) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); } res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(res); }).listen(0);
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message.slice(0, 200)));
  await page.addInitScript(() => { try { localStorage.setItem('harvard-sim-v1', JSON.stringify({ quality: 'high', time: 'day', season: 'autumn', muted: true, fun: true, discovered: ['john-harvard', 'university-hall', 'mass-hall', 'harvard-hall', 'johnston-gate', 'memorial-church', 'widener', 'sever', 'science-center', 'memorial-hall', 'lowell', 'eliot', 'dunster', 'william-james', 'stadium', 'weeks'] })); } catch {} });
  await page.goto(`http://localhost:${srv.address().port}/`);
  await page.waitForFunction(() => window.__game && window.__game.mode === 'title', null, { timeout: 180000 });
  await page.click('#btn-play', { timeout: 300000 });
  await page.evaluate(() => document.fonts.ready);
  const counts = await page.evaluate(film, process.env.END_URL || '');
  let n = 0; const t0 = Date.now();
  for (let i = 0; i < counts.length; i++) {
    if (i < +FIRST || i > +LAST) { n += counts[i]; continue; }
    await page.evaluate((i) => window.__film.begin(i), i);
    for (let k = 0; k < Math.min(counts[i], +MAXF); k++) {
      await page.evaluate(([i, k]) => window.__film.frame(i, k), [i, k]);
      await page.screenshot({ path: path.join(OUT, String(n + k).padStart(5, '0') + '.jpg'), type: 'jpeg', quality: 93 });
    }
    n += counts[i];
    console.log(`shot ${i} done, ${Math.round((Date.now() - t0) / 1000)}s elapsed`);
  }
  await b.close(); srv.close();
})().catch((e) => { console.log('fatal', e.message.slice(0, 300)); process.exit(1); });
