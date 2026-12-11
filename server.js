// خادم سباق الجِمال: يقدّم اللعبة ويمرّر رسائل الغرف بين اللاعبين عبر WebSocket
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const PORT = process.env.PORT || 3000;
const PUB = path.join(__dirname, 'public');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/json'
};

const server = http.createServer((req, res) => {
  const u = decodeURIComponent((req.url || '/').split('?')[0]);
  if (u === '/healthz') { res.writeHead(200); return res.end('ok'); }
  const file = path.join(PUB, path.normalize(u === '/' ? '/index.html' : u));
  if (!file.startsWith(PUB)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('not found'); }
    res.writeHead(200, {
      'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
});

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 8192 });
const rooms = new Map(); // اسم الغرفة -> مجموعة الاتصالات
const MAX_PER_ROOM = 12, MAX_ROOMS = 2000;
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
