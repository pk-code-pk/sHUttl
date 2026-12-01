import * as THREE from 'three';
import { LOOK_OPTIONS, randomLook } from './character.js';
import { QUESTS } from './state.js';
import { RUNS, fmtTime } from './runs.js';

const $ = (id) => document.getElementById(id);

export function createUI(game, ui = {}) {
  const { state } = game;
  const el = {
    loader: $('loader'), loaderText: $('loader-text'), loaderBar: $('loader-bar'), hud: $('hud'), menu: $('menu'),
    zone: $('place-zone'), name: $('place-name'), tallyN: $('tally-n'), tallyTotal: $('tally-total'),
    toast: $('toast'), toastKicker: $('toast-kicker'), toastTitle: $('toast-title'), toastBody: $('toast-body'),
    prompt: $('prompt'), promptText: $('prompt-text'), hint: $('hint'), keys: $('keys'), bubbles: $('bubbles'), padUse: $('pad-use'),
    play: $('btn-play'), panels: { look: $('panel-look'), list: $('panel-list'), map: $('panel-map') },
  };
  ui.el = el; ui.panel = null;

  ui.loading = (text, frac) => { el.loaderText.textContent = text; el.loaderBar.style.width = `${Math.round(frac * 100)}%`; };
  ui.loaded = () => { el.loader.classList.add('done'); setTimeout(() => { el.loader.hidden = true; }, 700); };
  ui.fail = (msg) => { el.loaderText.textContent = msg; el.loaderBar.parentElement.hidden = true; };

  // ---------- place name
  let lastZone = '', lastName = '';
  ui.setPlace = (zone, name) => {
    if (zone !== lastZone) { el.zone.textContent = zone; lastZone = zone; }
    if (name !== lastName) { el.name.textContent = name; lastName = name; }
  };
  ui.setTally = (n, total) => { el.tallyN.textContent = n; el.tallyTotal.textContent = total; };

  // ---------- toasts (queued so two discoveries never overwrite each other)
  const queue = [];
  let toastTimer = null;
  const nextToast = () => {
    if (toastTimer || !queue.length) return;
    const t = queue.shift();
    el.toastKicker.textContent = t.kicker; el.toastTitle.textContent = t.title; el.toastBody.textContent = t.body || '';
    el.toastBody.hidden = !t.body;
    el.toast.classList.remove('out'); el.toast.hidden = false;
    el.toast.style.animation = 'none'; void el.toast.offsetWidth; el.toast.style.animation = '';
    toastTimer = setTimeout(() => {
      el.toast.classList.add('out');
      setTimeout(() => { el.toast.hidden = true; toastTimer = null; nextToast(); }, 420);
    }, queue.length ? Math.min(2600, t.ms || 5200) : t.ms || 5200);
  };
  ui.toast = (kicker, title, body, ms) => { queue.push({ kicker, title, body, ms }); nextToast(); };

  // ---------- prompt and hint
  let lastPrompt = null, lastHint = null;
  ui.prompt = (text) => {
    if (text === lastPrompt) return;
    lastPrompt = text;
    el.prompt.hidden = !text; el.padUse.classList.toggle('ready', !!text);
    if (text) el.promptText.textContent = text;
  };
  ui.hint = (text) => {
    if (text === lastHint) return;
    lastHint = text; el.hint.hidden = !text;
    if (text) el.hint.textContent = text;
  };
  let edgeT = 0;
  ui.edge = () => { edgeT = 2; };

  // ---------- speech bubbles pinned to points in the world
  const bubbles = [], v = new THREE.Vector3();
  ui.bubble = (pos, text, ms = 2600, cls = '') => {
    const d = document.createElement('div');
    d.className = `bubble ${cls}`; d.textContent = text;
    el.bubbles.appendChild(d);
    bubbles.push({ d, pos: pos.clone ? pos.clone() : new THREE.Vector3(pos.x, pos.y, pos.z), until: performance.now() + ms });
  };
  ui.update = (dt) => {
    const now = performance.now();
    for (let i = bubbles.length - 1; i >= 0; i--) {
      const b = bubbles[i];
      if (now > b.until) { b.d.remove(); bubbles.splice(i, 1); continue; }
      v.copy(b.pos).project(game.camera);
      b.d.style.display = v.z > 1 ? 'none' : '';
      b.d.style.left = `${(v.x * 0.5 + 0.5) * innerWidth}px`; b.d.style.top = `${(-v.y * 0.5 + 0.5) * innerHeight}px`;
    }
    if (edgeT > 0) { edgeT -= dt; ui.hint('That is the edge of the map. Campus is the other way.'); }
  };

  // ---------- live clock and weather line
  const clockEl = $('clock');
  ui.clock = () => {
    const live = state.time === 'live' && !document.documentElement.classList.contains('hero');
    clockEl.hidden = !live;
    if (!live) return;
    const w = game.env.weather;
    clockEl.textContent = [game.env.clock().label, w.label, w.temp === null ? '' : `${w.temp}°F`].filter(Boolean).join(' · ');
  };

  // ---------- Night Proctor read-outs
  const hero = { title: $('crime-title'), pips: $('pips'), combo: $('combo'), comboN: $('combo-n'), crime: $('crime-text'), dist: $('crime-m'), arrow: $('crime-arrow'), vignette: $('vignette'), row: $('set-watch') };
  let hHealth = -1, hCombo = -1, hCrime = '', hDist = '';
  ui.hero = (d) => {
    if (d.health !== hHealth) {
      hHealth = d.health; hero.pips.textContent = '';
      for (let i = 0; i < d.max; i++) { const e = document.createElement('i'); if (i >= d.health) e.className = 'off'; hero.pips.appendChild(e); }
    }
    if (d.combo !== hCombo) {
      hero.combo.classList.toggle('on', d.combo >= 2); hero.combo.classList.toggle('hot', d.combo >= 8);
      if (d.combo >= 2) { hero.comboN.textContent = `×${d.combo}`; hero.combo.classList.remove('pop'); void hero.combo.offsetWidth; hero.combo.classList.add('pop'); }
      hCombo = d.combo;
    }
    hero.title.textContent = 'Prank in progress';
    if (d.crime !== hCrime) { hCrime = d.crime; hero.crime.textContent = d.crime; }
    const dist = d.dist < 0 ? '' : d.dist < 15 ? 'Right here' : `${Math.round(d.dist / 5) * 5} m`;
    if (dist !== hDist) { hDist = dist; hero.dist.textContent = dist; }
    hero.arrow.style.visibility = d.dist < 15 ? 'hidden' : 'visible';
    hero.arrow.style.transform = `rotate(${d.bearing}rad)`;
  };
  // the same tracker, driven by a timed run
  ui.track = (d) => {
    hero.title.textContent = d.title;
    if (d.text !== hCrime) { hCrime = d.text; hero.crime.textContent = d.text; }
    const dist = `${d.extra}${d.text ? ` · ${Math.round(d.dist / 5) * 5} m` : ''}`;
    if (dist !== hDist) { hDist = dist; hero.dist.textContent = dist; }
    hero.arrow.style.visibility = 'visible'; hero.arrow.style.transform = `rotate(${d.bearing}rad)`;
  };
  let flashT = null;
  ui.flash = () => { hero.vignette.classList.add('hit'); clearTimeout(flashT); flashT = setTimeout(() => hero.vignette.classList.remove('hit'), 180); };
  ui.showWatch = () => { hero.row.hidden = false; };
  if (state.proctor) ui.showWatch();
  let taps = 0, tapT = null;
  $('inscription').addEventListener('click', () => {
    taps++; clearTimeout(tapT); tapT = setTimeout(() => { taps = 0; }, 1600);
    if (taps >= 5) { taps = 0; game.unlockNight(); }
  });

  // ---------- menu
  ui.showMenu = (paused) => {
    el.menu.hidden = false; el.menu.classList.toggle('paused', paused);
    el.play.textContent = paused ? 'Resume' : state.discovered.length ? 'Back to campus' : 'Enter the Yard';
    el.hud.hidden = true;
  };
  ui.hideMenu = () => { el.menu.hidden = true; el.hud.hidden = false; };
  ui.fadeKeys = () => setTimeout(() => el.keys.classList.add('faded'), 14000);

  const syncSeg = () => {
    for (const seg of document.querySelectorAll('.seg')) {
      const cur = String(state[seg.dataset.set]);
      for (const b of seg.children) b.setAttribute('aria-pressed', String(b.dataset.val === cur));
    }
  };
  ui.syncSettings = syncSeg;
  for (const seg of document.querySelectorAll('.seg')) {
    seg.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      game.setSetting(seg.dataset.set, b.dataset.val);
      syncSeg();
    });
  }
  el.play.addEventListener('click', () => game.play());
  $('btn-look').addEventListener('click', () => ui.open('look'));
  $('btn-list').addEventListener('click', () => ui.open('list'));
  $('btn-map').addEventListener('click', () => ui.open('map'));
  $('btn-home').addEventListener('click', () => { game.goHome(); game.play(); });
  for (const b of document.querySelectorAll('[data-ui]')) {
    b.addEventListener('click', (e) => { e.stopPropagation(); const k = b.dataset.ui; if (k === 'menu') game.pause(); else ui.open(k); });
  }
  for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => ui.close());
  for (const p of Object.values(el.panels)) p.addEventListener('pointerdown', (e) => { if (e.target === p) ui.close(); });

  // quick-chat picker
  const sayMenu = $('say-menu');
  $('btn-say').addEventListener('click', (e) => { e.stopPropagation(); sayMenu.hidden = !sayMenu.hidden; });
  sayMenu.addEventListener('click', () => { sayMenu.hidden = true; });

  // ---------- panels
  ui.open = (name) => {
    if (ui.panel === name) return ui.close();
    ui.close(true);
    ui.panel = name;
    el.panels[name].hidden = false;
    if (name === 'list') renderList();
    if (name === 'look') renderLook();
    if (name === 'map') game.bigmap.open();
    game.onPanel(name);
  };
  ui.close = (silent) => {
    if (!ui.panel) return;
    el.panels[ui.panel].hidden = true;
    if (ui.panel === 'map') game.bigmap.close();
    ui.panel = null;
    if (!silent) game.onPanel(null);
  };

  const renderList = () => {
    const ql = $('quest-list'); ql.textContent = '';
    for (const q of QUESTS) {
      const done = !!state.quests[q.id];
      if (q.secret && !done && !(q.id === 'crimes' && state.proctor)) continue;
      const li = document.createElement('li');
      if (done) li.className = 'done';
      const t = document.createElement('span'); t.textContent = q.text; li.appendChild(t);
      const prog = game.questProgress(q);
      if (prog) { const n = document.createElement('span'); n.className = 'n'; n.textContent = prog; li.appendChild(n); }
      ql.appendChild(li);
    }
    const rl = $('run-list'); rl.textContent = '';
    for (const r of RUNS) {
      const li = document.createElement('li');
      const b = document.createElement('b'); b.textContent = r.name; li.appendChild(b);
      const go = document.createElement('button'); go.type = 'button'; go.textContent = 'Start'; go.addEventListener('click', () => { ui.close(); if (game.mode !== 'play') game.play(); game.runs.start(r.id); }); li.appendChild(go);
      const sm = document.createElement('small'); sm.textContent = r.blurb; li.appendChild(sm);
      const best = document.createElement('span'); best.className = 'best'; best.textContent = state.best[r.id] ? `Best ${fmtTime(state.best[r.id])} · gold under ${fmtTime(r.gold)}` : `No time yet · gold under ${fmtTime(r.gold)}`; li.appendChild(best);
      rl.appendChild(li);
    }
    const pl = $('place-list'); pl.textContent = '';
    for (const l of game.world.landmarks) {
      const li = document.createElement('li'), found = game.found.has(l.id);
      li.textContent = found ? l.name : '? ? ?';
      li.className = `${found ? 'found' : ''} ${l.group === 'house' ? 'house' : ''}`;
      pl.appendChild(li);
    }
    $('places-count').textContent = `${game.found.size} of ${game.world.landmarks.length}`;
  };
  ui.renderList = renderList;
  let resetArmed = false;
  $('btn-reset').addEventListener('click', (e) => {
    if (!resetArmed) { resetArmed = true; e.target.textContent = 'Click again to erase all progress'; setTimeout(() => { resetArmed = false; e.target.textContent = 'Start over'; }, 4000); return; }
    resetArmed = false; e.target.textContent = 'Start over';
    game.resetProgress(); renderList();
  });

  const LABELS = { skin: 'Skin', hair: 'Hair', hairStyle: 'Hair style', top: 'Top', bottom: 'Trousers', hat: 'Hat', bag: 'Bag' };
  const renderLook = () => {
    const rows = $('look-rows'); rows.textContent = '';
    for (const [key, opts] of Object.entries(LOOK_OPTIONS)) {
      const row = document.createElement('div'); row.className = 'look-row';
      const lab = document.createElement('span'); lab.textContent = LABELS[key]; row.appendChild(lab);
      const sw = document.createElement('div'); sw.className = 'swatches';
      for (const o of opts) {
        const b = document.createElement('button'); b.type = 'button';
        if (o.startsWith('#')) { b.style.background = o; b.setAttribute('aria-label', `${LABELS[key]} ${o}`); }
        else { b.className = 'word'; b.textContent = o; }
        b.setAttribute('aria-pressed', String(state.look[key] === o));
        b.addEventListener('click', () => { state.look[key] = o; state.save(); game.player.setLook(state.look); game.net.sendLook(); renderLook(); });
        sw.appendChild(b);
      }
      row.appendChild(sw); rows.appendChild(row);
    }
  };
  $('look-random').addEventListener('click', () => { Object.assign(state.look, randomLook(Math.random)); state.save(); game.player.setLook(state.look); renderLook(); });

  syncSeg();
  return ui;
}
