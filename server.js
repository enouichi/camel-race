// خادم سباق الجِمال: يقدّم اللعبة ويمرّر رسائل الغرف بين اللاعبين عبر WebSocket
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const PG = require('./pg-room.js'); // غرف «جزيرة البطاريق»

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.glb': 'model/gltf-binary',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json'
};


// ===== لوحة المتصدرين (تُحفظ في الذاكرة + ملف scores.json إن أمكن) =====
const SC_FILE = path.join(__dirname, 'scores.json');
let scores = [];
try { scores = JSON.parse(fs.readFileSync(SC_FILE, 'utf8')); if (!Array.isArray(scores)) scores = []; } catch {}
let scDirty = false;
setInterval(() => { if (!scDirty) return; scDirty = false; fs.writeFile(SC_FILE, JSON.stringify(scores), () => {}); }, 15000);
const ipHits = new Map();
function scApi(req, res, u) {
  const H = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  if (req.method === 'GET') { res.writeHead(200, H); return res.end(JSON.stringify(scores.slice(0, 10))); }
  if (req.method !== 'POST') { res.writeHead(405, H); return res.end('{}'); }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(), h = (ipHits.get(ip) || []).filter(t => now - t < 60000);
  if (h.length >= 12) { res.writeHead(429, H); return res.end('{}'); }
  h.push(now); ipHits.set(ip, h);
  let body = '';
  req.on('data', d => { body += d; if (body.length > 2000) req.destroy(); });
  req.on('end', () => {
    let m; try { m = JSON.parse(body); } catch { res.writeHead(400, H); return res.end('{}'); }
    const name = String(m.name || '').replace(/[<>&"'`\\]/g, '').trim().slice(0, 14) || 'لاعب';
    const score = Math.floor(Number(m.score)), dist = Math.floor(Number(m.dist) || 0);
    if (!(score > 0) || score > 5e6) { res.writeHead(400, H); return res.end('{}'); }
    scores.push({ name, score, dist, t: now });
    scores.sort((a, b) => b.score - a.score);
    scores = scores.slice(0, 100); scDirty = true;
    const rank = scores.findIndex(x => x.t === now && x.score === score) + 1;
    res.writeHead(200, H); res.end(JSON.stringify({ rank: rank || 0, top: scores.slice(0, 10) }));
  });
}



// ===== فائزو الشطرنج (تحدّي لاعبين) =====
const CW_FILE = path.join(process.env.DATA_DIR || __dirname, 'chess-wins.json');
let cwins = [];
try { cwins = JSON.parse(fs.readFileSync(CW_FILE, 'utf8')); if (!Array.isArray(cwins)) cwins = []; } catch {}
let cwDirty = false;
setInterval(() => { if (!cwDirty) return; cwDirty = false; fs.writeFile(CW_FILE, JSON.stringify(cwins), () => {}); }, 10000);
const cwHits = new Map();
function cwApi(req, res) {
  const H = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  if (req.method === 'GET') { res.writeHead(200, H); return res.end(JSON.stringify(cwins.slice(0, 20))); }
  if (req.method !== 'POST') { res.writeHead(405, H); return res.end('{}'); }
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const now = Date.now(), h = (cwHits.get(ip) || []).filter(t => now - t < 60000);
  if (h.length >= 6) { res.writeHead(429, H); return res.end('{}'); }
  h.push(now); cwHits.set(ip, h);
  let body = '';
  req.on('data', d => { body += d; if (body.length > 1000) req.destroy(); });
  req.on('end', () => {
    let m; try { m = JSON.parse(body); } catch { res.writeHead(400, H); return res.end('{}'); }
    const clean = v => String(v || '').replace(/[<>&"'`\\\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14);
    const name = clean(m.name) || 'لاعب', opp = clean(m.opp);
    const how = ['mate', 'time', 'resign', 'left'].includes(m.how) ? m.how : 'mate';
    if (typeof wBad === 'function' && (wBad(name) || wBad(opp))) { res.writeHead(400, H); return res.end('{}'); }
    cwins.unshift({ name, opp, how, t: now });
    cwins = cwins.slice(0, 100); cwDirty = true;
    res.writeHead(200, H); res.end(JSON.stringify(cwins.slice(0, 20)));
  });
}

// ===== جدار الرسائل: رسائل الزوّار إلى الإمارات (اسم + إمارة + منطقة + رسالة) =====
const WALL_FILE = path.join(process.env.DATA_DIR || __dirname, 'wall.json');
const WALL_KEY = process.env.WALL_KEY || '';            // مفتاح صفحة الإدارة (إن لم يوضع تُعطَّل الصفحة)
const WALL_MOD = process.env.WALL_MODERATE === '1';     // 1 = لا تظهر الرسالة إلا بعد موافقة المشرف
const EMS = ['ad', 'du', 'sh', 'aj', 'uq', 'rk', 'fu'];
let wall = { seq: 0, items: [] };
try { const w = JSON.parse(fs.readFileSync(WALL_FILE, 'utf8')); if (w && Array.isArray(w.items)) wall = w; } catch {}
let wallDirty = false;
setInterval(() => { if (!wallDirty) return; wallDirty = false; fs.writeFile(WALL_FILE, JSON.stringify(wall), () => {}); }, 5000);
const wNorm = s => String(s).normalize('NFKC').replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').toLowerCase();
const BAD_TOK = new Set(['كس', 'كسمك', 'كسختك', 'عرص', 'شرموط', 'شرموطه', 'منيوك', 'منيك', 'نيك', 'قحبه', 'خرا', 'طيز', 'سكس', 'لواط', 'fuck', 'fucking', 'shit', 'bitch', 'dick', 'pussy', 'porn', 'nude', 'asshole', 'cunt', 'whore', 'sex']);
const BAD_SUB = ['كس امك', 'ابن الكلب', 'ابن الزنا', 'ولد الزنا', 'ابن القحبه', 'يلعن', 'fuck'];
function wBad(text) {
  const n = wNorm(text);
  if (/https?:|www\.|\.com|\.net|\.ae\b|@|t\.me|wa\.me|\.org/.test(n)) return 'link';
  if ((n.replace(/[^0-9٠-٩]/g, '')).length >= 7) return 'digits';
  if (BAD_SUB.some(w => n.includes(w))) return 'bad';
  if (n.split(/[^a-zء-ي0-9]+/).some(t => BAD_TOK.has(t))) return 'bad';
  return '';
}
const wClean = (s, n) => String(s || '').replace(/[<>&"'`\\\u0000-\u001f]/g, '').replace(/\s+/g, ' ').trim().slice(0, n);
const wallHits = new Map();
const wHash = ip => require('crypto').createHash('sha1').update('wall' + ip).digest('hex').slice(0, 12);
function wallApi(req, res, u) {
  const H = { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'Access-Control-Allow-Origin': '*' };
  const url = new URL(req.url, 'http://x'), q = url.searchParams;
  const ip = String(req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  const ok = (o, c) => { res.writeHead(c || 200, H); res.end(JSON.stringify(o)); };
  const readBody = cb => { let b = ''; req.on('data', d => { b += d; if (b.length > 4000) req.destroy(); }); req.on('end', () => { let m; try { m = JSON.parse(b); } catch { return ok({ error: 'bad' }, 400); } cb(m || {}); }); };
  const pub = m => ({ id: m.id, name: m.name, em: m.em, area: m.area, msg: m.msg, t: m.t });
  const isPub = m => m.show && m.ok;
  if (u === '/api/wall/admin') {
    if (!WALL_KEY) return ok({ error: 'disabled' }, 403);
    if (req.method === 'GET') {
      if (q.get('key') !== WALL_KEY) return ok({ error: 'key' }, 403);
      return ok({ mod: WALL_MOD, items: wall.items.slice(-300).reverse().map(m => ({ id: m.id, t: m.t, name: m.name, em: m.em, area: m.area, msg: m.msg, show: m.show, ok: m.ok, del: !!m.del })) });
    }
    if (req.method === 'POST') return readBody(m => {
      if (m.key !== WALL_KEY) return ok({ error: 'key' }, 403);
      const i = wall.items.findIndex(x => x.id === m.id); if (i < 0) return ok({ error: 'nf' }, 404);
      if (m.action === 'hide') wall.items[i].show = false;
      else if (m.action === 'show') wall.items[i].show = true;
      else if (m.action === 'approve') { wall.items[i].ok = true; wall.items[i].show = true; }
      else if (m.action === 'del') { wall.items[i].show = false; wall.items[i].del = true; wall.items[i].msg = ''; wall.items[i].name = ''; }
      wallDirty = true; ok({ ok: true });
    });
    return ok({}, 405);
  }
  if (req.method === 'GET') {
    const after = Math.max(0, parseInt(q.get('after')) || 0), lim = Math.min(300, Math.max(1, parseInt(q.get('limit')) || 300));
    const vis = wall.items.filter(isPub), items = vis.filter(m => m.id > after).slice(-lim).map(pub);
    const hidden = wall.items.filter(m => !isPub(m)).slice(-300).map(m => m.id);
    return ok({ items, total: vis.length, hidden });
  }
  if (req.method !== 'POST') return ok({}, 405);
  const now = Date.now(), h = (wallHits.get(ip) || []).filter(t => now - t < 600000);
  if (h.length >= 3) return ok({ error: 'rate' }, 429);
  readBody(m => {
    if (m.hp) return ok({ ok: true });                                   // فخ للروبوتات
    const name = wClean(m.name, 24) || 'زائر', area = wClean(m.area, 28), msg = wClean(m.msg, 140);
    if (!EMS.includes(m.em)) return ok({ error: 'em' }, 400);
    if (msg.length < 3) return ok({ error: 'short' }, 400);
    if (wBad(msg) || wBad(name) || wBad(area)) return ok({ error: 'bad' }, 422);
    if (wall.items.some(x => x.ip === wHash(ip) && x.msg === msg && now - x.t < 600000)) return ok({ error: 'dup' }, 409);
    h.push(now); wallHits.set(ip, h);
    const it = { id: ++wall.seq, t: now, name, em: m.em, area, msg, show: true, ok: !WALL_MOD, ip: wHash(ip) };
    wall.items.push(it); if (wall.items.length > 3000) wall.items = wall.items.slice(-3000);
    wallDirty = true; ok({ ok: true, id: it.id, pending: WALL_MOD });
  });
}

const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/api/wall' || u === '/api/wall/admin') return wallApi(req, res, u);
  const PRETTY = { '/wall': '/wall.html', '/share': '/message.html', '/wall-admin': '/wall-admin.html' };
  if (u === '/api/scores') return scApi(req, res, u);
  if (u === '/api/chess-wins') return cwApi(req, res);
  if (u === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const file = path.join(PUB, path.normalize(u === '/' ? '/index.html' : (PRETTY[u] || u)));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    const ct = TYPES[path.extname(file)] || 'application/octet-stream';
    const rg = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
    if (rg && (rg[1] || rg[2])) {                       // دعم Range للصوت (سفاري والجوال)
      let a = rg[1] ? +rg[1] : Math.max(0, data.length - +rg[2]), b = rg[1] && rg[2] ? Math.min(+rg[2], data.length - 1) : data.length - 1;
      if (a > b || a >= data.length) { res.writeHead(416, { 'Content-Range': 'bytes */' + data.length }); return res.end(); }
      res.writeHead(206, { 'Content-Type': ct, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes', 'Content-Range': 'bytes ' + a + '-' + b + '/' + data.length, 'Content-Length': b - a + 1 });
      return res.end(data.subarray(a, b + 1));
    }
    res.writeHead(200, { 'Content-Type': ct, 'Cache-Control': 'no-cache', 'Accept-Ranges': 'bytes' });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
const rooms = new Map(); // اسم الغرفة -> مجموعة الاتصالات
const MAX_PER_ROOM = 60, MAX_ROOMS = 2000;
const rid = () => Math.random().toString(36).slice(2, 10);

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  let room = null, peer = null, tokens = 100, last = Date.now();

  ws.on('message', (buf) => {
    // حدّ للمعدّل: حوالي 80 رسالة بالثانية لكل اتصال
    const now = Date.now();
    tokens = Math.min(120, tokens + (now - last) / 1000 * 80); last = now;
    if (tokens < 1) return; tokens--;

    let m; try { m = JSON.parse(buf.toString()); } catch { return; }
    if (!m || typeof m !== 'object') return;
    if (typeof m.t === 'string' && m.t.startsWith('pg_')) return PG.handle(ws, m);

    if (m.t === 'join' && !room) {
      const name = String(m.room || '').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 16);
      if (!name) return;
      let set = rooms.get(name);
      if (!set) {
        if (rooms.size >= MAX_ROOMS) return ws.close();
        set = new Set(); rooms.set(name, set);
      }
      if (set.size >= MAX_PER_ROOM) return ws.close();
      room = name; peer = rid(); set.add(ws);
      ws.send(JSON.stringify({ t: 'joined', peer }));
    } else if (m.t === 'emit' && room) {
      const topic = String(m.topic || '');
      if (!/^[a-z][a-z0-9_.-]{0,47}$/.test(topic)) return;
      const out = JSON.stringify({ t: 'msg', topic, data: m.data, peer });
      const set = rooms.get(room);
      if (set) for (const c of set) if (c.readyState === 1) c.send(out);
    }
  });

  ws.on('close', () => {
    PG.onClose(ws);
    if (!room) return;
    const set = rooms.get(room);
    if (set) { set.delete(ws); if (!set.size) rooms.delete(room); }
  });
  ws.on('error', () => {});
});

// فحص الاتصالات الميتة كل 30 ثانية
setInterval(() => {
  wss.clients.forEach((w) => {
    if (!w.isAlive) return w.terminate();
    w.isAlive = false; try { w.ping(); } catch {}
  });
}, 30000);

server.listen(PORT, () => console.log('Camel Race on port ' + PORT));
