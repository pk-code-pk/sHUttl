import * as THREE from 'three';
import { makeCharacter, yalieLook } from './character.js';
import { rng } from './shared/geom.js';

// The hidden mode: after dark you are the Night Proctor, and Yale pranksters are loose on campus.
// Grapple to rooftops, glide on the gown, and break up pranks with combos and counters.

const CRIMES = [
  { at: 'john-harvard', text: 'Yalies are painting John Harvard blue', done: 'John Harvard stays bronze' },
  { at: 'widener', text: 'Someone is spray-painting the Widener steps', done: 'The steps are safe' },
  { at: 'memorial-hall', text: 'A Yale banner is going up on Memorial Hall', done: 'Banner confiscated' },
  { at: 'science-center', text: 'Bulldogs are toilet-papering the Science Center', done: 'The plaza is clear' },
  { at: 'johnston-gate', text: 'Pranksters are padlocking Johnston Gate', done: 'The gate swings free' },
  { at: 'lowell', text: 'They are after the Lowell House bells', done: 'The bells ring on' },
  { at: 'weeks', text: 'Yalies are blockading the Weeks Footbridge', done: 'The bridge is open' },
  { at: 'stadium', text: 'They are stealing the Game ball', done: 'The ball is back at midfield' },
  { at: 'quad', text: 'Someone is mowing a giant Y into the Quad lawn', done: 'The lawn is rescued' },
  { at: 'square', text: 'A blue-paint gang is loose in the Square', done: 'The Square is quiet again' },
  { at: 'lamont', text: 'Every chair in Lamont is being carried off', done: 'The chairs are back' },
  { at: 'eliot', text: 'Yalies are raiding the Eliot dining hall', done: 'Dinner is saved' },
  { at: 'baker', text: 'A Yale flag is going up over the Business School', done: 'Flag lowered' },
  { at: 'law', text: 'Bulldogs are filing frivolous motions at the Law School', done: 'Motions dismissed' },
];
const TAUNTS = ['It\'s the Proctor!', 'Boola boola!', 'Bulldogs, get him!', 'For God, for country, and for Yale!', 'You\'ll never take us to New Haven!', 'Nice hat.'];
const HITS = ['BONK', 'THWACK', 'POW', 'WHAM', 'OOF', 'CRACK', 'BIFF'];
const EXITS = ['Back to New Haven!', 'I\'m telling the Dean!', 'We\'ll get you at The Game!', 'Ow, my GPA!'];
const MAX_HEALTH = 5;

export function createNight(game) {
  const { scene, world, collider, state } = game;
  const p = game.player;
  const rand = rng((Date.now() & 0xffffff) + 17);
  const group = new THREE.Group();
  group.name = 'night-watch';
  scene.add(group);

  const api = { active: false, crimes: [], combo: 0, best: 0, health: MAX_HEALTH, tonight: 0, target: null };
  let comboT = 0, invuln = 0, strikeCool = 0, counterCool = 0, regenT = 0, spawnT = 0, reelT = 0, lastCrime = '', hand = 0;

  // ---------- shared visuals
  const markGeo = new THREE.OctahedronGeometry(0.2, 0); markGeo.scale(1, 1.7, 1);
  const markMat = new THREE.MeshBasicMaterial({ color: '#ffe14a', fog: false });
  const beamGeo = new THREE.CylinderGeometry(1.5, 1.5, 150, 12, 1, true);
  const beamMat = new THREE.MeshBasicMaterial({ color: '#3f86ff', transparent: true, opacity: 0.2, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
  const splatGeo = new THREE.CircleGeometry(1, 9); splatGeo.rotateX(-Math.PI / 2);
  const splatMat = new THREE.MeshBasicMaterial({ color: '#1f4fb8', polygonOffset: true, polygonOffsetFactor: -10, polygonOffsetUnits: -20 });

  // the signal: a pale crimson beam over the Yard while the Proctor is on duty
  const signal = new THREE.Mesh(new THREE.CylinderGeometry(9, 1.2, 260, 16, 1, true), new THREE.MeshBasicMaterial({ color: '#ff5a6e', transparent: true, opacity: 0.1, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  { const uh = world.buildingByName.get('University Hall'); signal.position.set(uh ? uh.cx : 0, 145, uh ? uh.cz : 0); signal.rotation.z = 0.18; }
  signal.visible = false; group.add(signal);

  // grapple reticle
  const reticle = (() => {
    const cv = document.createElement('canvas'); cv.width = cv.height = 64;
    const g = cv.getContext('2d');
    g.strokeStyle = '#f5eddf'; g.lineWidth = 5; g.beginPath(); g.arc(32, 32, 20, 0, 7); g.stroke();
    g.fillStyle = '#dcb766'; g.beginPath(); g.arc(32, 32, 6, 0, 7); g.fill();
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true, sizeAttenuation: false, fog: false }));
    s.scale.set(0.035, 0.035, 1); s.visible = false; s.renderOrder = 10;
    group.add(s);
    return s;
  })();

  // impact sparks
  const SP = 90, spPos = new Float32Array(SP * 3), spCol = new Float32Array(SP * 3), spVel = new Float32Array(SP * 3), spLife = new Float32Array(SP);
  const spGeo = new THREE.BufferGeometry();
  spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3)); spGeo.setAttribute('color', new THREE.BufferAttribute(spCol, 3));
  const sparks = new THREE.Points(spGeo, new THREE.PointsMaterial({ size: 0.22, vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false }));
  sparks.frustumCulled = false; group.add(sparks);
  let spNext = 0;
  const burst = (x, y, z, n = 14, gold = true) => {
    for (let i = 0; i < n; i++) {
      const k = spNext++ % SP, a = rand() * 6.28, up = 1 + rand() * 4, sp = 2 + rand() * 5;
      spPos[k * 3] = x; spPos[k * 3 + 1] = y; spPos[k * 3 + 2] = z;
      spVel[k * 3] = Math.cos(a) * sp; spVel[k * 3 + 1] = up; spVel[k * 3 + 2] = Math.sin(a) * sp;
      spLife[k] = 0.35 + rand() * 0.35;
      spCol[k * 3] = 1; spCol[k * 3 + 1] = gold ? 0.82 : 0.95; spCol[k * 3 + 2] = gold ? 0.3 : 0.9;
    }
  };

  // ---------- crimes
  const baseOf = (id) => {
    if (id === 'stadium' && world.fiftyYard) return { x: world.fiftyYard.x, z: world.fiftyYard.z };
    if (id === 'john-harvard' && world.johnHarvard) { const j = world.johnHarvard; return { x: j.x + j.dx * 9, z: j.z + j.dz * 9 }; }
    const l = world.landmarks.find((m) => m.id === id);
    if (!l) return null;
    const n = game.life.nearestNode(l.x, l.z);
    return n ? { x: n.x, z: n.z } : null;
  };
  const free = (x, z) => !collider.solidAt(x, z) && !world.isWater(x, z) && world.inBounds(x, z, 12);

  const spawnCrime = (def, base) => {
    const crime = { def, x: base.x, z: base.z, enemies: [], alerted: false, decor: new THREE.Group(), done: false };
    const beam = new THREE.Mesh(beamGeo, beamMat); beam.position.set(base.x, 75, base.z); crime.decor.add(beam);
    for (let i = 0; i < 4; i++) {
      const s = new THREE.Mesh(splatGeo, splatMat), a = rand() * 6.28, r = 1 + rand() * 3.5;
      s.position.set(base.x + Math.cos(a) * r, 0.17, base.z + Math.sin(a) * r); s.scale.setScalar(0.5 + rand() * 0.9);
      if (free(s.position.x, s.position.z)) crime.decor.add(s);
    }
    group.add(crime.decor);
    const n = 4 + Math.floor(rand() * 2) + Math.min(2, Math.floor(api.tonight / 2));
    for (let i = 0; i < n; i++) {
      const captain = i === 0 && api.tonight >= 1;
      const ch = makeCharacter(yalieLook(rand, captain), state.quality !== 'low');
      let x = base.x, z = base.z;
      for (let k = 0; k < 10; k++) {
        const a = (i / n) * 6.28 + rand() * 0.8, r = 2 + rand() * 2.2 + k * 0.3;
        const tx = base.x + Math.cos(a) * r, tz = base.z + Math.sin(a) * r;
        if (free(tx, tz)) { x = tx; z = tz; break; }
      }
      if (captain) ch.group.scale.setScalar(1.14);
      const mark = new THREE.Mesh(markGeo, markMat); mark.position.y = 2.35; mark.visible = false; ch.group.add(mark);
      group.add(ch.group);
      crime.enemies.push({
        ch, mark, captain, crime, pos: new THREE.Vector3(x, 0, z), home: { x, z }, heading: Math.atan2(base.x - x, base.z - z),
        state: 'crime', t: 0, hp: captain ? 8 : 4, kx: 0, kz: 0, cool: 1 + rand() * 2, slot: i, dead: false,
      });
    }
    api.crimes.push(crime);
    return crime;
  };
  const removeCrime = (crime) => {
    for (const e of crime.enemies) { group.remove(e.ch.group); for (const m of Object.values(e.ch.parts)) m.geometry.dispose(); }
    group.remove(crime.decor);
    api.crimes = api.crimes.filter((c) => c !== crime);
  };
  const pickCrime = (near) => {
    const open = CRIMES.filter((d) => d.at !== lastCrime && !api.crimes.some((c) => c.def === d)).map((d) => ({ d, b: baseOf(d.at) })).filter((o) => o.b && free(o.b.x, o.b.z));
    if (!open.length) return null;
    for (const o of open) o.dist = Math.hypot(o.b.x - p.pos.x, o.b.z - p.pos.z);
    let pool = near ? open.filter((o) => o.dist > 35).sort((a, b) => a.dist - b.dist).slice(0, 2) : open.filter((o) => o.dist > 160);
    if (!pool.length) pool = open;
    const o = pool[Math.floor(rand() * pool.length)];
    lastCrime = o.d.at;
    return spawnCrime(o.d, o.b);
  };

  // ---------- fighting
  const live = (e) => !e.dead && e.state !== 'down';
  const allEnemies = function* () { for (const c of api.crimes) for (const e of c.enemies) yield e; };
  const headPos = (e, v = new THREE.Vector3()) => v.set(e.pos.x, e.pos.y + 2.1, e.pos.z);

  const knockOut = (e, dx, dz, power = 7) => {
    e.state = 'down'; e.t = 0; e.kx = dx * power; e.kz = dz * power; e.mark.visible = false;
    burst(e.pos.x, 1.3, e.pos.z, 22);
    const left = e.crime.enemies.filter(live).length;
    if (left === 0) game.slowmo(0.55);
  };
  const damage = (e, dmg, dx, dz, word) => {
    e.hp -= dmg;
    api.combo++; comboT = 3.4; api.best = Math.max(api.best, api.combo);
    game.audio.hit(api.combo);
    p.cam.shake = Math.min(0.5, 0.16 + api.combo * 0.02);
    burst(e.pos.x, 1.35, e.pos.z, 10);
    game.ui.bubble(headPos(e), word || HITS[Math.floor(rand() * HITS.length)], 520, 'comic');
    if (e.hp <= 0) knockOut(e, dx, dz, api.combo >= 4 ? 11 : 7);
    else { e.state = 'stagger'; e.t = 0; e.kx = dx * 5; e.kz = dz * 5; e.mark.visible = false; }
    if (api.combo === 4) game.ui.bubble(new THREE.Vector3(p.pos.x, p.pos.y + 2.4, p.pos.z), 'Combo ×4: heavier hits', 1400);
    if (api.combo === 8) game.ui.bubble(new THREE.Vector3(p.pos.x, p.pos.y + 2.4, p.pos.z), 'Combo ×8: knockout blows', 1400);
  };

  api.strike = () => {
    if (strikeCool > 0 || p.dash || p.grapple) return;
    strikeCool = 0.3;
    hand = (hand + 1) % 3; p.attackKind = ['right', 'left', 'kick'][hand]; p.attackT = 0.28;
    // aim with the stick if it is held, otherwise with the camera
    const inp = game.input.move, yaw = p.cam.yaw;
    let ax = -Math.sin(yaw), az = -Math.cos(yaw);
    if (Math.hypot(inp.x, inp.y) > 0.3) { ax = inp.x * Math.cos(yaw) - inp.y * Math.sin(yaw); az = -inp.x * Math.sin(yaw) - inp.y * Math.cos(yaw); const l = Math.hypot(ax, az); ax /= l; az /= l; }
    let best = null, bs = 1e9;
    for (const e of allEnemies()) {
      if (!live(e) || Math.abs(e.pos.y - p.pos.y) > 2.6) continue;
      const dx = e.pos.x - p.pos.x, dz = e.pos.z - p.pos.z, d = Math.hypot(dx, dz);
      if (d > 8) continue;
      const s = d - 3.2 * ((dx * ax + dz * az) / (d || 1)) - (e.state === 'windup' ? 0.8 : 0);
      if (s < bs) { bs = s; best = e; }
    }
    if (!best) { game.audio.whoosh(); return; }
    p.dash = {
      e: best, stop: 1.2, t: 0,
      done: (reached) => {
        if (!reached || !live(best)) return;
        const dx = best.pos.x - p.pos.x, dz = best.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
        damage(best, api.combo >= 8 ? 3 : api.combo >= 4 ? 2 : 1, dx / d, dz / d);
      },
    };
  };
  api.counter = () => {
    if (counterCool > 0) return;
    counterCool = 0.35;
    let best = null, bt = -1;
    for (const e of allEnemies()) {
      if (e.state !== 'windup') continue;
      const d = Math.hypot(e.pos.x - p.pos.x, e.pos.z - p.pos.z);
      if (d < 4.6 && e.t > bt) { bt = e.t; best = e; }
    }
    if (!best) { game.audio.whoosh(); return; }
    const dx = best.pos.x - p.pos.x, dz = best.pos.z - p.pos.z, d = Math.hypot(dx, dz) || 1;
    p.heading = Math.atan2(dx, dz); p.attackKind = 'kick'; p.attackT = 0.28; p.dash = null;
    invuln = 0.6; counterCool = 0.15;
    damage(best, 1, dx / d, dz / d, 'COUNTER');
    if (live(best)) { best.t = -0.6; best.kx = (dx / d) * 9; best.kz = (dz / d) * 9; } // sent reeling for longer
    game.slowmo(0.16);
  };
  const hurt = (e) => {
    if (invuln > 0 || p.grapple || p.frozen) return;
    api.health--; api.combo = 0; invuln = 0.9; regenT = 0; reelT = 0.35;
    const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
    p.vel.x = (dx / d) * 9; p.vel.z = (dz / d) * 9;
    p.cam.shake = 0.45; game.audio.hurt(); game.ui.flash();
    game.ui.bubble(headPos(e), 'Ha!', 700);
    if (api.health <= 0) {
      api.health = MAX_HEALTH;
      for (const m of e.crime.enemies) if (live(m)) { m.state = 'crime'; m.pos.x = m.home.x; m.pos.z = m.home.z; m.mark.visible = false; }
      e.crime.alerted = false;
      const a = rand() * 6.28, n = game.life.nearestNode(p.pos.x + Math.cos(a) * 45, p.pos.z + Math.sin(a) * 45);
      if (n) p.teleport(n.x, n.z, 0);
      game.ui.toast('Out cold', 'You woke up at University Health Services', 'They are still at it. Counter when one winds up, then hit back.', 5200);
    }
  };

  // ---------- grapple
  const tgt = new THREE.Vector3();
  const findGrapple = () => {
    const yaw = p.cam.yaw, fx = -Math.sin(yaw), fz = -Math.cos(yaw), need = p.pos.y + 2.6;
    const hit = collider.raycast(p.pos.x, p.pos.z, fx, fz, 100, () => need);
    if (hit >= 100 || collider.hitSeg < 0) return null;
    const top = collider.segs[collider.hitSeg * 6 + 4];
    return tgt.set(p.pos.x + fx * (hit + 1.3), top + 0.15, p.pos.z + fz * (hit + 1.3));
  };

  // grapple target and input; also used by "fun moves" outside the night mode
  api.grappleTick = (on = true) => {
    const g = !on || p.grapple || p.frozen ? null : findGrapple();
    reticle.visible = !!g;
    if (g) reticle.position.copy(g);
    if (game.input.take('grapple') && g) { p.startGrapple(g.x, g.y, g.z); game.audio.zip(); }
  };

  // ---------- per frame
  api.update = (dt, t) => {
    if (!api.active) return;
    const inp = game.input;
    comboT -= dt; if (comboT <= 0) api.combo = 0;
    invuln -= dt; strikeCool -= dt; counterCool -= dt;
    if (reelT > 0) { reelT -= dt; p.pose = 'reel'; } else p.pose = null;

    // sparks
    for (let k = 0; k < SP; k++) {
      if (spLife[k] <= 0) continue;
      spLife[k] -= dt; spVel[k * 3 + 1] -= 14 * dt;
      spPos[k * 3] += spVel[k * 3] * dt; spPos[k * 3 + 1] += spVel[k * 3 + 1] * dt; spPos[k * 3 + 2] += spVel[k * 3 + 2] * dt;
      if (spLife[k] <= 0) { spCol[k * 3] = spCol[k * 3 + 1] = spCol[k * 3 + 2] = 0; }
    }
    spGeo.attributes.position.needsUpdate = true; spGeo.attributes.color.needsUpdate = true;

    api.grappleTick();
    if (inp.take('strike')) api.strike();
    if (inp.take('counter')) api.counter();

    // enemies
    let fighting = false, nearest = null, nd = 1e9;
    for (const crime of api.crimes.slice()) {
      const dC = Math.hypot(crime.x - p.pos.x, crime.z - p.pos.z);
      if (!crime.done && dC < nd) { nd = dC; nearest = crime; }
      if (crime.calm > 0) crime.calm -= dt;
      if (!crime.alerted && !(crime.calm > 0) && dC < 14 && p.pos.y < 6) {
        crime.alerted = true;
        const e0 = crime.enemies[Math.floor(rand() * crime.enemies.length)];
        game.ui.bubble(headPos(e0), TAUNTS[Math.floor(rand() * TAUNTS.length)], 1800);
        for (const e of crime.enemies) if (e.state === 'crime') { e.state = 'chase'; e.cool = 0.6 + rand() * 1.6; }
      }
      const attackers = crime.enemies.filter((e) => e.state === 'windup').length;
      const maxAttackers = api.tonight >= 3 ? 2 : 1;
      const alive = crime.enemies.filter(live);
      alive.forEach((e, i) => { e.slot = i; });
      for (const e of crime.enemies) {
        if (e.dead) continue;
        e.t += dt;
        const dx = p.pos.x - e.pos.x, dz = p.pos.z - e.pos.z, d = Math.hypot(dx, dz) || 1;
        let speed = 0, pose = null;
        if (e.state === 'crime') { pose = 'spray'; e.heading = Math.atan2(crime.x - e.pos.x, crime.z - e.pos.z); }
        else if (e.state === 'chase') {
          fighting = true; pose = 'guard';
          // give up if the Proctor is out of reach (far away, or behind a fence) and go back to the prank
          e.farT = d > 5.5 ? (e.farT || 0) + dt : 0;
          if (d > 60 || e.farT > 8) { e.state = 'crime'; e.farT = 0; e.pos.x = e.home.x; e.pos.z = e.home.z; crime.alerted = false; crime.calm = 3; }
          const a = (e.slot / Math.max(1, alive.length)) * 6.28 + t * 0.25, ring = p.pos.y > 2.5 ? 4.5 : 2.0;
          const tx = p.pos.x + Math.cos(a) * ring - e.pos.x, tz = p.pos.z + Math.sin(a) * ring - e.pos.z, tl = Math.hypot(tx, tz);
          if (tl > 0.35) {
            speed = Math.min(e.captain ? 3.7 : 4.4, tl * 4);
            const nx = e.pos.x + (tx / tl) * speed * dt, nz = e.pos.z + (tz / tl) * speed * dt, tmp = { x: nx, z: nz };
            collider.resolve(tmp, 0.36, 0);
            if (!world.isWater(tmp.x, tmp.z)) { e.pos.x = tmp.x; e.pos.z = tmp.z; }
          }
          e.heading = Math.atan2(dx, dz);
          e.cool -= dt;
          if (e.cool <= 0 && d < 2.9 && Math.abs(p.pos.y - e.pos.y) < 2 && attackers < maxAttackers && !crime.enemies.some((m) => m !== e && m.state === 'windup' && m.t < 0.3)) {
            e.state = 'windup'; e.t = 0; e.mark.visible = true; game.audio.tell();
          }
        } else if (e.state === 'windup') {
          fighting = true; pose = 'windup'; e.heading = Math.atan2(dx, dz);
          e.mark.scale.setScalar(1 + Math.sin(e.t * 22) * 0.25);
          if (e.t > (e.captain ? 0.62 : 0.78)) {
            e.mark.visible = false; e.state = 'chase'; e.cool = 1.4 + rand() * 1.8;
            if (d < 2.8 && Math.abs(p.pos.y - e.pos.y) < 2) hurt(e);
          }
        } else if (e.state === 'stagger') {
          fighting = true; pose = 'reel';
          if (e.t > 0.5) { e.state = 'chase'; e.cool = 0.5 + rand(); }
        } else if (e.state === 'down') {
          e.ch.group.rotation.x += (-Math.PI / 2 - e.ch.group.rotation.x) * Math.min(1, dt * 9);
          if (e.t > 1.9) {
            e.dead = true; e.ch.group.visible = false;
            burst(e.pos.x, 0.5, e.pos.z, 12, false);
            game.ui.bubble(new THREE.Vector3(e.pos.x, 1.2, e.pos.z), EXITS[Math.floor(rand() * EXITS.length)], 1500);
          }
        }
        // knockback
        if (e.kx || e.kz) {
          const tmp = { x: e.pos.x + e.kx * dt, z: e.pos.z + e.kz * dt };
          collider.resolve(tmp, 0.36, 0);
          if (!world.isWater(tmp.x, tmp.z)) { e.pos.x = tmp.x; e.pos.z = tmp.z; }
          const k = Math.max(0, 1 - dt * 6); e.kx *= k; e.kz *= k;
          if (Math.abs(e.kx) + Math.abs(e.kz) < 0.05) e.kx = e.kz = 0;
        }
        // dive or glide straight into one of them
        if (live(e) && !p.onGround && !p.grapple && (p.speed > 10 || p.vy < -9) && d < 1.5 && Math.abs(p.pos.y - e.pos.y) < 1.9) {
          damage(e, 9, -dx / d, -dz / d, 'GLIDE KICK'); p.vy = 6.5; invuln = 0.5;
        }
        const gp = e.ch.group;
        gp.position.set(e.pos.x, e.state === 'down' ? 0.42 : 0.1, e.pos.z);
        if (e.state !== 'down') { gp.rotation.x = 0; e.ch.animate(dt, { speed: speed * 1.4, pose }); }
        let dh = e.heading - gp.rotation.y; dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        gp.rotation.y += dh * Math.min(1, dt * 10);
      }
      if (!crime.done && crime.enemies.every((e) => e.dead || e.state === 'down')) {
        crime.done = true; crime.doneT = 0;
        api.tonight++; state.crimes = (state.crimes || 0) + 1; state.bestCombo = Math.max(state.bestCombo || 0, api.best); state.save();
        game.ui.toast(`Prank foiled · ${api.tonight} tonight`, crime.def.done, `Best combo ×${api.best}. The next one is already under way.`, 4800);
        game.audio.quest();
        if (state.crimes >= 5) game.complete('crimes');
        spawnT = 2.5;
      }
      if (crime.done) { crime.doneT += dt; if (crime.doneT > 3.2) removeCrime(crime); }
    }
    for (const c of api.crimes) c.decor.children[0].material.opacity = 0.16 + Math.sin(t * 3) * 0.05;

    // keep two pranks going
    spawnT -= dt;
    if (spawnT <= 0 && api.crimes.filter((c) => !c.done).length < 2) { pickCrime(false); spawnT = 4; }
    // catch your breath between fights
    if (!fighting && api.health < MAX_HEALTH) { regenT += dt; if (regenT > 3.5) { regenT = 0; api.health++; } }

    api.nearest = nearest;
    let bearing = 0;
    if (nearest) bearing = Math.atan2(nearest.x - p.pos.x, -(nearest.z - p.pos.z)) + p.cam.yaw;
    game.ui.hero({ health: api.health, max: MAX_HEALTH, combo: api.combo, crime: nearest ? nearest.def.text : 'All quiet. For now.', dist: nearest ? nd : -1, bearing });
  };

  api.enter = () => {
    if (api.active) return;
    api.active = true; api.health = MAX_HEALTH; api.combo = 0; api.best = 0; api.tonight = 0;
    if (game.shuttles.riding) game.leaveBus();
    p.setHero(true); game.input.hero = true; signal.visible = true;
    game.env.rain = true; game.env.apply(state.season, 'watch');
    game.audio.night = true; game.audio.sting();
    document.documentElement.classList.add('hero');
    pickCrime(true); spawnT = 3;
    game.ui.toast('The Night Proctor', 'Cambridge needs you', 'Yale pranksters are loose on campus. Follow the blue beams, and aim at a rooftop to grapple.', 7000);
  };
  api.exit = () => {
    if (!api.active) return;
    api.active = false;
    for (const c of api.crimes.slice()) removeCrime(c);
    p.setHero(false); p.pose = null; game.input.hero = false; signal.visible = false; reticle.visible = false;
    game.env.rain = false; game.env.apply(state.season, state.time);
    game.audio.night = state.time === 'night';
    document.documentElement.classList.remove('hero');
    game.ui.toast('Off duty', 'The gown goes back in the closet', `${state.crimes || 0} pranks foiled all time.`, 3600);
  };
  return api;
}
