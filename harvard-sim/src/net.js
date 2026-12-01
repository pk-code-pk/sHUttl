import * as THREE from 'three';
import { makeCharacter } from './character.js';
import { SERVER_URL } from './config.js';

export const PHRASES = ['Hi!', 'Follow me', 'Race you to the Quad', 'Go Crimson!', 'Anyone seen Remy?', 'The shuttle is here', 'Meet at the statue', 'Good luck on finals'];
const MODES = ['walk', 'bike', 'glide', 'hero', 'heroglide', 'climb'];

// Other people on campus. Does nothing at all unless a server is configured.
export function createNet(game) {
  let url = SERVER_URL;
  try { url = window.CAMPUS_SERVER || new URLSearchParams(location.search).get('server') || url; } catch { /* keep default */ }
  const api = { online: false, id: 0, name: '', it: 0, players: new Map(), count: 0 };
  if (!url) { api.update = () => {}; api.say = () => {}; api.sendLook = () => {}; api.startTag = () => {}; return api; }

  const { scene } = game;
  const group = new THREE.Group(); group.name = 'others'; scene.add(group);
  let ws = null, retry = 0, sendT = 0, tagCool = 0;
  const tag = (text, hot) => {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d'); g.font = '600 30px Figtree, system-ui, sans-serif';
    const w = Math.min(250, g.measureText(text).width + 30);
    g.fillStyle = hot ? 'rgba(165, 28, 48, 0.92)' : 'rgba(20, 8, 11, 0.72)'; g.beginPath(); g.roundRect((256 - w) / 2, 8, w, 48, 24); g.fill();
    g.fillStyle = '#f5eddf'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 128, 33, 236);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false })); s.scale.set(2.6, 0.65, 1); s.position.y = 2.25;
    return s;
  };
  const add = (id, n, look) => {
    if (id === api.id || api.players.has(id)) return;
    const ch = makeCharacter(look, false); ch.group.visible = false; group.add(ch.group);
    const o = { id, n, ch, x: 0, y: 0, z: 0, h: 0, tx: 0, ty: 0, tz: 0, th: 0, m: 0, s: 0, seen: false, label: tag(n, false) };
    ch.group.add(o.label); api.players.set(id, o);
  };
  const remove = (id) => { const o = api.players.get(id); if (!o) return; group.remove(o.ch.group); for (const m of Object.values(o.ch.parts)) m.geometry.dispose(); api.players.delete(id); };
  const relabel = () => { for (const o of api.players.values()) { o.ch.group.remove(o.label); o.label = tag(o.id === api.it ? `${o.n} · it` : o.n, o.id === api.it); o.ch.group.add(o.label); } };

  const connect = () => {
    try { ws = new WebSocket(url); } catch { return; }
    ws.onopen = () => { retry = 0; api.sendLook(); };
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.t === 'hi') { document.documentElement.classList.add('online'); api.online = true; api.id = m.id; api.name = m.n; api.it = m.it; for (const q of m.who) add(q.id, q.n, q.look); relabel(); game.ui.toast('Campus is live', `You are ${m.n}`, m.who.length ? `${m.who.length} other ${m.who.length === 1 ? 'person is' : 'people are'} here. Keys 1 to 8 say something, Y starts a game of tag.` : 'Just you on campus right now. Share the link.', 5200); }
      else if (m.t === 'join') add(m.id, m.n, m.look);
      else if (m.t === 'leave') remove(m.id);
      else if (m.t === 'look') { const o = api.players.get(m.id); if (o) o.ch.setLook(m.look); }
      else if (m.t === 'say') { const o = api.players.get(m.id); if (o && PHRASES[m.i]) game.ui.bubble(new THREE.Vector3(o.x, o.y + 2.5, o.z), PHRASES[m.i], 3000); }
      else if (m.t === 'it') {
        const was = api.it; api.it = m.id; relabel();
        if (m.id === api.id) { game.ui.toast('Tag', 'You\'re it', 'Run into someone to pass it on.', 3200); game.audio.tell(); tagCool = 2.6; }
        else if (was === api.id && m.id) game.ui.toast('Tag', 'Tagged!', 'Now run.', 2200);
        else if (m.id && !was) { const o = api.players.get(m.id); game.ui.toast('Tag', `${o ? o.n : 'Someone'} is it`, 'Keep your distance.', 2600); }
      } else if (m.t === 'w') {
        for (const [id, x, y, z, h, mo, s] of m.p) {
          const o = api.players.get(id); if (!o) continue;
          o.tx = x; o.ty = y; o.tz = z; o.th = h; o.m = mo; o.s = s;
          if (!o.seen) { o.seen = true; o.x = x; o.y = y; o.z = z; o.h = h; }
        }
        api.count = m.p.length;
      }
    };
    ws.onclose = () => { document.documentElement.classList.remove('online'); api.online = false; for (const id of [...api.players.keys()]) remove(id); retry = Math.min(30, retry * 2 + 2); setTimeout(connect, retry * 1000); };
    ws.onerror = () => {};
  };
  const send = (m) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); };
  api.sendLook = () => { const l = game.state.look; send({ t: 'look', look: { skin: l.skin, hair: l.hair, top: l.top, bottom: l.bottom, hairStyle: l.hairStyle, hat: l.hat, bag: l.bag } }); };
  api.say = (i) => { if (!api.online || !PHRASES[i]) return; send({ t: 'say', i }); const p = game.player.pos; game.ui.bubble(new THREE.Vector3(p.x, p.y + 2.5, p.z), PHRASES[i], 3000); };
  api.startTag = () => { if (api.online && !api.it) send({ t: 'it' }); };

  api.update = (dt) => {
    if (!api.online) return;
    const p = game.player;
    sendT -= dt; tagCool -= dt;
    if (sendT <= 0) {
      sendT = 0.125;
      const mode = p.climbing ? 5 : p.hero ? (p.gliding ? 4 : 3) : p.gliding ? 2 : p.mode === 'bike' ? 1 : 0;
      send({ t: 's', x: p.pos.x, y: p.hidden ? -4 : p.pos.y, z: p.pos.z, h: p.heading, m: mode, s: p.speed });
    }
    for (const o of api.players.values()) {
      if (!o.seen) continue;
      const k = Math.min(1, dt * 9);
      o.x += (o.tx - o.x) * k; o.y += (o.ty - o.y) * k; o.z += (o.tz - o.z) * k;
      let dh = o.th - o.h; dh = Math.atan2(Math.sin(dh), Math.cos(dh)); o.h += dh * k;
      const g = o.ch.group, d = Math.hypot(o.x - p.pos.x, o.z - p.pos.z);
      g.visible = o.y > -3 && d < 260;
      if (!g.visible) continue;
      g.position.set(o.x, o.y + 0.1, o.z); g.rotation.y = o.h;
      const mode = MODES[o.m] || 'walk';
      o.ch.animate(dt, { speed: o.s, air: mode === 'glide' || mode === 'heroglide', glide: mode === 'glide' || mode === 'heroglide', bike: mode === 'bike', pose: mode === 'climb' ? 'climb' : null });
      o.label.visible = d < 90;
      // tag: whoever is it passes it on by touching
      if (api.it === api.id && tagCool <= 0 && d < 1.7 && Math.abs(o.y - p.pos.y) < 2.5) { tagCool = 1; send({ t: 'tag', to: o.id }); }
    }
  };
  connect();
  return api;
}
