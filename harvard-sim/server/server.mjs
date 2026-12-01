// Presence relay for Harvard Simulator.
//
//   PORT=8787 node server.mjs
//
// It only relays: positions, a look (colours), one of a fixed list of phrases, and who is "it".
// There is no free text and no accounts, so there is nothing to moderate and nothing personal
// stored. Everything is in memory and gone when a player disconnects.

import http from 'node:http';
import { WebSocketServer } from 'ws';

const PORT = +(process.env.PORT || 8787), MAX = 80, PHRASES = 8, TICK = 125;
// Plain HTTP answers health checks (hosts such as Render need one); WebSockets share the port.
const server = http.createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/plain', 'access-control-allow-origin': '*' }); res.end(`campus relay ok, ${players.size} on campus\n`); });
const wss = new WebSocketServer({ server, maxPayload: 2048 });
const players = new Map(); // ws -> player
let nextId = 1, it = 0, itSince = 0;

const send = (ws, m) => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
const all = (m, except) => { const s = JSON.stringify(m); for (const ws of players.keys()) if (ws !== except && ws.readyState === 1) ws.send(s); };
const num = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);
const hex = (v) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : '#888888');
const word = (v, list) => (list.includes(v) ? v : list[0]);
const cleanLook = (l = {}) => ({ skin: hex(l.skin), hair: hex(l.hair), top: hex(l.top), bottom: hex(l.bottom), hairStyle: word(l.hairStyle, ['short', 'long', 'bun', 'buzz']), hat: word(l.hat, ['none', 'beanie', 'cap']), bag: word(l.bag, ['backpack', 'none']) });

wss.on('connection', (ws) => {
  if (players.size >= MAX) { send(ws, { t: 'full' }); ws.close(); return; }
  const p = { id: nextId++, x: 0, y: 0, z: 0, h: 0, m: 0, s: 0, look: cleanLook(), said: 0, alive: true };
  p.n = `Student ${p.id % 1000}`;
  players.set(ws, p);
  send(ws, { t: 'hi', id: p.id, n: p.n, it, who: [...players.values()].filter((q) => q !== p).map((q) => ({ id: q.id, n: q.n, look: q.look })) });
  all({ t: 'join', id: p.id, n: p.n, look: p.look }, ws);

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (m.t === 's') { p.x = num(m.x, -3000, 3000); p.y = num(m.y, -5, 300); p.z = num(m.z, -3000, 3000); p.h = num(m.h, -10, 10); p.m = num(m.m, 0, 9) | 0; p.s = num(m.s, 0, 99); }
    else if (m.t === 'look') { p.look = cleanLook(m.look); all({ t: 'look', id: p.id, look: p.look }, ws); }
    else if (m.t === 'say') { const now = Date.now(); if (now - p.said > 1500 && Number.isInteger(m.i) && m.i >= 0 && m.i < PHRASES) { p.said = now; all({ t: 'say', id: p.id, i: m.i }, ws); } }
    else if (m.t === 'it') { if (!it) { it = p.id; itSince = Date.now(); all({ t: 'it', id: it }); } }
    else if (m.t === 'tag') {
      // only whoever is "it" can tag, only someone actually next to them, and not straight back
      const q = [...players.values()].find((o) => o.id === m.to);
      if (p.id === it && q && Date.now() - itSince > 2500 && Math.hypot(q.x - p.x, q.z - p.z) < 3.5 && Math.abs(q.y - p.y) < 3) { it = q.id; itSince = Date.now(); all({ t: 'it', id: it, by: p.id }); }
    }
  });
  ws.on('pong', () => { p.alive = true; });
  ws.on('close', () => { players.delete(ws); if (it === p.id) { it = 0; all({ t: 'it', id: 0 }); } all({ t: 'leave', id: p.id }); });
  ws.on('error', () => {});
});

setInterval(() => {
  if (!players.size) return;
  const w = [...players.values()].map((p) => [p.id, +p.x.toFixed(2), +p.y.toFixed(2), +p.z.toFixed(2), +p.h.toFixed(2), p.m, +p.s.toFixed(1)]);
  all({ t: 'w', p: w });
}, TICK);
setInterval(() => { for (const [ws, p] of players) { if (!p.alive) { ws.terminate(); continue; } p.alive = false; try { ws.ping(); } catch { /* closing */ } } }, 15000);
server.listen(PORT, () => console.log(`campus relay listening on :${PORT}`));

// Free hosts put an idle service to sleep, and the first player after that waits for it to wake.
// Requesting our own public address every ten minutes counts as traffic and keeps it up. Render
// sets RENDER_EXTERNAL_URL for us; set KEEP_AWAKE=0 to switch this off.
const self = process.env.KEEP_AWAKE_URL || process.env.RENDER_EXTERNAL_URL;
if (self && process.env.KEEP_AWAKE !== '0') {
  const ping = () => { import(self.startsWith('https') ? 'node:https' : 'node:http').then((h) => h.get(self, (res) => res.resume()).on('error', () => {})); };
  setInterval(ping, 10 * 60 * 1000);
  console.log(`keeping awake by pinging ${self} every 10 minutes`);
}
