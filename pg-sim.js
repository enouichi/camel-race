// محاكاة «جزيرة البطاريق»: وحدات بالمتر، تُستخدم في الخادم والعميل والكمبيوتر بنفس القواعد
'use strict';
const LAYOUT = require('./pg-layout.json');
const KEYS = ['01-Shelter', '02-BlueEye', '03-Rift'];
const C = {
  DT: 1 / 30, R: 0.35, SPEED: 3.4, BALL_V: 11, BALL_RANGE: 9, BALL_R: 0.14, CD: 0.8, PUSH: 1.7, PUSH_T: 0.3,
  DASH_D: 2.5, DASH_T: 0.48, DASH_COST: 40, EN_MAX: 100, EN_REGEN: 12, HEARTS: 3, MATCH_T: 90,
  RESPAWN: 1.5, PROT: 2, WINDUP: 0.15, PICK_R: 0.6, PICK_RESPAWN: 3, PICK_WARN: 0.9, MAXPICK: 2,
  GOLD_T: 8, KRILL_T: 4, SHIELD_T: 8, TILT_V: 2.4, WAVE_STEP: 5
};
const ARENAS = KEYS.map((k, i) => {
  const L = LAYOUT[k];
  return {
    id: i, key: k, B: L.boundaryXZ, H: L.holeXZ, spawn: L.spawnXZ, pick: L.pickupXZ,
    cover: L.cover.map(c => ({ ...c, cs: Math.cos(c.yaw), sn: Math.sin(c.yaw) })), center: i === 2
  };
});
function inPoly(P, x, z) {
  let c = false;
  for (let i = 0, j = P.length - 1; i < P.length; j = i++) {
    const a = P[i], b = P[j];
    if ((a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0]) c = !c;
  }
  return c;
}
const onLand = (A, x, z) => inPoly(A.B, x, z) && !(A.H.length && inPoly(A.H, x, z));
// تحويل نقطة إلى إطار الساتر (دوران عكسي حول Y)
function toCover(c, x, z) {
  const dx = x - c.x, dz = z - c.z;
  // دوران Y بزاوية yaw: x' = x cos + z sin, z' = -x sin + z cos ؛ العكسي:
  return [dx * c.cs - dz * c.sn, dx * c.sn + dz * c.cs];
}
function fromCoverDir(c, lx, lz) { return [lx * c.cs + lz * c.sn, -lx * c.sn + lz * c.cs]; }
// دفع نقطة خارج بيضاوي موسّع بنصف قطر r
function pushOut(A, x, z, r) {
  for (const c of A.cover) {
    const [lx, lz] = toCover(c, x, z);
    const ax = c.radiusX + r, az = c.radiusZ + r;
    const q = (lx / ax) ** 2 + (lz / az) ** 2;
    if (q < 1) {
      let nx = lx / (ax * ax), nz = lz / (az * az);
      let nl = Math.hypot(nx, nz);
      if (nl < 1e-9) { nx = 1; nz = 0; nl = 1; }
      nx /= nl; nz /= nl;
      // نقطة على الحافة على امتداد الاتجاه من المركز
      const k = 1 / Math.sqrt(q || 1e-9);
      let ex = lx * k, ez = lz * k;
      if (q < 1e-6) { ex = nx * ax; ez = nz * az; }
      const [wx, wz] = fromCoverDir(c, ex, ez);
      x = c.x + wx; z = c.z + wz;
    }
  }
  return [x, z];
}
function hitCover(A, x, z, r) {
  for (const c of A.cover) {
    const [lx, lz] = toCover(c, x, z);
    if ((lx / (c.radiusX + r)) ** 2 + (lz / (c.radiusZ + r)) ** 2 < 1) return c;
  }
  return null;
}
// هل يقطع القطعة (a→b) أي ساتر؟ يعيد أصغر t في [0,1] أو -1
function segCover(A, ax, az, bx, bz, r) {
  let best = -1;
  for (const c of A.cover) {
    const [x0, z0] = toCover(c, ax, az), [x1, z1] = toCover(c, bx, bz);
    const rx = c.radiusX + r, rz = c.radiusZ + r;
    const px = x0 / rx, pz = z0 / rz, dx = x1 / rx - px, dz = z1 / rz - pz;
    const a = dx * dx + dz * dz, b = 2 * (px * dx + pz * dz), cc = px * px + pz * pz - 1;
    if (cc < 0) return 0;
    if (a < 1e-12) continue;
    const disc = b * b - 4 * a * cc;
    if (disc < 0) continue;
    const t = (-b - Math.sqrt(disc)) / (2 * a);
    if (t >= 0 && t <= 1 && (best < 0 || t < best)) best = t;
  }
  return best;
}
const los = (A, a, b) => segCover(A, a.x, a.z, b.x, b.z, 0) < 0;
// أقرب مسافة إلى الحافة/الفتحة في اتجاه
function edgeDist(A, x, z, dx, dz, max) {
  for (let d = 0.2; d <= max; d += 0.2) if (!onLand(A, x + dx * d, z + dz * d)) return d;
  return max;
}
function newPlayer(A, idx) {
  const s = A.spawn[idx];
  return {
    x: s[0], z: s[1], vx: 0, vz: 0, fx: idx ? -1 : 1, fz: 0, hearts: C.HEARTS, en: C.EN_MAX, cd: 0,
    dashT: 0, dx: 0, dz: 0, dashHit: false, pushX: 0, pushZ: 0, pushT: 0, falling: false, fallT: 0, resp: 0, prot: 0,
    gold: 0, krill: 0, shield: 0, windup: 0, wdx: 0, wdz: 0, wboost: false, fell: false, down: false
  };
}
// حركة لاعب واحد (لا تعتمد إلا على حالته والساحة) — تُستخدم أيضاً للتنبؤ في العميل
function stepPlayer(p, inp, dt, A, wave, ev, who, tilt) {
  p.fell = false;
  if (p.down) return;
  if (p.resp > 0) {
    p.resp -= dt;
    if (p.resp <= 0) { p.resp = 0; p.respawnNow = true; }
    return;
  }
  if (p.falling) {
    p.fallT += dt; p.x += p.vx * dt * 0.3; p.z += p.vz * dt * 0.3; p.vx *= 0.9; p.vz *= 0.9;
    return;
  }
  if (p.cd > 0) p.cd -= dt;
  if (p.prot > 0) p.prot -= dt;
  if (p.gold > 0) p.gold -= dt;
  if (p.krill > 0) p.krill -= dt;
  if (p.shield > 0) p.shield -= dt;
  p.en = Math.min(C.EN_MAX, p.en + C.EN_REGEN * dt);
  let mx = inp.mx || 0, mz = inp.mz || 0;
  const ml = Math.hypot(mx, mz);
  if (ml > 1) { mx /= ml; mz /= ml; }
  if (inp.dash && p.dashT <= 0 && p.en >= C.DASH_COST && p.windup <= 0) {
    let dx = ml > 0.2 ? mx / Math.min(1, ml) : p.fx, dz = ml > 0.2 ? mz / Math.min(1, ml) : p.fz;
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    p.dashT = C.DASH_T; p.dx = dx; p.dz = dz; p.en -= C.DASH_COST; p.dashHit = false; p.fx = dx; p.fz = dz; p.prot = 0;
    ev && ev.push({ t: 'dash', p: who });
  }
  if (inp.th && p.cd <= 0 && p.windup <= 0 && p.dashT <= 0) {
    let tx = inp.th[0], tz = inp.th[1], tl = Math.hypot(tx, tz);
    if (tl < 0.01) { tx = p.fx; tz = p.fz; tl = 1; }
    p.wdx = tx / tl; p.wdz = tz / tl; p.windup = C.WINDUP; p.cd = C.CD; p.fx = p.wdx; p.fz = p.wdz; p.prot = 0;
    p.wboost = p.gold > 0; if (p.wboost) p.gold = 0;
    ev && ev.push({ t: 'throw', p: who });
  }
  if (p.windup > 0) { p.windup -= dt; if (p.windup <= 0) { p.windup = 0; p.spawnBall = true; } }
  let vx, vz;
  if (p.dashT > 0) {
    const sp = C.DASH_D / C.DASH_T;
    vx = p.dx * sp; vz = p.dz * sp; p.dashT -= dt;
    p.vx = vx; p.vz = vz;
  } else {
    const sp = C.SPEED * (p.krill > 0 ? 1.2 : 1) * (p.windup > 0 ? 0.6 : 1);
    const fast = A.center && Math.abs(p.x) < 2.6; // وسط المضيق أسرع انزلاقاً
    const k = Math.min(1, dt * (fast ? 3.2 : 11));
    p.vx += (mx * sp - p.vx) * k; p.vz += (mz * sp - p.vz) * k;
    vx = p.vx; vz = p.vz;
    if (ml > 0.15 && p.windup <= 0) { const l = Math.hypot(mx, mz); const t = Math.min(1, dt * 14); p.fx += (mx / l - p.fx) * t; p.fz += (mz / l - p.fz) * t; const n = Math.hypot(p.fx, p.fz) || 1; p.fx /= n; p.fz /= n; }
  }
  // دفعة الإصابة تُضاف خطوة بخطوة
  let px = 0, pz = 0;
  if (p.pushT > 0) {
    const f = Math.min(dt, p.pushT) / C.PUSH_T;
    px = p.pushX * f; pz = p.pushZ * f; p.pushT -= dt;
    if (p.pushT <= 0) { p.pushX = p.pushZ = 0; p.pushT = 0; }
    else { p.pushX *= (1 - f); p.pushZ *= (1 - f); }
  }
  const mvx = vx * dt + px + (tilt || 0) * dt, mvz = vz * dt + pz;
  const n = Math.max(1, Math.ceil(Math.hypot(mvx, mvz) / 0.08));
  for (let i = 0; i < n; i++) {
    let nx = p.x + mvx / n, nz = p.z + mvz / n;
    [nx, nz] = pushOut(A, nx, nz, C.R);
    p.x = nx; p.z = nz;
  }
  if (!onLand(A, p.x, p.z)) { p.falling = true; p.fallT = 0; p.fell = true; p.dashT = 0; p.windup = 0; p.pushT = 0; }
}
function newGame(arenaId, swap, startCountdown) {
  const A = ARENAS[arenaId];
  const g = {
    A, swap: swap | 0, time: C.MATCH_T, wave: false, waveT: 0, over: false, winner: -1, reason: '', cnt: startCountdown ? 3 : 0,
    players: [newPlayer(A, swap ? 1 : 0), newPlayer(A, swap ? 0 : 1)], balls: [], picks: [], ev: [], tick: 0, tl: { ph: 0, t: 22 + Math.random() * 3, dir: 0, cur: 0 }, rnd: (Math.random() * 1e9) | 0
  };
  for (let i = 0; i < C.MAXPICK; i++) g.picks.push({ type: -1, x: 0, z: 0, st: 'wait', t: 2 + i * 2 });
  return g;
}
function rand(g) { g.rnd = (g.rnd * 1664525 + 1013904223) >>> 0; return g.rnd / 4294967296; }
function farthestSpawn(g, i) {
  const o = g.players[1 - i], S = g.A.spawn;
  let b = 0, bd = -1;
  S.forEach((s, k) => { const d = Math.hypot(s[0] - o.x, s[1] - o.z); if (d > bd) { bd = d; b = k; } });
  return S[b];
}
function pushPlayer(g, t, dx, dz, mult, src) {
  const p = g.players[t];
  const dist = C.PUSH * mult * (g.wave ? 1 + Math.min(1, 0.1 * Math.floor(g.waveT / C.WAVE_STEP)) : 1);
  p.pushX += dx * dist; p.pushZ += dz * dist; p.pushT = C.PUSH_T; p.dashT = 0;
  g.ev.push({ t: 'hit', p: t, by: src });
}
function spawnPick(g, s) {
  const A = g.A;
  const used = g.picks.filter(q => q !== s && q.st !== 'wait').map(q => q.i);
  const cand = [];
  A.pick.forEach((q, i) => {
    if (used.includes(i) || i === s.i) return;
    let ok = true;
    for (const p of g.players) if (Math.hypot(p.x - q[0], p.z - q[1]) < 2.2 && !p.down) ok = false;
    if (ok) cand.push(i);
  });
  if (!cand.length) { s.t = 1; return; }
  const i = cand[(rand(g) * cand.length) | 0];
  s.i = i; s.x = A.pick[i][0]; s.z = A.pick[i][1]; s.type = (rand(g) * 4) | 0; s.st = 'warn'; s.t = C.PICK_WARN;
  g.ev.push({ t: 'warn', x: s.x, z: s.z });
}
function resetWave(g) {
  g.players.forEach((p, i) => {
    const s = g.A.spawn[g.swap ? 1 - i : i];
    Object.assign(p, newPlayer(g.A, g.swap ? 1 - i : i)); p.hearts = 1; p.prot = 1;
  });
  g.balls.length = 0; g.waveT = 0;
}
// خطوة واحدة (٣٠ هرتز). inputs: [in0,in1]
function step(g, inputs) {
  const dt = C.DT; g.ev = []; g.tick++;
  if (g.over) return;
  if (g.cnt > 0) { g.cnt -= dt; if (g.cnt > 0) return; g.cnt = 0; g.ev.push({ t: 'go' }); }
  const A = g.A, P = g.players;
  if (!g.wave) {
    g.time -= dt;
  } else g.waveT += dt;
  // ميلان الجزيرة: انجراف نحو الجهة المنخفضة
  { const T = g.tl; T.t -= dt;
    if (T.ph === 0 && T.t <= 0) { T.ph = 1; T.dir = rand(g) < 0.5 ? -1 : 1; T.t = 2; g.ev.push({ t: 'tilt', d: T.dir }); }
    else if (T.ph === 1 && T.t <= 0) { T.ph = 2; T.t = 6; }
    else if (T.ph === 2 && T.t <= 0) { T.ph = 3; }
    if (T.ph === 2) T.cur += Math.sign(T.dir * C.TILT_V - T.cur) * Math.min(Math.abs(T.dir * C.TILT_V - T.cur), C.TILT_V / 0.8 * dt);
    if (T.ph === 3) { const k = C.TILT_V / 0.8 * dt; if (Math.abs(T.cur) <= k) { T.cur = 0; T.ph = 0; T.t = 20 + rand(g) * 4; T.dir = 0; } else T.cur -= Math.sign(T.cur) * k; }
  }
  // حركة اللاعبين
  for (let i = 0; i < 2; i++) {
    const p = P[i], inp = inputs[i] || {};
    p.spawnBall = false; p.respawnNow = false;
    stepPlayer(p, inp, dt, A, g.wave, g.ev, i, g.tl.cur);
    if (p.respawnNow) {
      const s = farthestSpawn(g, i);
      const h = p.hearts;
      Object.assign(p, newPlayer(A, 0)); p.x = s[0]; p.z = s[1]; p.hearts = h; p.prot = C.PROT;
      const o = P[1 - i]; const l = Math.hypot(o.x - p.x, o.z - p.z) || 1; p.fx = (o.x - p.x) / l; p.fz = (o.z - p.z) / l;
      g.ev.push({ t: 'respawn', p: i, x: p.x, z: p.z });
    }
    if (p.spawnBall) {
      const rx = -p.wdz, rz = p.wdx; // يمين اللاعب
      g.balls.push({ x: p.x + p.wdx * 0.3 + rx * 0.2, z: p.z + p.wdz * 0.3 + rz * 0.2, dx: p.wdx, dz: p.wdz, d: 0, o: i, b: p.wboost ? 1.5 : 1, id: (g.tick << 2) | i });
    }
    if (p.fell) {
      p.hearts--; g.ev.push({ t: 'fall', p: i, x: p.x, z: p.z });
    }
    if (p.falling && p.fallT > 0.5 && p.resp <= 0 && !p.down) {
      if (p.hearts > 0) p.resp = C.RESPAWN - 0.5; else p.down = true;
    }
  }
  // اصطدام الانزلاق
  for (let i = 0; i < 2; i++) {
    const p = P[i], o = P[1 - i];
    if (p.dashT > 0 && !p.dashHit && !o.falling && !o.down && o.resp <= 0 && Math.hypot(o.x - p.x, o.z - p.z) < C.R * 2.3) {
      p.dashHit = true;
      if (o.prot > 0) { /* حماية */ }
      else if (o.shield > 0) { g.ev.push({ t: 'block', p: 1 - i }); }
      else pushPlayer(g, 1 - i, p.dx, p.dz, 1, i);
    }
  }
  // فصل اللاعبين عن التداخل
  {
    const a = P[0], b = P[1];
    if (!a.falling && !b.falling && a.resp <= 0 && b.resp <= 0 && !a.down && !b.down) {
      const dx = b.x - a.x, dz = b.z - a.z, d = Math.hypot(dx, dz);
      if (d < C.R * 2 && d > 1e-6) {
        const k = (C.R * 2 - d) / 2, nx = dx / d, nz = dz / d;
        [a.x, a.z] = pushOut(A, a.x - nx * k, a.z - nz * k, C.R); [b.x, b.z] = pushOut(A, b.x + nx * k, b.z + nz * k, C.R);
      }
    }
  }
  // الكرات
  for (let k = g.balls.length - 1; k >= 0; k--) {
    const b = g.balls[k];
    const step = C.BALL_V * dt;
    const n = Math.ceil(step / 0.12);
    let dead = false;
    for (let s = 0; s < n && !dead; s++) {
      const sx = b.x, sz = b.z;
      b.x += b.dx * step / n; b.z += b.dz * step / n; b.d += step / n;
      if (hitCover(A, b.x, b.z, C.BALL_R)) { dead = true; g.ev.push({ t: 'splat', x: b.x, z: b.z }); break; }
      const t = 1 - b.o, q = P[t];
      if (!q.falling && !q.down && q.resp <= 0 && Math.hypot(q.x - b.x, q.z - b.z) < C.R + C.BALL_R) {
        dead = true;
        if (q.prot > 0) { g.ev.push({ t: 'splat', x: b.x, z: b.z }); }
        else if (q.shield > 0) { g.ev.push({ t: 'block', p: t, x: b.x, z: b.z }); }
        else pushPlayer(g, t, b.dx, b.dz, b.b, b.o);
      }
    }
    if (!dead && b.d >= C.BALL_RANGE) { dead = true; g.ev.push({ t: 'splat', x: b.x, z: b.z }); }
    if (dead) g.balls.splice(k, 1);
  }
  // المكافآت
  if (!g.wave) {
    for (const s of g.picks) {
      if (s.st === 'wait') { s.t -= dt; if (s.t <= 0) spawnPick(g, s); }
      else if (s.st === 'warn') { s.t -= dt; if (s.t <= 0) s.st = 'on'; }
      else if (s.st === 'on') {
        for (let i = 0; i < 2; i++) {
          const p = P[i];
          if (p.falling || p.down || p.resp > 0) continue;
          if (Math.hypot(p.x - s.x, p.z - s.z) < C.PICK_R) {
            if (s.type === 0) p.gold = C.GOLD_T; else if (s.type === 1) p.en = Math.min(C.EN_MAX, p.en + 30);
            else if (s.type === 2) p.krill = C.KRILL_T; else p.shield = C.SHIELD_T;
            g.ev.push({ t: 'pick', p: i, type: s.type, x: s.x, z: s.z });
            s.st = 'wait'; s.t = C.PICK_RESPAWN; break;
          }
        }
      }
    }
  } else g.picks.forEach(s => { s.st = 'wait'; s.t = 99; });
  // النتيجة
  const h0 = P[0].hearts, h1 = P[1].hearts;
  const gone0 = P[0].down, gone1 = P[1].down;
  const fell0 = P[0].falling && P[0].fallT < 0.04 && P[0].fell, fell1 = P[1].falling && P[1].fell;
  if (g.wave) {
    if (P[0].fell && P[1].fell) { g.ev.push({ t: 'redo' }); resetWave(g); g.cnt = 1.2; return; }
    if (P[0].fell) return finish(g, 1, 'wave');
    if (P[1].fell) return finish(g, 0, 'wave');
  } else {
    if (gone0 || gone1 || h0 <= 0 || h1 <= 0) {
      if (h0 <= 0 && h1 <= 0) { startWave(g); return; }
      return finish(g, h0 <= 0 ? 1 : 0, 'hearts');
    }
    if (g.time <= 0) {
      if (h0 === h1) startWave(g); else finish(g, h0 > h1 ? 0 : 1, 'time');
    }
  }
}
function startWave(g) { g.wave = true; resetWave(g); g.cnt = 1.5; g.ev.push({ t: 'wave' }); }
function finish(g, w, reason) { g.over = true; g.winner = w; g.reason = reason; g.ev.push({ t: 'over', w, reason }); }
const r2 = v => Math.round(v * 100) / 100;
const r3 = v => Math.round(v * 1000) / 1000;
function pub(p) { return { x: r3(p.x), z: r3(p.z), fx: r2(p.fx), fz: r2(p.fz), h: p.hearts, fl: p.falling ? 1 : 0, rs: p.resp > 0 ? 1 : 0, dn: p.down ? 1 : 0, pr: p.prot > 0 ? 1 : 0, ds: p.dashT > 0 ? 1 : 0, wu: p.windup > 0 ? 1 : 0, sh: p.shield > 0 ? 1 : 0 }; }
function priv(p) {
  return Object.assign(pub(p), { vx: r3(p.vx), vz: r3(p.vz), en: r2(p.en), cd: r2(p.cd), dT: r3(p.dashT), dx: r2(p.dx), dz: r2(p.dz), pX: r3(p.pushX), pZ: r3(p.pushZ), pT: r3(p.pushT), fT: r2(p.fallT), rsT: r2(p.resp), prT: r2(p.prot), gd: r2(p.gold), kr: r2(p.krill), shT: r2(p.shield), wuT: r3(p.windup), wdx: r2(p.wdx), wdz: r2(p.wdz) });
}
// صورة مخصّصة للاعب idx (لا تكشف الخصم المختبئ)
function snapshot(g, idx, ack) {
  const me = g.players[idx], op = g.players[1 - idx];
  const vis = true; // الخصم ظاهر دائماً
  const o = pub(op);
  if (!vis) { o.x = o.z = null; }
  const evs = g.ev.map(e => {
    if (!vis && e.p === 1 - idx && (e.t === 'throw' || e.t === 'dash' || e.t === 'respawn')) return { t: e.t, p: e.p };
    return e;
  });
  return {
    k: g.tick, mi: idx, ack: ack | 0, tm: r2(Math.max(0, g.time)), wv: g.wave ? 1 : 0, tl: r2(g.tl.cur), tw: g.tl.ph === 1 ? g.tl.dir : 0, wT: r2(g.waveT), cn: r2(g.cnt),
    me: priv(me), op: o, vis: vis ? 1 : 0, opHide: vis ? 0 : 1,
    bl: g.balls.map(b => [r2(b.x), r2(b.z), b.o, r2(b.dx), r2(b.dz), b.id]),
    pk: g.picks.filter(s => s.st !== 'wait').map(s => [s.type, r2(s.x), r2(s.z), s.st === 'warn' ? 0 : 1]),
    ev: evs, ov: g.over ? 1 : 0, w: g.winner, rs: g.reason, en2: r2(op.en)
  };
}
// تحميل حالة اللاعب الخاصة من الصورة (للتنبؤ)
function loadPriv(p, s) {
  p.x = s.x; p.z = s.z; p.fx = s.fx; p.fz = s.fz; p.hearts = s.h; p.falling = !!s.fl; p.resp = s.rsT; p.down = !!s.dn;
  p.vx = s.vx; p.vz = s.vz; p.en = s.en; p.cd = s.cd; p.dashT = s.dT; p.dx = s.dx; p.dz = s.dz; p.pushX = s.pX; p.pushZ = s.pZ; p.pushT = s.pT;
  p.fallT = s.fT; p.prot = s.prT; p.gold = s.gd; p.krill = s.kr; p.shield = s.shT; p.windup = s.wuT; p.wdx = s.wdx; p.wdz = s.wdz;
}
module.exports = { C, ARENAS, KEYS, onLand, inPoly, pushOut, hitCover, segCover, los, edgeDist, newGame, step, snapshot, stepPlayer, loadPriv, newPlayer };
