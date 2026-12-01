import * as THREE from 'three';

// Timed runs: Harvard's answer to "can I make it across campus before class starts".
export const RUNS = [
  { id: 'late', name: 'Late for class', blurb: 'Radcliffe Quad to Sever Hall. Your nine o\'clock started two minutes ago.', from: 'quad', stops: ['sever'], gold: 150 },
  { id: 'gates', name: 'Gate crawl', blurb: 'Pass through every named gate of the Yard, in any order.', from: 'johnston-gate', gates: true, gold: 210 },
  { id: 'river', name: 'River loop', blurb: 'Weeks Footbridge, the Stadium, Anderson Bridge and back to Weeks.', from: 'weeks', stops: ['stadium', 'anderson', 'weeks'], gold: 260 },
  { id: 'houses', name: 'House crawl', blurb: 'Touch all nine River Houses, in any order.', from: 'adams', any: ['adams', 'quincy', 'lowell', 'winthrop', 'eliot', 'kirkland', 'leverett', 'dunster', 'mather'], gold: 240 },
];
export const fmtTime = (s) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`;

export function createRuns(game) {
  const { world, scene, state } = game;
  const L = (id) => world.landmarks.find((l) => l.id === id);
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 150, 12, 1, true), new THREE.MeshBasicMaterial({ color: '#ffd76a', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
  beam.visible = false; scene.add(beam);
  const api = { active: null, t: 0, countdown: 0 };

  const targets = (run) => {
    if (run.gates) return world.pois.filter((p) => p.k === 'gate').map((p) => ({ name: p.n, x: p.x, z: p.z, r: 6 }));
    return (run.stops || run.any).map((id) => { const l = L(id); return l ? { name: l.name, x: l.x, z: l.z, r: Math.min(l.r, 30) + 4, building: l.building } : null; }).filter(Boolean);
  };
  api.start = (id) => {
    const run = RUNS.find((r) => r.id === id), from = run && L(run.from);
    if (!from) return;
    if (game.night.active) game.setSetting('watch', false);
    game.travel(from.x, from.z, run.name);
    api.active = { run, left: targets(run), ordered: !!run.stops, total: 0 };
    api.active.total = api.active.left.length;
    api.t = 0; api.countdown = 3; game.player.frozen = true;
    document.documentElement.classList.add('tracking');
    game.ui.toast('Timed run', run.name, run.blurb, 3000);
  };
  api.cancel = (why) => {
    if (!api.active) return;
    api.active = null; beam.visible = false; game.player.frozen = false;
    document.documentElement.classList.remove('tracking');
    if (why) game.ui.toast('Timed run', 'Run abandoned', why, 2600);
  };
  api.update = (dt, time) => {
    const a = api.active;
    if (!a) return;
    const p = game.player.pos;
    if (api.countdown > 0) {
      const before = Math.ceil(api.countdown); api.countdown -= dt;
      if (Math.ceil(api.countdown) !== before && api.countdown > 0) game.audio.tell();
      if (api.countdown <= 0) { game.player.frozen = false; game.audio.ding(); }
    } else api.t += dt;
    // which checkpoint are we after?
    let next = a.left[0], nd = next ? Math.hypot(next.x - p.x, next.z - p.z) : 0;
    if (!a.ordered) for (const c of a.left) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < nd) { nd = d; next = c; } }
    if (next && api.countdown <= 0 && nd < next.r) {
      a.left.splice(a.left.indexOf(next), 1); game.audio.chime();
      if (!a.left.length) {
        const best = state.best[a.run.id], record = !best || api.t < best;
        if (record) { state.best[a.run.id] = Math.round(api.t * 10) / 10; state.save(); }
        game.ui.toast(a.run.name, fmtTime(api.t), `${record ? 'New personal best.' : `Best ${fmtTime(best)}.`} ${api.t <= a.run.gold ? 'Gold time!' : `Gold is under ${fmtTime(a.run.gold)}.`}`, 6500);
        game.audio.quest();
        if (a.run.id === 'late' && api.t <= a.run.gold) game.complete('late');
        api.cancel();
        return;
      }
      return;
    }
    if (next) { beam.visible = true; beam.position.set(next.x, 75, next.z); beam.material.opacity = 0.18 + Math.sin(time * 4) * 0.06; }
    const clock = api.countdown > 0 ? `Ready… ${Math.ceil(api.countdown)}` : fmtTime(api.t);
    game.ui.track({ title: `${a.run.name} · ${a.total - a.left.length}/${a.total}`, text: next ? next.name : '', dist: nd, bearing: next ? Math.atan2(next.x - p.x, -(next.z - p.z)) + game.player.cam.yaw : 0, extra: clock });
  };
  return api;
}
