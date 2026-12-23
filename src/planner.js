// Planner v2: search over space AND time. Works backwards from ~1.2 s ahead, so every cell knows its cheapest way out.
const CS = 10, GW = 66, GH = 54, NC = GW * GH, SL = 4, SDT = SL * DT, NF = 12, NT = (globalThis.KX && KX.nt) || 30, tOf = (k) => k <= NF ? k * SDT : (NF + (k - NF) * 2) * SDT;
const K = Object.assign({ hard: 5000, soft: 16, softW: 0.9, zone: 0.10, bossR: 60, bossW: 0.2, wall: 60, wallW: 0.08, vmax: 1500, risk: 60, lm: 1, orb: 0, orbR: 190 }, globalThis.KX || {});
const cost = Array.from({ length: NT + 1 }, () => new Float32Array(NC)), V = new Float32Array(NC), T1 = new Float32Array(NC), T2 = new Float32Array(NC);
const PW = GW + 2, PH = GH + 2, P1 = new Float32Array(PW * PH).fill(1e9), P2 = new Float32Array(PW * PH).fill(1e9);
function minBox(a, b) { // 3x3 minimum, two passes over a padded grid
  for (let y = 0; y < GH; y++) P1.set(a.subarray(y * GW, y * GW + GW), (y + 1) * PW + 1);
  for (let y = 1; y <= GH; y++) for (let i = y * PW + 1, e = i + GW, l = P1[i - 1], m = P1[i]; i < e; i++) { const r = P1[i + 1]; P2[i] = l < m ? (l < r ? l : r) : (m < r ? m : r); l = m; m = r; }
  for (let y = 0, o = 0; y < GH; y++) for (let i = (y + 1) * PW + 1, e = i + GW; i < e; i++, o++) { const l = P2[i - PW], m = P2[i], r = P2[i + PW]; b[o] = l < m ? (l < r ? l : r) : (m < r ? m : r); }
}
function minPlus(a, b) { for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) { const i = y * GW + x; let m = a[i];
  if (x > 0 && a[i - 1] < m) m = a[i - 1]; if (x < GW - 1 && a[i + 1] < m) m = a[i + 1]; if (y > 0 && a[i - GW] < m) m = a[i - GW]; if (y < GH - 1 && a[i + GW] < m) m = a[i + GW]; b[i] = m; } }
function threats(g, who) { // flying bullets + those the running attacks are about to fire: [x, y, vx, vy, r, from]
  const out = [], it = g.bullets.items, b = g.boss, mk = g.np > 1 && g.mark >= 0 ? g.mark : who, p = g.view >= 0 && mk !== who ? g.W[mk] : g.P[mk], TAU = Math.PI * 2, HZ = tOf(NT);
  for (let i = 0; i < g.bullets.n; i++) { const q = it[i]; out.push([q.x, q.y, q.vx, q.vy, q.r, 0]); }
  const add = (an, sp, r, ts) => { const c = Math.cos(an), s = Math.sin(an), d = b.r - 4; out.push([b.x + c * d - c * sp * ts, b.y + s * d - s * sp * ts, c * sp, s * sp, r, ts]); };
  for (const a of g.attacks) {
    if (a.done) continue;
    if (a.type === B.RING) for (let i = a.i, t = a.next - a.t; i < a.waves && t < HZ; i++, t += a.every) for (let j = 0; j < a.cnt; j++) add(a.off + (i % 2) * (Math.PI / a.cnt) + j * TAU / a.cnt, a.spd, 11, Math.max(0, t));
    else if (a.type === B.SPIRAL) for (let t = a.next - a.t; t < HZ && a.t + t < a.dur; t += a.every) for (let j = 0; j < a.arms; j++) add(a.ang + a.spin * Math.max(0, t) + j * TAU / a.arms, a.spd, 11, Math.max(0, t));
    else if (a.type === B.VOLLEY) { const an = Math.atan2(p.y - b.y, p.x - b.x), h = (a.fan - 1) / 2;
      for (let i = a.i; i < a.bursts; i++) { const t = a.lock + i * a.every - a.t; if (t < HZ) for (let j = 0; j < a.fan; j++) add(an + (j - h) * a.spread, a.spd, 9, Math.max(0, t)); } }
  }
  return out;
}
function laserGap(g, x, y, t) { // distance to the nearest beam that is (or will be) on at time t
  let m = 99; const b = g.boss, bx = x - b.x, by = y - b.y;
  for (const a of g.attacks) { if (a.type !== B.LASER || a.done) continue;
    const on = a.t + t - a.warn; if (on < -0.04 || a.t + t > a.warn + a.fire + 0.03) continue;
    const an = a.ang + a.w * (a.on ? t : Math.max(0, on));
    for (let j = 0; j < a.beams; j++) { const e = an + j * Math.PI * 2 / a.beams, c = Math.cos(e), s = Math.sin(e);
      if (bx * c + by * s > -8) m = Math.min(m, Math.abs(bx * s - by * c) - B.CONFIG.LASER_HALF - HR); } }
  return m;
}
const pen = (m) => m < -4 ? K.hard : m < 2.5 ? K.risk * (2.5 - m) / 6.5 + 160 * SDT * K.softW : m < K.soft ? (K.soft - m) * (K.soft - m) * K.softW * SDT : 0;
function zoneAt(g, t) { const Z = g.zone; if (Z.ph === 2) return [Z.tx, Z.ty]; if (Z.ph === 1 && Z.t < t + 0.1) return [Z.tx, Z.ty]; return [Z.x, Z.y]; }
function beam(C, b, e, LW, soft) { // walk the beam row by row instead of testing every cell
  const c = Math.cos(e), s = Math.sin(e), w = LW + (soft ? K.soft : -K.lm);
  for (let y = 0; y < GH; y++) { const by = y * CS + 5 - b.y; let x0 = 0, x1 = GW - 1;
    if (Math.abs(s) > 1e-3) { const m = by * c / s, h = w / Math.abs(s); x0 = Math.max(0, Math.ceil((b.x + m - h - 5) / CS)); x1 = Math.min(GW - 1, Math.floor((b.x + m + h - 5) / CS)); }
    else if (Math.abs(by) > w) continue;
    for (let x = x0; x <= x1; x++) { const bx = x * CS + 5 - b.x; if (bx * c + by * s < -8) continue;
      const m = Math.abs(bx * s - by * c) - LW, i = y * GW + x; if (m < -K.lm) C[i] += K.hard; else if (soft) C[i] += pen(Math.max(m, -3.9)); } }
}
function plan2(g, who = 0) {
  const p = g.P[who], b = g.boss, th = threats(g, who), laser = g.attacks.some((a) => a.type === B.LASER && !a.done), solid = g.phase !== B.OUTRO;
  const zr = g.zone.r - 14, zs = [];
  const zoneCost = (z) => { for (const e of zs) if (e[0] === z[0] && e[1] === z[1]) return e[2];
    const A = new Float32Array(NC); let i = 0;
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++, i++) {
      const px = x * CS + 5, py = y * CS + 5, dx = px - z[0], dy = py - z[1], ed = Math.sqrt(dx * dx + dy * dy);
      let c = (ed > zr ? (ed - zr) + 25 : 0) * K.zone * SDT * 10 + ed * 0.002;
      const w = Math.min(px, FW - px, py, FH - py); if (w < K.wall) c += (K.wall - w) * K.wallW;
      if (solid) { const bx = px - b.x, by = py - b.y, bd = Math.sqrt(bx * bx + by * by) - b.r; if (bd < HR + 7) c += K.hard; else if (bd < K.bossR) c += (K.bossR - bd) * K.bossW * SDT * 10; }
      if (laser && K.orb) { const bx = px - b.x, by = py - b.y, bd = Math.sqrt(bx * bx + by * by); if (bd > K.orbR) c += (bd - K.orbR) * K.orb * SDT * 10; }
      A[i] = c; }
    zs.push([z[0], z[1], A]); return A; };
  const LW = B.CONFIG.LASER_HALF + HR;
  for (let k = 1; k <= NT; k++) {
    const C = cost[k], t = tOf(k); C.set(zoneCost(zoneAt(g, t)));
    if (laser) for (const a of g.attacks) { if (a.type !== B.LASER || a.done) continue;
      const step = t - tOf(k - 1), subs = k > NF ? 4 : 2; // beams are drawn as a sweep, so there is never a gap to slip through
      for (let u = 0; u < subs; u++) { const tt = t - step * u / subs, on = a.t + tt - a.warn; if (on < -0.03 || a.t + tt > a.warn + a.fire + 0.02) continue;
        const an = a.ang + a.w * (a.on ? tt : Math.max(0, on));
        for (let j = 0; j < a.beams; j++) beam(C, b, an + j * Math.PI * 2 / a.beams, LW, u === 0); } }
    for (const q of th) { if (t < q[5]) continue;
      const x = q[0] + q[2] * t, y = q[1] + q[3] * t, R = q[4] + HR + K.soft; if (x < -R || y < -R || x > FW + R || y > FH + R) continue;
      const x0 = Math.max(0, Math.ceil((x - R - 5) / CS)), x1 = Math.min(GW - 1, Math.floor((x + R - 5) / CS)), y0 = Math.max(0, Math.ceil((y - R - 5) / CS)), y1 = Math.min(GH - 1, Math.floor((y + R - 5) / CS));
      for (let cy = y0; cy <= y1; cy++) for (let cx2 = x0; cx2 <= x1; cx2++) { const dx = cx2 * CS + 5 - x, dy = cy * CS + 5 - y, d2 = dx * dx + dy * dy; if (d2 < R * R) C[cy * GW + cx2] += pen(Math.sqrt(d2) - q[4] - HR); }
    }
  }
  V.set(cost[NT]);
  const cells = Math.max(1, Math.round(K.vmax * SDT / CS));
  for (let k = NT - 1; k >= 1; k--) { const C = cost[k], n = k > NF ? cells + 2 : cells; // spread step by step, never through solid cells
    for (let r = 0; r < n; r++) { if (r % 3 === 2) minPlus(V, T1); else minBox(V, T1); for (let i = 0; i < NC; i++) V[i] = C[i] >= K.hard ? K.hard * 4 : T1[i]; }
    for (let i = 0; i < NC; i++) V[i] += C[i]; }
  // first move: exact check of the path in the real (not gridded) world
  const near = th.filter((q) => { const dx = q[0] - p.x, dy = q[1] - p.y; return dx * dx + dy * dy < 14400; }), R = K.vmax * SDT;
  let bs = Infinity, best = [p.x, p.y];
  const at = (x, y) => { const ix = Math.max(0, Math.min(GW - 2, Math.floor((x - 5) / CS))), iy = Math.max(0, Math.min(GH - 2, Math.floor((y - 5) / CS))); let m = Infinity;
    for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) { const dx = (ix + i) * CS + 5 - x, dy = (iy + j) * CS + 5 - y; m = Math.min(m, V[(iy + j) * GW + ix + i] + 0.15 * Math.sqrt(dx * dx + dy * dy)); } return m; };
  const seg = (ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy; let u = l > 0 ? -(ax * dx + ay * dy) / l : 0; u = u < 0 ? 0 : u > 1 ? 1 : u; const x = ax + u * dx, y = ay + u * dy; return Math.sqrt(x * x + y * y); };
  for (let r = 0; r <= 8; r++) for (let d = 0; d < (r ? 24 : 1); d++) {
    const an = d * Math.PI / 12, x = Math.max(1, Math.min(FW - 1, p.x + Math.cos(an) * R * r / 8)), y = Math.max(1, Math.min(FH - 1, p.y + Math.sin(an) * R * r / 8));
    let c = at(x, y) + r * 0.02;
    const L = Math.sqrt((x - p.x) * (x - p.x) + (y - p.y) * (y - p.y)), per = K.vmax * DT; let ox = p.x, oy = p.y;
    for (let s = 1; s <= 9; s++) { const t = s * DT, f = L > 0 ? Math.min(1, s * per / L) : 1, ax = p.x + (x - p.x) * f, ay = p.y + (y - p.y) * f; let m = 99;
      for (const q of near) if (t >= q[5]) { const qx = q[0] + q[2] * t, qy = q[1] + q[3] * t; m = Math.min(m, seg(qx - q[2] * DT - ox, qy - q[3] * DT - oy, qx - ax, qy - ay) - q[4] - HR); }
      if (laser) m = Math.min(m, laserGap(g, ax, ay, t), laserGap(g, (ax + ox) / 2, (ay + oy) / 2, t));
      if (solid) m = Math.min(m, seg(ox - b.x, oy - b.y, ax - b.x, ay - b.y) - b.r - HR);
      if (m < 0.6) c += (s <= SL + 1 ? 2e5 : 3e3) * (10 - s); else if (m < 4) c += (4 - m) * 3;
      ox = ax; oy = ay; }
    if (c < bs) { bs = c; best = [x, y]; }
  }
  return best;
}
