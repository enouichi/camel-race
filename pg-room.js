// غرف «جزيرة البطاريق»: خادم يحسم اللعب بمعدل ٣٠ خطوة في الثانية
'use strict';
const SIM = require('./pg-sim.js');
const rooms = new Map();
const CH = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAXR = 400, IDLE_MS = 5 * 60 * 1000, RECON_MS = 15000;
const rcode = () => { let c; do { c = ''; for (let i = 0; i < 6; i++) c += CH[Math.floor(Math.random() * CH.length)]; } while (rooms.has(c)); return c; };
const rtok = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
const send = (ws, m) => { if (ws && ws.readyState === 1) try { ws.send(JSON.stringify(m)); } catch (e) { } };
const cleanName = n => String(n || 'بطل').replace(/[<>&"'`\\]/g, '').trim().slice(0, 12) || 'بطل';
function lobbyMsg(r) {
  const P = r.players;
  return { t: 'pg_lobby', arena: r.arena, names: [P[0] ? P[0].name : '', P[1] ? P[1].name : ''], colors: [P[0] ? P[0].color : 'ember', P[1] ? P[1].color : (P[0] && P[0].color === 'ember' ? 'tide' : 'ember')], ready: [P[0] ? P[0].ready : 0, P[1] ? P[1].ready : 0] };
}
function bc(r, m) { r.players.forEach(p => send(p.ws, m)); }
function touch(r) { r.last = Date.now(); }
function startGame(r) {
  r.state = 'play'; r.g = SIM.newGame(r.arena, r.swap, true); r.paused = false; r.acc = 0; r.lastT = Date.now();
  r.players.forEach(p => { p.again = 0; p.th = null; p.dash = 0; p.mx = p.mz = 0; p.seq = 0; });
  bc(r, { t: 'pg_start', arena: r.arena, swap: r.swap, names: [r.players[0].name, r.players[1].name], colors: [r.players[0].color, r.players[1].color] });
}
function drop(r, why) { bc(r, { t: 'pg_gone', why }); r.players.forEach(p => { if (p.ws) p.ws.pg = null; }); rooms.delete(r.code); }
function handle(ws, m) {
  const t = m.t;
  if (t === 'pg_create') {
    if (ws.pg) return; if (rooms.size >= MAXR) return send(ws, { t: 'pg_err', e: 'many' });
    const color = m.color === 'tide' ? 'tide' : 'ember', arena = Math.max(0, Math.min(2, m.arena | 0));
    const r = { code: rcode(), players: [], arena, state: 'lobby', swap: 0, last: Date.now(), g: null, paused: false };
    const p = { ws, token: rtok(), name: cleanName(m.name), color, ready: 0, conn: true, slot: 0, mx: 0, mz: 0, th: null, dash: 0, seq: 0 };
    r.players.push(p); rooms.set(r.code, r); ws.pg = { r, p };
    send(ws, { t: 'pg_created', code: r.code, token: p.token, slot: 0, color, arena }); bc(r, lobbyMsg(r)); return;
  }
  if (t === 'pg_join') {
    if (ws.pg) return; const code = String(m.code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length !== 6) return send(ws, { t: 'pg_err', e: 'bad' });
    const r = rooms.get(code); if (!r) return send(ws, { t: 'pg_err', e: 'no_room' });
    if (r.players.length >= 2) return send(ws, { t: 'pg_err', e: r.state === 'play' ? 'busy' : 'full' });
    if (r.state !== 'lobby') return send(ws, { t: 'pg_err', e: 'busy' });
    const color = r.players[0].color === 'ember' ? 'tide' : 'ember';
    const p = { ws, token: rtok(), name: cleanName(m.name), color, ready: 0, conn: true, slot: 1, mx: 0, mz: 0, th: null, dash: 0, seq: 0 };
    r.players.push(p); ws.pg = { r, p }; touch(r); r.players[0].ready = 0;
    send(ws, { t: 'pg_joined', code: r.code, token: p.token, slot: 1, color, arena: r.arena }); bc(r, lobbyMsg(r)); return;
  }
  if (t === 'pg_resume') {
    const r = rooms.get(String(m.code || '').toUpperCase()); if (!r) return send(ws, { t: 'pg_gone' });
    const p = r.players.find(x => x.token === m.token); if (!p) return send(ws, { t: 'pg_gone' });
    if (p.ws && p.ws !== ws) { try { p.ws.pg = null; p.ws.close(); } catch (e) { } }
    p.ws = ws; p.conn = true; p.discAt = 0; ws.pg = { r, p }; touch(r);
    if (r.players.every(x => x.conn)) { if (r.paused) { r.paused = false; r.lastT = Date.now(); bc(r, { t: 'pg_unpause' }); } }
    send(ws, { t: 'pg_resumed' }); if (r.state === 'lobby') bc(r, lobbyMsg(r)); return;
  }
  const c = ws.pg; if (!c) return; const r = c.r, p = c.p; touch(r);
  if (t === 'pg_in') {
    if (r.state !== 'play') return;
    const n = v => { v = +v; return isFinite(v) ? Math.max(-1, Math.min(1, v)) : 0; };
    p.mx = n(m.mx); p.mz = n(m.mz); const sq = m.seq | 0; if (sq > p.seq) p.seq = sq;
    if (Array.isArray(m.th) && m.th.length === 2 && isFinite(+m.th[0]) && isFinite(+m.th[1])) p.th = [+m.th[0], +m.th[1]];
    if (m.dash) p.dash = 1; return;
  }
  if (t === 'pg_ready') { if (r.state !== 'lobby' || r.players.length < 2) return; p.ready = m.v ? 1 : 0; bc(r, lobbyMsg(r)); if (r.players.every(x => x.ready)) { r.players.forEach(x => x.ready = 0); startGame(r); } return; }
  if (t === 'pg_arena') { if (p.slot !== 0 || r.state !== 'lobby') return; r.arena = Math.max(0, Math.min(2, m.a | 0)); r.players.forEach(x => x.ready = 0); bc(r, lobbyMsg(r)); return; }
  if (t === 'pg_again') { if (r.state !== 'over') return; p.again = 1; if (r.players.length === 2 && r.players.every(x => x.again)) { r.swap ^= 1; startGame(r); } return; }
  if (t === 'pg_change') { if (p.slot !== 0 || r.state !== 'over') return; r.state = 'lobby'; r.g = null; r.players.forEach(x => { x.ready = 0; x.again = 0; }); bc(r, lobbyMsg(r)); return; }
  if (t === 'pg_leave') { leave(ws); return; }
}
function leave(ws) {
  const c = ws.pg; if (!c) return; ws.pg = null; const r = c.r, p = c.p;
  if (r.state === 'play' && r.players.length === 2) { p.conn = false; p.ws = null; p.discAt = Date.now() - RECON_MS - 1; r.paused = true; p.left = 1; return; }
  if (p.slot === 0) { r.players = r.players.filter(x => x !== p); drop(r, 'host'); return; }
  r.players = r.players.filter(x => x !== p); r.players.forEach(x => x.ready = 0); r.state = 'lobby'; bc(r, { t: 'pg_peerleft' }); bc(r, lobbyMsg(r));
}
function onClose(ws) {
  const c = ws.pg; if (!c) return; const r = c.r, p = c.p;
  if (r.state === 'play' && r.players.length === 2) { p.conn = false; p.discAt = Date.now(); p.ws = null; r.paused = true; ws.pg = null; return; }
  if (r.state === 'over' || r.state === 'lobby') {
    // في الانتظار أو شاشة النتيجة: أعطه مهلة قصيرة للعودة ثم احذفه
    p.conn = false; p.discAt = Date.now(); p.ws = null; ws.pg = null; return;
  }
}
function tick() {
  const now = Date.now();
  for (const r of rooms.values()) {
    if (r.state !== 'play' || !r.g) continue;
    const dis = r.players.find(p => !p.conn);
    if (dis) {
      r.paused = true; const left = Math.max(0, Math.ceil((RECON_MS - (now - dis.discAt)) / 1000));
      if (!r.pn || now - r.pn > 1000) { r.pn = now; r.players.forEach(p => p.conn && send(p.ws, { t: 'pg_pause', left })); }
      if (now - dis.discAt > RECON_MS) {
        const wi = r.players.findIndex(p => p.conn); const g = r.g;
        g.over = true; g.winner = wi >= 0 ? (wi ^ r.swap) : -1; g.reason = 'forfeit'; g.ev = [{ t: 'over', w: g.winner, reason: 'forfeit' }]; r.state = 'over';
        r.players.forEach((p, s) => p.conn && send(p.ws, { t: 'pg_s', s: SIM.snapshot(g, s ^ r.swap, p.seq) }));
        r.players = r.players.filter(p => p.conn); r.players.forEach(p => p.slot = 0);
      }
      r.lastT = now; continue;
    }
    r.paused = false;
    r.acc += Math.min(200, now - r.lastT); r.lastT = now; let n = 0;
    while (r.acc >= 33.34 && n < 4) {
      r.acc -= 33.34; n++;
      const ins = [{}, {}];
      r.players.forEach((p, s) => { ins[s ^ r.swap] = { mx: p.mx, mz: p.mz, th: p.th, dash: p.dash }; p.th = null; p.dash = 0; });
      SIM.step(r.g, ins);
      r.players.forEach((p, s) => send(p.ws, { t: 'pg_s', s: SIM.snapshot(r.g, s ^ r.swap, p.seq) }));
      if (r.g.over) { r.state = 'over'; break; }
    }
  }
}
setInterval(tick, 16);
setInterval(() => {
  const now = Date.now();
  for (const r of rooms.values()) {
    const allGone = r.players.length && r.players.every(p => !p.conn && now - p.discAt > 60000);
    if (now - r.last > IDLE_MS || allGone) drop(r, 'idle');
    else if (r.state !== 'play') { const x = r.players.find(p => !p.conn && now - p.discAt > RECON_MS); if (x) { if (x.slot === 0) drop(r, 'host'); else { r.players = r.players.filter(p => p !== x); r.state = 'lobby'; r.players.forEach(p => p.ready = 0); bc(r, lobbyMsg(r)); } } }
  }
}, 15000);
module.exports = { handle, onClose, rooms };
