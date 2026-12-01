import * as THREE from 'three';
import { decodeWorld } from './world/data.js';
import { Collider } from './world/collide.js';
import { createEnv } from './world/env.js';
import { buildBuildings, buildPassages } from './world/buildings.js';
import { buildGround } from './world/ground.js';
import { buildTrees } from './world/trees.js';
import { buildProps } from './world/props.js';
import { buildLandmarks, createBeacons } from './world/landmarks.js';
import { createPlayer } from './player.js';
import { createInput } from './input.js';
import { createShuttles } from './shuttle.js';
import { createLife } from './npc.js';
import { createUI } from './ui.js';
import { renderBaseMap, createMinimap, createBigMap } from './map.js';
import { createAudio } from './audio.js';
import { createNight } from './night.js';
import { createTraffic } from './traffic.js';
import { createRuns } from './runs.js';
import { createNet } from './net.js';
import { loadState, QUESTS } from './state.js';
import { project } from './shared/geom.js';
import { inject } from '@vercel/analytics';

// Visitor and page-view counts on the deployed site (Vercel Web Analytics: no cookies). Skipped on a
// developer's machine and in embedded previews, where the Vercel endpoint does not exist.
if (!/^(localhost|127\.|\[::1\])/.test(location.hostname) && location.protocol === 'https:' && !/claude/.test(location.hostname)) {
  try { inject({ mode: 'production' }); } catch { /* analytics must never stop the game loading */ }
}

const ZONES = [
  ['Harvard Yard', 42.3744, -71.1169, 175], ['Harvard Square', 42.3733, -71.1192, 105], ['Science Center Plaza', 42.3761, -71.1166, 70],
  ['North Yard', 42.3783, -71.1163, 190], ['Law School', 42.3785, -71.1193, 140], ['Divinity School', 42.3798, -71.1128, 110],
  ['Radcliffe Yard', 42.3761, -71.1226, 85], ['Cambridge Common', 42.3767, -71.1209, 110], ['Radcliffe Quadrangle', 42.3816, -71.1247, 170],
  ['River Houses', 42.3705, -71.1186, 250], ['Dunster and Mather', 42.3685, -71.1155, 130], ['Kennedy School', 42.3712, -71.1215, 85],
  ['JFK Park', 42.37, -71.1229, 85], ['Business School', 42.3664, -71.122, 250], ['Soldiers Field', 42.367, -71.1277, 290],
  ['Allston Campus', 42.3632, -71.1262, 240], ['Riverside', 42.3662, -71.1128, 230], ['Mid-Cambridge', 42.3738, -71.1105, 260],
  ['Baldwin', 42.3822, -71.1165, 330], ['West Cambridge', 42.3755, -71.1285, 330],
].map(([name, la, lo, r]) => { const [x, z] = project(la, lo); return { name, x, z, r }; });

const frame = () => new Promise((r) => requestAnimationFrame(() => r()));

async function boot() {
  const state = loadState();
  const canvas = document.getElementById('scene');
  const touchy = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
  if (touchy) document.documentElement.classList.add('touch');
  document.documentElement.classList.toggle('fun', !!state.fun);
  if (!state.quality) state.quality = touchy ? 'low' : (navigator.hardwareConcurrency || 8) <= 4 ? 'medium' : 'high';
  const Q = state.quality;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: Q !== 'low', powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, innerWidth / innerHeight, 0.4, 6500);
  const env = createEnv(scene, renderer);
  const game = { scene, camera, renderer, env, state, mode: 'loading', found: new Set(state.discovered), interactables: [] };
  window.__game = game;

  const ui = (game.ui = createUIEarly(game));
  let ratioCap = 2;
  const applyQuality = () => {
    const q = state.quality;
    ratioCap = q === 'high' ? 2 : q === 'medium' ? 1.5 : 1.1;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, ratioCap));
    renderer.setSize(innerWidth, innerHeight, false);
    env.setShadows(q !== 'low', q === 'high' ? 2048 : 1024);
    env.fogScale = q === 'low' ? 0.62 : 1;
    camera.far = q === 'low' ? 2600 : 6500; camera.updateProjectionMatrix();
  };
  applyQuality();
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight, false); });

  // ---------------------------------------------------------------- build the world
  ui.loading('Unrolling the map', 0.05);
  const res = await fetch('data/world.json');
  if (!res.ok) throw new Error(`world data ${res.status}`);
  const raw = await res.json();
  ui.loading('Surveying Cambridge', 0.2); await frame();
  const world = (game.world = decodeWorld(raw));
  const collider = (game.collider = new Collider(world.bounds));
  ui.loading('Filling the Charles', 0.3); await frame();
  const ground = buildGround(world, env, collider);
  scene.add(ground.group);
  ui.loading('Laying brick', 0.45); await frame();
  scene.add(buildBuildings(world, env, collider).group);
  scene.add(buildPassages(collider.cutPassages([...world.paths, ...world.roads])));
  ui.loading('Raising steeples', 0.6); await frame();
  const marks = buildLandmarks(world, env, collider, game);
  scene.add(marks.group);
  ui.loading('Planting elms', 0.7); await frame();
  const trees = buildTrees(world, env, collider, Q);
  scene.add(trees.group);
  ui.loading('Lighting the lamps', 0.8); await frame();
  const props = buildProps(world, env, collider, Q);
  scene.add(props.group);
  game.interactables.push(...marks.interactables, ...props.interactables);

  const input = (game.input = createInput(canvas));
  const audio = (game.audio = createAudio(state));
  const player = (game.player = createPlayer(game, state.look));
  ui.loading('Dispatching shuttles', 0.88); await frame();
  const shuttles = (game.shuttles = createShuttles(game));
  const life = (game.life = createLife(game, Q));
  const traffic = createTraffic(game, Q);
  const beacons = createBeacons(world, collider, scene);
  for (const id of game.found) beacons.hide(id);
  ui.loading('Drawing the map', 0.95); await frame();
  const pp = Q === 'low' ? 0.6 : 1;
  const base = renderBaseMap(world, pp);
  const minimap = createMinimap(game, base, pp);
  game.bigmap = createBigMap(game, base, pp);
  const particles = createParticles(scene, env, Q);
  const night = (game.night = createNight(game));
  const runs = (game.runs = createRuns(game));
  const labels = createLabels(game);
  const net = (game.net = createNet(game));

  // street names for the place read-out
  const roadCells = new Map();
  for (const r of world.roads) {
    if (!r.name) continue;
    for (let i = 1; i < r.p.length; i++) {
      const a = r.p[i - 1], b = r.p[i], n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 30));
      for (let k = 0; k <= n; k++) {
        const key = `${Math.floor((a[0] + ((b[0] - a[0]) * k) / n) / 40)},${Math.floor((a[1] + ((b[1] - a[1]) * k) / n) / 40)}`;
        if (!roadCells.has(key)) roadCells.set(key, new Set());
        roadCells.get(key).add(r);
      }
    }
  }
  const streetAt = (x, z) => {
    let best = '', bd = 1e9;
    for (const r of roadCells.get(`${Math.floor(x / 40)},${Math.floor(z / 40)}`) || []) {
      for (let i = 1; i < r.p.length; i++) {
        const a = r.p[i - 1], dx = r.p[i][0] - a[0], dz = r.p[i][1] - a[1], l2 = dx * dx + dz * dz || 1;
        let t = ((x - a[0]) * dx + (z - a[1]) * dz) / l2; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const d = Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t) - r.w / 2;
        if (d < bd) { bd = d; best = r.name; }
      }
    }
    return bd < 5 ? best : '';
  };

  // ---------------------------------------------------------------- game API used by the UI
  const home = () => { const j = world.johnHarvard || { x: -16, z: -7, dx: -1, dz: 0 }; return { x: j.x + j.dx * 13, z: j.z + j.dz * 13, heading: Math.atan2(-j.dx, -j.dz) }; };
  game.goHome = () => { leaveBus(false); const h = home(); player.setMode('walk'); player.teleport(h.x, h.z, 0, h.heading); };
  game.play = () => {
    audio.start();
    ui.close(true); ui.hideMenu();
    if (game.mode === 'title') { ui.fadeKeys(); if (!state.discovered.length) ui.toast('Welcome to Cambridge', 'Find your way', 'Gold markers float over places you have not found yet. Start with the statue in front of you.', 7000); }
    game.mode = 'play'; input.enabled = true; input.clear(); player.cam.snap = true;
  };
  game.pause = () => { if (game.mode !== 'play') return; game.mode = 'paused'; input.enabled = false; input.unlock(); ui.close(true); ui.showMenu(true); };
  game.onPanel = (name) => {
    if (name) { input.enabled = false; input.unlock(); }
    else if (game.mode === 'play') { input.enabled = true; input.clear(); }
  };
  game.setSetting = (key, val) => {
    if (key === 'season' || key === 'time') { state[key] = val; env.apply(state.season, night.active ? 'watch' : state.time); audio.night = night.active || env.T.night > 0.5; audio.season = state.season; ui.clock(); }
    else if (key === 'watch') { state.watch = val === 'true' || val === true; if (state.watch) night.enter(); else night.exit(); }
    else if (key === 'quality') { state.quality = val; applyQuality(); env.apply(); if (val !== Q) ui.toast('Detail', `Set to ${val}`, 'Tree and crowd density change the next time you load the page.', 4200); }
    else if (key === 'fun') { state.fun = val === 'true' || val === true; document.documentElement.classList.toggle('fun', state.fun); }
    else if (key === 'muted') { state.muted = val === 'true' || val === true; audio.setMuted(state.muted); }
    state.save();
  };
  // The secret. Three ways in: type the motto, rub the shoe after dark, or tap the inscription.
  game.unlockNight = () => {
    const first = !state.proctor;
    state.proctor = true; state.watch = true; state.save();
    ui.showWatch(); ui.syncSettings();
    night.enter();
    if (first) complete('veritas');
  };
  game.toggleNight = () => { if (!state.proctor) return; game.setSetting('watch', !night.active); ui.syncSettings(); };
  let slow = 0;
  game.slowmo = (sec) => { slow = Math.max(slow, sec); };
  game.questProgress = (q) => {
    if (q.id === 'crimes') return `${Math.min(5, state.crimes || 0)}/5`;
    if (q.id === 'houses') return `${world.landmarks.filter((l) => l.group === 'house' && game.found.has(l.id)).length}/12`;
    if (q.id === 'all') return `${game.found.size}/${world.landmarks.length}`;
    return '';
  };
  game.resetProgress = () => { state.reset(); game.found.clear(); beacons.reset(); ui.setTally(0, world.landmarks.length); };
  game.travel = (x, z, name) => {
    if (runs.active && runs.t > 0) runs.cancel('No fast travel during a run.');
    leaveBus(false);
    const n = life.nearestNode ? life.nearestNode(x, z) : null;
    player.setMode('walk');
    player.teleport(n ? n.x : x, n ? n.z : z, 0);
    ui.close(); audio.ding();
    if (game.mode !== 'play') game.play();
    ui.toast('Fast travel', name, '', 2200);
  };
  game.splash = () => { audio.splash(); ui.toast('The Charles', 'You fell in', 'Cleaner than it used to be. Back on dry land you go.', 4200); complete('swim'); };

  const complete = (game.complete = (id) => {
    if (state.quests[id]) return;
    state.quests[id] = 1; state.save();
    const q = QUESTS.find((x) => x.id === id);
    ui.toast('Bucket list', q.text, `${Object.keys(state.quests).length} of ${QUESTS.length} done`, 4200);
    audio.quest();
  });
  const discover = (l) => {
    game.found.add(l.id); state.discovered = [...game.found]; state.save();
    beacons.hide(l.id);
    ui.setTally(game.found.size, world.landmarks.length);
    ui.toast(`Discovered · ${game.found.size} of ${world.landmarks.length}`, l.name, l.blurb, 6200);
    audio.chime();
    if (l.group === 'house' && world.landmarks.filter((x) => x.group === 'house' && game.found.has(x.id)).length === 12) complete('houses');
    if (['quad', 'cabot', 'currier', 'pforzheimer'].includes(l.id)) complete('quad');
    if (game.found.size === world.landmarks.length) complete('all');
  };

  // ---------------------------------------------------------------- shuttles
  let rodeFrom = null;
  const boardBus = (b) => {
    shuttles.riding = b; rodeFrom = shuttles.currentStop(b);
    player.frozen = true; player.hidden = true; player.focus = b.pos; player.setMode('walk');
    b.wait = Math.min(b.wait, 2.2); audio.ding();
    ui.toast(b.route.name, 'On board', `Next stop: ${shuttles.nextStop(b).name}. Get off at any stop.`, 3600);
  };
  game.leaveBus = () => leaveBus(false);
  function leaveBus(atStop = true) {
    const b = shuttles.riding;
    if (!b) return;
    shuttles.riding = null; player.frozen = false; player.hidden = false; player.focus = null;
    const st = shuttles.currentStop(b);
    const q = b.at(b.s);
    player.teleport(b.pos.x - q.dz * 3.6, b.pos.z + q.dx * 3.6, 0, Math.atan2(-q.dz, q.dx));
    if (atStop && st && st !== rodeFrom) complete('shuttle');
  }

  // ---------------------------------------------------------------- per-frame gameplay
  const act = (it) => {
    if (it.kind === 'shoe') {
      state.luck = (state.luck || 0) + 1; state.save(); complete('shoe'); audio.chime();
      it.shoe.material.emissiveIntensity = 3; setTimeout(() => { it.shoe.material.emissiveIntensity = 1; }, 500);
      const dark = state.time === 'night' || night.active;
      if (dark && !night.active) { ui.bubble(new THREE.Vector3(it.x, 2.6, it.z), 'Veritas...'); game.unlockNight(); }
      else ui.bubble(new THREE.Vector3(it.x, 2.6, it.z), state.luck === 1 ? 'Good luck on finals!' : state.luck % 3 === 0 && !state.proctor ? 'He looks different after dark.' : `Luck ×${state.luck}`);
    } else if (it.kind === 'elevator') {
      player.setMode('walk'); player.teleport(it.to[0], it.to[2], it.to[1]); audio.ding();
      if (it.roof === 'William James Hall') complete('roof');
      if (it.to[1] > 5) ui.toast('Rooftop', 'Mind the edge', 'Jump off and hold jump to open your umbrella.', 4200);
    } else if (it.kind === 'bike' && !night.active) { player.setMode('bike'); audio.bikeBell(); }
  };
  let tick = 0, placeT = 0, stepPhase = 0, slowT = 0, frames = 0;
  const tmpV = new THREE.Vector3();

  const gameplay = (dt) => {
    const riding = shuttles.riding;
    let prompt = null, hint = null, action = null;
    if (riding) {
      player.pos.copy(riding.pos);
      const st = shuttles.currentStop(riding);
      if (st) { prompt = `Get off at ${st.name}`; action = () => leaveBus(true); }
      else hint = `${riding.route.name} · next stop ${shuttles.nextStop(riding).name}`;
    } else {
      const p = player.pos;
      const bus = shuttles.boardable(p);
      if (bus) { prompt = `Board the ${bus.route.name} shuttle toward ${shuttles.nextStop(bus).name}`; action = () => boardBus(bus); }
      if (!prompt) {
        let best = null, bd = 1e9;
        for (const it of game.interactables) {
          if (Math.abs((it.y || 0) - p.y) > 2.5) continue;
          const d = Math.hypot(it.x - p.x, it.z - p.z);
          if (d < it.r && d < bd) { if (it.kind === 'bike' && (player.mode === 'bike' || night.active)) continue; bd = d; best = it; }
        }
        if (best) { prompt = best.label; action = () => act(best); }
      }
      if (!prompt) {
        const k = life.nearTurkey(p);
        if (k) { prompt = 'Say hello to the turkey'; action = () => { audio.gobble(); ui.bubble(tmpV.copy(k.m.position).setY(1.6), 'Gobble gobble'); complete('turkey'); }; }
        else if (life.remy && Math.hypot(p.x - life.remy.x, p.z - life.remy.z) < 3) { prompt = 'Pet Remy'; action = () => { audio.meow(); ui.bubble(tmpV.set(life.remy.x, 1.1, life.remy.z), 'Mrrp ♥'); complete('remy'); }; }
      }
      if (!prompt) {
        const stop = shuttles.nearStop(p);
        if (stop) { const e = shuttles.eta(stop); if (e) hint = e.t < 3 ? `${stop.name} · ${e.bus.route.name} is boarding` : `${stop.name} · ${e.bus.route.name} in ${e.t < 50 ? 'under a minute' : `${Math.round(e.t / 60)} min`}`; }
      }
    }
    ui.prompt(prompt); ui.hint(hint);
    if (!night.active) {
      if (state.fun && !riding) night.grappleTick(player.mode === 'walk'); else { night.grappleTick(false); if (input.take('grapple')) input.press('interact'); }
      input.take('strike'); input.take('counter');
    }
    for (let i = 0; i < 8; i++) if (input.take(`say${i}`)) net.say(i);
    if (input.take('tag')) net.startTag();
    if (input.take('view')) { player.first = !player.first; player.cam.curDist = undefined; }
    if (input.take('night')) game.toggleNight();
    if (input.take('interact') && action) action();
    if (input.take('bike') && !riding && player.onGround && !night.active) { player.setMode(player.mode === 'bike' ? 'walk' : 'bike'); if (player.mode === 'bike') audio.bikeBell(); }
    // do not teleport or change the hour while someone is spelling out the motto
    const spelling = ['ver', 'veri', 'verit', 'verita'].some((w) => input.typed.endsWith(w));
    if (input.take('respawn') && !spelling) game.goHome();
    if (input.take('time') && !spelling && !night.active) { const order = ['day', 'golden', 'night']; game.setSetting('time', order[(order.indexOf(state.time) + 1) % 3]); ui.syncSettings(); }

    night.update(dt, t);
    runs.update(dt, t);
    player.update(dt, input);
    if (!state.quests.climb && player.climbTime > 1.5 && player.onGround && player.pos.y > 6) complete('climb');

    // footsteps
    if (!riding && player.onGround && player.mode === 'walk' && player.speed > 0.6) {
      const ph = Math.floor(player.ch.phase / Math.PI);
      if (ph !== stepPhase) { stepPhase = ph; audio.step(player.speed > 6); }
    }

    tick += dt;
    if (tick > 0.2) {
      tick = 0;
      const p = player.pos;
      // found by reaching the marker, or by walking up to any side of the building itself
      const touching = new Set();
      for (let a = 0; a < 8; a++) { const s = collider.solidAt(p.x + Math.cos(a * 0.785) * 9, p.z + Math.sin(a * 0.785) * 9); if (s && s.name) touching.add(s.name); }
      for (const l of world.landmarks) {
        if (game.found.has(l.id)) continue;
        const d = Math.hypot(l.x - p.x, l.z - p.z);
        if (d < l.r || (l.building && d < l.r + 90 && touching.has(l.building))) { discover(l); break; }
      }
      if (!state.quests.widener) { const w = world.landmarks.find((l) => l.id === 'widener'); if (w && p.y > 3.6 && p.y < 7 && Math.hypot(w.x - p.x, w.z - p.z) < 80) complete('widener'); }
      if (!state.quests.weeks) { const w = world.landmarks.find((l) => l.id === 'weeks'); if (w && Math.hypot(w.x - p.x, w.z - p.z) < 14 && world.isDeck(p.x, p.z)) complete('weeks'); }
      if (!state.quests.fifty && world.fiftyYard && Math.hypot(world.fiftyYard.x - p.x, world.fiftyYard.z - p.z) < 5) complete('fifty');
      if (!state.quests.glide && player.glideTime > 2.5) complete('glide');
      if (!state.quests.bike && player.topSpeed > 16.3) complete('bike');
    }
    placeT -= dt;
    if (placeT <= 0) {
      placeT = 0.3;
      const p = riding ? riding.pos : player.pos;
      let zone = world.isRiver(p.x, p.z) ? 'Charles River' : '', zs = 1;
      if (!zone) { for (const z of ZONES) { const s = Math.hypot(z.x - p.x, z.z - p.z) / z.r; if (s < zs) { zs = s; zone = z.name; } } }
      if (!zone) zone = p.z > 420 && p.x < 80 ? 'Allston' : 'Cambridge';
      let name = '';
      if (riding) name = `${riding.route.name} shuttle`;
      else {
        let bd = 1e9;
        for (const l of world.landmarks) { const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < l.r && d < bd && game.found.has(l.id)) { bd = d; name = l.name; } }
        if (!name) {
          const s = collider.solidAt(p.x, p.z);
          if (s && s.name && p.y > 2) name = `${s.name} roof`;
          else {
            let near = null, nd = 16;
            for (let a = 0; a < 8; a++) { const t = collider.solidAt(p.x + Math.cos(a * 0.785) * 12, p.z + Math.sin(a * 0.785) * 12); if (t && t.name) { const d = Math.hypot(t.cx - p.x, t.cz - p.z); if (!near || d < nd) { near = t; nd = d; } } }
            name = near ? near.name : streetAt(p.x, p.z);
          }
        }
      }
      ui.setPlace(zone, name);
    }
  };

  // ---------------------------------------------------------------- start
  env.apply(state.season, state.time);
  audio.night = env.T.night > 0.5; audio.season = state.season;
  // real weather for Cambridge when the page is allowed to ask for it; otherwise a fair-weather sky
  {
    const WMO = [[0, 'clear', 'Clear'], [2, 'partly', 'Partly cloudy'], [3, 'overcast', 'Overcast'], [48, 'fog', 'Fog'], [67, 'rain', 'Rain'], [77, 'snow', 'Snow'], [82, 'rain', 'Showers'], [86, 'snow', 'Snow showers'], [99, 'rain', 'Thunderstorm']];
    const ctl = new AbortController(); setTimeout(() => ctl.abort(), 5000);
    fetch('https://api.open-meteo.com/v1/forecast?latitude=42.374&longitude=-71.117&current=temperature_2m,weather_code&temperature_unit=fahrenheit', { signal: ctl.signal })
      .then((r) => r.json()).then((d) => {
        const code = d.current.weather_code, row = WMO.find((w) => code <= w[0]) || WMO[1];
        env.weather = { kind: row[1], label: row[2], temp: Math.round(d.current.temperature_2m) };
        if (!night.active) env.apply(); ui.clock();
      }).catch(() => {});
  }
  let liveT0 = 0;
  ui.attach();
  ui.clock();
  game.goHome();
  ui.setTally(game.found.size, world.landmarks.length);
  ui.loaded();
  game.mode = 'title';
  ui.showMenu(false);

  const clock = new THREE.Clock();
  let t = 0, attract = Math.random() * 6;
  const update = (dt) => {
    t += dt; frames++;
    env.uniforms.uTime.value = t;
    input.poll();
    if (input.take('menu')) { if (ui.panel) ui.close(); else if (game.mode === 'play') game.pause(); else if (game.mode === 'paused') game.play(); }
    if (input.take('map') && game.mode !== 'title') ui.open('map');
    if (input.take('list') && game.mode !== 'title') ui.open('list');
    if (input.take('photo')) document.documentElement.classList.toggle('photo');
    if (input.typed.endsWith('veritas')) { input.typed = ''; if (!night.active) game.unlockNight(); }

    if (game.mode === 'play' && !ui.panel) gameplay(dt);
    else {
      input.clear();
      player.ch.animate(dt, { speed: 0 });
      if (ui.panel === 'look') {
        const h = player.heading + Math.sin(t * 0.5) * 0.5, p = player.pos;
        player.ch.group.rotation.y = h;
        const fx = Math.sin(player.heading), fz = Math.cos(player.heading);
        camera.position.set(p.x + fx * 3.7, p.y + 1.5, p.z + fz * 3.7);
        const wide = innerWidth > 760 ? 0.95 : 0;
        camera.lookAt(p.x + Math.cos(player.heading) * wide, p.y + 1.05, p.z - Math.sin(player.heading) * wide);
      } else if (game.mode === 'title') {
        attract += dt * 0.045;
        const j = world.johnHarvard || { x: 0, z: 0 };
        camera.position.set(j.x + 55 + Math.cos(attract) * 150, 58 + Math.sin(attract * 0.7) * 10, j.z + 40 + Math.sin(attract) * 150);
        camera.lookAt(j.x + 70, 8, j.z + 30);
      } else player.updateCamera(dt, player.focus);
    }

    // review camera: game.freeCam = [x, y, z, lookX, lookY, lookZ]
    env.uniforms.uDissolve.value = game.freeCam || game.cinematic ? 0 : 1;
    if (game.freeCam) { const c = game.freeCam; camera.position.set(c[0], c[1], c[2]); camera.lookAt(c[3], c[4], c[5]); }
    shuttles.update(dt, shuttles.riding ? null : player.pos);
    life.update(dt, player.pos, t);
    traffic.update(dt, player.pos);
    net.update(dt);
    beacons.update(t);
    particles.update(dt, camera.position);
    env.follow(game.freeCam ? tmpV.set(game.freeCam[3], 0, game.freeCam[5]) : game.mode === 'title' ? tmpV.set(camera.position.x - 60, 0, camera.position.z - 40) : player.pos, camera);
    audio.update(dt, game.mode === 'play' ? player.speed : 0);
    ui.update(dt);
    if (frames % 15 === 0) trees.cull(camera.position);
    if (frames % 20 === 0) labels.update(game.mode === 'play' ? player.pos : null);
    // keep the sun moving with the real clock
    if (state.time === 'live' && !night.active && t - liveT0 > 30) { liveT0 = t; env.apply(); audio.night = env.T.night > 0.5; ui.clock(); }
    if (game.mode === 'play' && frames % 2 === 0) minimap.draw();
    if (game.bigmap.isOpen && frames % 12 === 0) game.bigmap.draw();
  };
  game.update = update;
  renderer.setAnimationLoop(() => {
    let dt = Math.min(0.05, clock.getDelta());
    if (slow > 0) { slow -= dt; dt *= 0.22; }
    update(dt);
    renderer.render(scene, camera);

    // keep things smooth on slower machines: shed resolution before anything else
    if (game.mode === 'play') {
      slowT = dt > 0.034 ? slowT + dt : Math.max(0, slowT - dt * 2);
      if (slowT > 2.5 && renderer.getPixelRatio() > 0.8) { renderer.setPixelRatio(Math.max(0.75, renderer.getPixelRatio() - 0.25)); slowT = 0; }
    }
    window.__frames = frames;
  });
}

// The loader has to work before the rest of the UI can be wired (it needs the world), so the UI
// is created in two steps.
function createUIEarly(game) {
  const el = { text: document.getElementById('loader-text'), bar: document.getElementById('loader-bar') };
  const early = {
    loading: (text, frac) => { el.text.textContent = text; el.bar.style.width = `${Math.round(frac * 100)}%`; },
    attach() { createUI(game, early); },
    edge() {}, prompt() {}, hint() {}, toast() {},
  };
  return early;
}

// Engraved name plates that appear on Harvard buildings as you walk up to them.
function createLabels(game) {
  const { world, scene, collider } = game;
  const named = world.buildings.filter((b) => b.name && b.hv && !b.tier && b.area > 150);
  const cache = new Map(), pool = [];
  const texFor = (name) => {
    if (cache.has(name)) return cache.get(name);
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 128;
    const g = cv.getContext('2d');
    g.font = '600 62px Cinzel, Georgia, serif';
    const text = name.toUpperCase(), w = Math.min(1000, g.measureText(text).width + 70);
    g.fillStyle = 'rgba(20, 8, 11, 0.78)'; g.fillRect((1024 - w) / 2, 14, w, 100);
    g.fillStyle = '#dcb766'; g.fillRect((1024 - w) / 2, 14, w, 4);
    g.fillStyle = '#f5eddf'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 512, 68, 960);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    cache.set(name, { t, w: w / 1024 });
    return cache.get(name);
  };
  for (let i = 0; i < 5; i++) { const s = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false, fog: false })); s.visible = false; scene.add(s); pool.push(s); }
  return {
    update(pos) {
      if (!pos) { for (const s of pool) s.visible = false; return; }
      const near = [];
      for (const b of named) { const d = Math.hypot(b.cx - pos.x, b.cz - pos.z) - Math.sqrt(b.area) / 2; if (d < 55) near.push({ b, d }); }
      near.sort((a, c) => a.d - c.d);
      pool.forEach((s, i) => {
        const n = near[i];
        if (!n) { s.visible = false; return; }
        // hang the plate on the point of the footprint nearest the player
        const b = n.b; let bx = b.cx, bz = b.cz, bd = 1e9;
        for (let k = 0, m = b.ring.length; k < m; k++) {
          const a = b.ring[k], c = b.ring[(k + 1) % m], ex = c[0] - a[0], ez = c[1] - a[1];
          let t = ((pos.x - a[0]) * ex + (pos.z - a[1]) * ez) / (ex * ex + ez * ez || 1); t = t < 0.15 ? 0.15 : t > 0.85 ? 0.85 : t;
          const qx = a[0] + ex * t, qz = a[1] + ez * t, d = Math.hypot(qx - pos.x, qz - pos.z);
          if (d < bd) { bd = d; bx = qx; bz = qz; }
        }
        const dx = pos.x - bx, dz = pos.z - bz, dl = Math.hypot(dx, dz) || 1, tex = texFor(b.name);
        s.material.map = tex.t; s.material.opacity = Math.max(0, Math.min(1, (60 - bd) / 18));
        s.position.set(bx + (dx / dl) * 0.6, Math.min(b.h - 1, 5.2), bz + (dz / dl) * 0.6);
        const w = Math.min(14, 4.5 + bd * 0.2); s.scale.set(w, w / 8, 1);
        s.visible = bd > 3;
      });
    },
  };
}

function createParticles(scene, env, quality) {
  const N = quality === 'low' ? 90 : quality === 'medium' ? 220 : 380, BOX = 50;
  const pos = new Float32Array(N * 3), seed = new Float32Array(N);
  for (let i = 0; i < N; i++) { pos[i * 3] = (Math.random() - 0.5) * BOX; pos[i * 3 + 1] = Math.random() * 22; pos[i * 3 + 2] = (Math.random() - 0.5) * BOX; seed[i] = Math.random() * 100; }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const mat = new THREE.PointsMaterial({ size: 0.16, sizeAttenuation: true, color: '#fff', transparent: true, opacity: 0.9, depthWrite: false });
  const pts = new THREE.Points(geo, mat);
  pts.frustumCulled = false;
  scene.add(pts);
  let kind = null, fall = 1, drift = 1;
  env.listeners.push((e) => {
    kind = e.rainOn() ? 'rain' : e.snowOn() ? 'snow' : e.S.particles; pts.visible = !!kind;
    if (kind === 'rain') { mat.color.set('#9db2dc'); mat.size = 0.075; fall = 26; drift = 0.25; return; }
    if (kind === 'leaf') { mat.color.set(e.T.night > 0.5 ? '#7a4a22' : '#d9822b'); mat.size = 0.12; fall = 1.3; drift = 1.6; }
    if (kind === 'snow') { mat.color.set(e.T.night > 0.5 ? '#aab4c8' : '#ffffff'); mat.size = 0.13; fall = 1.9; drift = 0.8; }
    if (kind === 'petal') { mat.color.set(e.T.night > 0.5 ? '#8a6a78' : '#f6c4d4'); mat.size = 0.15; fall = 0.9; drift = 1.4; }
  });
  let time = 0;
  return {
    update(dt, cam) {
      if (!kind) return;
      time += dt;
      for (let i = 0; i < N; i++) {
        const o = i * 3;
        pos[o] += Math.sin(time * 0.9 + seed[i]) * drift * dt + 0.5 * dt;
        pos[o + 1] -= fall * (0.6 + (seed[i] % 1) * 0.8) * dt;
        pos[o + 2] += Math.cos(time * 0.7 + seed[i] * 1.3) * drift * dt;
        if (pos[o + 1] < 0) pos[o + 1] += 22;
        let dx = pos[o] - cam.x, dz = pos[o + 2] - cam.z;
        if (dx > BOX / 2) pos[o] -= BOX; else if (dx < -BOX / 2) pos[o] += BOX;
        if (dz > BOX / 2) pos[o + 2] -= BOX; else if (dz < -BOX / 2) pos[o + 2] += BOX;
      }
      geo.attributes.position.needsUpdate = true;
    },
  };
}

boot().catch((e) => {
  console.error(e);
  const t = document.getElementById('loader-text');
  if (t) t.textContent = 'Could not load the campus. Reload the page to try again.';
});
