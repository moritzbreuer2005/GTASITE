'use strict';
// Nur Darstellung. Jede Kugel, jeder Laser und jeder Punkt wird genau so gross gezeichnet, wie er trifft; Leuchten kommt aussen dazu.
const FONT = 'Bahnschrift, "DIN Alternate", "Segoe UI", system-ui, sans-serif';
const BOSS_COL = ['#a78bff', '#ff6b8b', '#4dd8ff', '#ffb347', '#7dff8a', '#ff7af0', '#7f9bff', '#f5e663'], TAU = Math.PI * 2;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
let SC = 1, bg = null, fxT = 0, shake = 0, hpShow = 1, hpBoss = 0, banner = 0; const sprites = new Map(), parts = [], rings = [], pops = [], trails = [[], []];
const rgba = (h, a) => 'rgba(' + parseInt(h.slice(1, 3), 16) + ',' + parseInt(h.slice(3, 5), 16) + ',' + parseInt(h.slice(5, 7), 16) + ',' + a + ')';
function fit() { const w = cv.getBoundingClientRect().width * (devicePixelRatio || 1), s = Math.max(1, Math.min(2, w / FW)), W = Math.round(FW * s); if (cv.width === W) return; cv.width = W; cv.height = Math.round(FH * s); SC = W / FW; sprites.clear(); bg = null; }
function canvas(w, h, f) { const c = document.createElement('canvas'); c.width = Math.ceil(w * SC); c.height = Math.ceil(h * SC); const x = c.getContext('2d'); x.scale(SC, SC); f(x); return c; }
function ball(x, y, r, col, glow) { // vorgezeichnet, damit auch 200 Kugeln fluessig bleiben
  if (!$('fx').checked) glow = 0; const key = r + col + glow, R = r + glow; let s = sprites.get(key);
  if (!s) { s = canvas(R * 2, R * 2, (c) => { if (glow) { const g = c.createRadialGradient(R, R, r * 0.7, R, R, R); g.addColorStop(0, rgba(col, 0.5)); g.addColorStop(1, rgba(col, 0)); c.fillStyle = g; c.fillRect(0, 0, R * 2, R * 2); }
    const g = c.createRadialGradient(R - r * 0.3, R - r * 0.35, r * 0.1, R, R, r); g.addColorStop(0, '#fff'); g.addColorStop(0.35, col); g.addColorStop(1, col); c.fillStyle = g; c.beginPath(); c.arc(R, R, r, 0, TAU); c.fill(); }); sprites.set(key, s); }
  cx.drawImage(s, x - R, y - R, R * 2, R * 2); }
const circ = (x, y, r, col, line, w) => { cx.beginPath(); cx.arc(x, y, r, 0, TAU); if (line) { cx.strokeStyle = col; cx.lineWidth = w || 2; cx.stroke(); } else { cx.fillStyle = col; cx.fill(); } };
function burst(x, y, n, col, sp) { if (!$('fx').checked) return; for (let i = 0; i < n && parts.length < 260; i++) { const a = Math.random() * TAU, v = sp * (0.25 + Math.random()); parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, t: 0, l: 0.35 + Math.random() * 0.6, c: Math.random() < 0.25 ? '#ffffff' : col, s: 1.5 + Math.random() * 3 }); } }
const ringFx = (x, y, r0, r1, l, c) => { if ($('fx').checked && rings.length < 24) rings.push({ x, y, r0, r1, l, c, t: 0 }); };
const Fx = {
  clear() { parts.length = rings.length = pops.length = 0; trails[0].length = trails[1].length = 0; shake = 0; hpBoss = 0; },
  perfect(e) { ringFx(e.x, e.y, 8, 34, 0.35, e.who === me ? '#ffffff' : '#33ddff'); if (e.who === me && $('fx').checked && pops.length < 6) pops.push({ x: e.x, y: e.y - 18, t: 0, l: 0.6, s: combo > 1 ? 'PERFECT x' + combo : 'PERFECT', c: '#ffffff', z: 12 + Math.min(6, combo) }); },
  crit: null, dmg(e) { const c = Fx.crit; Fx.crit = null; if (!$('fx').checked || pops.length > 10) return; const v = (100 * e.amt / G.boss.maxHp).toFixed(1).replace('.', ',') + ' %'; pops.push({ x: G.boss.x + (Math.random() - 0.5) * G.boss.r, y: G.boss.y - G.boss.r - 10, t: 0, l: 0.9, s: c ? 'CRIT x' + CRIT[c.tier] + '  \u2212' + v : '\u2212' + v, c: c ? ['#ffd23e', '#ffa63c', '#ff5b5b'][c.tier] : '#ffffff', z: c ? 16 + 3 * c.tier : 13 }); if (c) burst(G.boss.x, G.boss.y, 8 + 5 * c.tier, '#ffd23e', 190); },
  die(e) { burst(e.x, e.y, 34, e.who === me ? '#ff2e3e' : '#33ddff', 230); ringFx(e.x, e.y, 5, 70, 0.5, '#ff2e3e'); if (e.who === me) shake = 7; },
  respawn(e) { ringFx(e.x, e.y, 60, 8, 0.45, '#7dff4a'); },
  bossIn() { banner = 2; }, bossDown(e) { const c = BOSS_COL[G.boss.color % 8]; burst(e.x, e.y, 90, c, 330); ringFx(e.x, e.y, 20, 260, 0.8, c); ringFx(e.x, e.y, 10, 150, 0.55, '#ffffff'); shake = 11; },
  zoneAt(x, y, r) { ringFx(x, y, r * 0.5, r + 14, 0.4, '#33ff88'); },
};
function text(lines, dim) { // Titel, kurzer roter Strich, darunter die Zeilen
  cx.fillStyle = 'rgba(10,10,10,' + (dim ?? 0.74) + ')'; cx.fillRect(0, 0, FW, FH); cx.textAlign = 'center';
  lines.forEach((l, i) => { cx.fillStyle = i === 0 ? '#fff' : i === 1 ? '#a78bff' : '#9a9a9a'; cx.font = i ? '700 ' + (i === 1 ? 16 : 14) + 'px ' + FONT : '700 44px ' + FONT; cx.letterSpacing = i ? '1.5px' : '6px'; cx.fillText(i ? l : l.toUpperCase(), FW / 2, FH / 2 - 44 + (i ? 30 + i * 28 : 0), FW - 40); });
  cx.letterSpacing = '0px'; cx.fillStyle = '#ff2e3e'; cx.fillRect(FW / 2 - 17, FH / 2 - 22, 34, 2);
}
function label(s, y, size) { cx.fillStyle = '#fff'; cx.font = '700 ' + (size || 17) + 'px ' + FONT; cx.textAlign = 'center'; cx.fillText(s, FW / 2, y, FW - 30); }
function backdrop() { if (!bg) bg = canvas(FW, FH, (c) => { const g = c.createRadialGradient(FW / 2, FH / 2, 60, FW / 2, FH / 2, 430); g.addColorStop(0, '#15131d'); g.addColorStop(1, '#070709'); c.fillStyle = g; c.fillRect(0, 0, FW, FH); c.strokeStyle = 'rgba(255,255,255,.028)'; c.lineWidth = 1; c.beginPath(); for (let x = 30; x < FW; x += 30) { c.moveTo(x, 0); c.lineTo(x, FH); } for (let y = 30; y < FH; y += 30) { c.moveTo(0, y); c.lineTo(FW, y); } c.stroke(); }); cx.drawImage(bg, 0, 0, FW, FH); }
function drawBoss(b) {
  const intro = G.phase === B.INTRO, rage = G.rage > 1, col = rage ? '#ff3b3b' : BOSS_COL[b.color % 8], grow = intro ? Math.min(1, G.phaseT / 0.6) : 1, r = b.r * grow, beat = 1 + 0.06 * Math.sin(fxT * (rage ? 14 : 5));
  if (r < 3) return; cx.save(); cx.translate(b.x, b.y); if (intro) cx.globalAlpha = 0.55;
  if ($('fx').checked) { const g = cx.createRadialGradient(0, 0, r * 0.6, 0, 0, r * 2.1); g.addColorStop(0, rgba(col, 0.42)); g.addColorStop(1, rgba(col, 0)); cx.fillStyle = g; cx.fillRect(-r * 2.1, -r * 2.1, r * 4.2, r * 4.2); }
  circ(0, 0, r, '#121018'); circ(0, 0, r, rgba(col, 0.38)); circ(0, 0, r - 1.5, col, true, 3); // Aussenkante = Trefferflaeche
  cx.rotate(fxT * (rage ? 2.4 : 0.8)); const n = [0, 6, 4, 10][b.shape % 4], q = r * 0.68 * beat; cx.beginPath();
  if (!n) { cx.arc(0, 0, q * 0.85, 0.35, TAU - 0.35); cx.lineTo(0, 0); } else for (let i = 0; i < n; i++) { const a = i * TAU / n, d = n === 10 && i % 2 ? q * 0.45 : q; cx[i ? 'lineTo' : 'moveTo'](Math.cos(a) * d, Math.sin(a) * d); }
  cx.closePath(); cx.fillStyle = col; cx.fill(); circ(0, 0, r * 0.2 * beat, '#fff'); cx.restore(); }
function effects(d) {
  for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.t += d; if (p.t >= p.l) { parts[i] = parts[parts.length - 1]; parts.pop(); continue; } p.x += p.vx * d; p.y += p.vy * d; p.vx *= 1 - 2.2 * d; p.vy *= 1 - 2.2 * d; cx.globalAlpha = 1 - p.t / p.l; cx.fillStyle = p.c; cx.fillRect(p.x - p.s / 2, p.y - p.s / 2, p.s, p.s); }
  for (let i = rings.length - 1; i >= 0; i--) { const p = rings[i]; p.t += d; if (p.t >= p.l) { rings.splice(i, 1); continue; } const u = p.t / p.l, e = 1 - (1 - u) * (1 - u); cx.globalAlpha = 1 - u; circ(p.x, p.y, p.r0 + (p.r1 - p.r0) * e, p.c, true, 3 * (1 - u) + 0.5); }
  cx.textAlign = 'center'; for (let i = pops.length - 1; i >= 0; i--) { const p = pops[i]; p.t += d; if (p.t >= p.l) { pops.splice(i, 1); continue; } cx.globalAlpha = 1 - p.t / p.l; cx.font = '700 ' + p.z + 'px ' + FONT; cx.fillStyle = p.c; cx.fillText(p.s, p.x, p.y - p.t * 34); }
  cx.globalAlpha = 1; }
function dot(p, i, col, d) { const T = trails[i]; if ($('fx').checked && p.alive) { if (state === 'play') { T.push(p.x, p.y); if (T.length > 28) T.splice(0, 2); } for (let k = 0; k < T.length - 2; k += 2) { cx.globalAlpha = 0.3 * k / T.length; circ(T[k], T[k + 1], HR * (0.35 + 0.6 * k / T.length), col); } cx.globalAlpha = 1; } else T.length = 0;
  if (p.alive) ball(p.x, p.y, HR, col, 9); else circ(p.x, p.y, HR, '#555'); }
function draw(d = 0.016) {
  cx.setTransform(cv.width / FW, 0, 0, cv.height / FH, 0, 0); if (state !== 'pause') fxT += d; backdrop();
  if (!G && daily()) { text(['TAGESLAUF', dayText(today()) + '  \u00b7  heute f\u00fcr alle derselbe Lauf', 'Klick ins Feld, um zu starten'], 0); return; }
  if (!G && isOnline()) { text(Net.up ? ['VERBUNDEN', Net.host ? 'Klick ins Feld, um f\u00fcr beide zu starten' : 'Dein Partner startet gleich', foeName ? 'Partner: ' + foeName : ''] : ['ONLINE-DUO', dead || 'Erstelle einen Raum oder gib einen Code ein'], 0); return; }
  if (!G) { text([(mode() === 2 ? 'DUO \u00b7 ' : laserOnly() ? 'LASER \u00b7 ' : '') + 'BOSS ' + $('boss').value, 'Klick ins Feld, um zu starten', 'Bleib im gr\u00fcnen Kreis, um Schaden zu machen'], 0); return; }
  const b = G.boss, Z = G.zone, p = G.P[me], glow = $('fx').checked, inside = !!(G.zoneIn & (1 << me));
  cx.save(); if (shake > 0.2) { if (glow && !calm.matches) cx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= Math.max(0, 1 - 7 * d); }
  circ(Z.x, Z.y, Z.r, inside ? 'rgba(40,255,120,.17)' : 'rgba(40,255,120,.05)'); if (glow) circ(Z.x, Z.y, Z.r, 'rgba(51,255,136,.15)', true, 10); circ(Z.x, Z.y, Z.r, inside ? '#3f8' : '#2a6', true, 3);
  if (glow && inside) { cx.setLineDash([10, 16]); cx.lineDashOffset = -fxT * 40; circ(Z.x, Z.y, Z.r - 9, 'rgba(51,255,136,.5)', true, 1.5); cx.lineDashOffset = 0; cx.setLineDash([]); }
  if (Z.ph === 1) { cx.setLineDash([7, 7]); circ(Z.tx, Z.ty, Z.r, '#3f8', true); cx.setLineDash([]); }
  for (const a of G.attacks) { if (a.type !== B.LASER || a.done) continue;
    const left = Math.max(0, a.warn + a.fire - Math.max(a.t, a.warn));
    for (let j = 0; j < a.beams; j++) { const e = a.ang + j * TAU / a.beams, ex = b.x + Math.cos(e) * 1000, ey = b.y + Math.sin(e) * 1000, line = (c, w) => { cx.strokeStyle = c; cx.lineWidth = w; cx.beginPath(); cx.moveTo(b.x, b.y); cx.lineTo(ex, ey); cx.stroke(); };
      if ($('paths').checked || state === 'replay') { cx.fillStyle = 'rgba(255,70,255,.13)'; cx.beginPath(); cx.moveTo(b.x, b.y); cx.arc(b.x, b.y, 900, e, e + a.w * left, a.w < 0); cx.fill(); }
      if (a.on) { if (glow) line('rgba(255,70,255,.2)', 30); line('#ff4dff', 14); if (glow) line('rgba(255,255,255,.85)', 4); } else line('rgba(255,80,255,' + (0.35 + 0.3 * Math.sin(fxT * 22)) + ')', 2); } }
  const it = G.bullets.items, n = G.bullets.n;
  if ($('paths').checked || state === 'replay') { cx.lineWidth = 2; for (const kd of [0, 1]) { cx.strokeStyle = kd ? 'rgba(255,60,70,.35)' : 'rgba(255,170,60,.28)'; cx.beginPath(); for (let i = 0; i < n; i++) { const q = it[i]; if ((q.kind ? 1 : 0) !== kd) continue; cx.moveTo(q.x, q.y); cx.lineTo(q.x + q.vx * 0.6, q.y + q.vy * 0.6); } cx.stroke(); } }
  if (G.phase !== B.OUTRO) drawBoss(b);
  for (let i = 0; i < n; i++) { const q = it[i]; ball(q.x, q.y, q.r, q.kind ? '#ff2e3e' : '#ffa63c', 8); }
  if (tip && state === 'play') { const L = Math.sqrt(tip[0] * tip[0] + tip[1] * tip[1]); if (L < 6) circ(p.x, p.y, 15, '#3df', true); else { const ux = tip[0] / L, uy = tip[1] / L, l = 26 + Math.min(40, L); cx.strokeStyle = '#3df'; cx.lineWidth = 4; cx.beginPath(); cx.moveTo(p.x + ux * 12, p.y + uy * 12); cx.lineTo(p.x + ux * l, p.y + uy * l); cx.lineTo(p.x + ux * (l - 10) - uy * 8, p.y + uy * (l - 10) + ux * 8); cx.moveTo(p.x + ux * l, p.y + uy * l); cx.lineTo(p.x + ux * (l - 10) + uy * 8, p.y + uy * (l - 10) - ux * 8); cx.stroke(); } }
  if (duo || E) { const q = pos(1 - me), m = G.mark, w = G.markNext; dot(q, 1, '#33ddff', d);
    if (E && foeName) { cx.fillStyle = 'rgba(51,221,255,.75)'; cx.font = '700 11px ' + FONT; cx.textAlign = 'center'; cx.fillText(foeName, q.x, q.y - 22); }
    if (m >= 0 && pos(m).alive && G.phase !== B.OUTRO) circ(pos(m).x, pos(m).y, 17, '#f33', true, 3);
    if (w >= 0 && pos(w).alive) { cx.setLineDash([4, 4]); circ(pos(w).x, pos(w).y, 17, '#f99', true); cx.setLineDash([]); } }
  const gh = daily() && state === 'play' && $('ghost').checked ? Ghost.at() : null;
  if (gh && gh.x !== undefined && !(gh.end && !gh.dead)) { if (gh.dead && gh.end) { cx.strokeStyle = 'rgba(255,200,61,.6)'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(gh.x - 6, gh.y - 6); cx.lineTo(gh.x + 6, gh.y + 6); cx.moveTo(gh.x + 6, gh.y - 6); cx.lineTo(gh.x - 6, gh.y + 6); cx.stroke(); } else { circ(gh.x, gh.y, HR, 'rgba(255,200,61,.42)'); circ(gh.x, gh.y, HR, 'rgba(255,200,61,.9)', true, 2); }
    cx.fillStyle = 'rgba(255,200,61,.7)'; cx.font = '700 11px ' + FONT; cx.textAlign = 'center'; cx.fillText(Ghost.show.name, gh.x, gh.y - 14); }
  dot(p, 0, '#ffffff', d); effects(state === 'pause' ? 0 : d); cx.restore();
  if (banner > 0 && G.phase === B.INTRO) { banner -= d; cx.globalAlpha = Math.max(0, Math.min(1, banner * 1.6, (2 - banner) * 5)); cx.letterSpacing = '6px'; label('BOSS ' + b.k, 84, 32); cx.letterSpacing = '3px'; cx.fillStyle = BOSS_COL[b.color % 8]; cx.font = '700 15px ' + FONT; cx.fillText(b.name, FW / 2, 108); cx.letterSpacing = '0px'; cx.globalAlpha = 1; }
  if ((duo || E) && !p.alive && state === 'play') label('Du bist raus (' + myDeath + '). F\u00e4llt der Boss, bist du wieder dabei.', FH - 18);
  if (flash > 0) { cx.fillStyle = 'rgba(255,40,60,' + flash * 0.3 + ')'; cx.fillRect(0, 0, FW, FH); flash -= 3 * d; }
  const hp = Math.max(0, b.hp / b.maxHp); if (hpBoss !== b.k) { hpBoss = b.k; hpShow = 1; } hpShow = Math.max(hp, hpShow - d * 0.35);
  cx.fillStyle = '#1c1c22'; cx.fillRect(0, 0, FW, 9); cx.fillStyle = '#fff'; cx.fillRect(0, 0, FW * hpShow, 9); cx.fillStyle = G.rage > 1 ? '#ff3b3b' : BOSS_COL[b.color % 8]; cx.fillRect(0, 0, FW * hp, 9);
  cx.fillStyle = '#ddd'; cx.font = '700 14px ' + FONT; cx.letterSpacing = '1px'; cx.textAlign = 'left'; cx.fillText('BOSS ' + b.k + '   ' + b.name + (G.rage > 1 ? '   W\u00dcTEND' : ''), 12, 29); cx.textAlign = 'right'; cx.fillText(((E ? cfg.god : godOn()) ? 'Treffer: ' + hits + '    ' : '') + 'PERFECT ' + G.P[me].perfects + '    ' + Math.floor(G.gameTime) + ' s', FW - 12, 29); cx.letterSpacing = '0px';
  if (state === 'play' && Slow.k < 0.99) { const g = cx.createRadialGradient(FW / 2, FH / 2, 180, FW / 2, FH / 2, 430); g.addColorStop(0, 'rgba(90,150,255,0)'); g.addColorStop(1, 'rgba(90,150,255,' + 0.34 * (1 - Slow.k) + ')'); cx.fillStyle = g; cx.fillRect(0, 0, FW, FH); }
  if (state === 'replay') { label('WIEDERHOLUNG \u00b7 30 % TEMPO', FH - 20, 15); const k = Rec.killer; if (G.end) { circ(p.x, p.y, 22 + 4 * Math.sin(performance.now() / 90), '#ff2e3e', true, 3); if (k) circ(k.x, k.y, k.r + 5, '#ffffff', true, 2); } }
  if (gh && (gh.gone || gh.end)) { cx.fillStyle = 'rgba(255,200,61,.8)'; cx.font = '700 12px ' + FONT; cx.textAlign = 'right'; cx.fillText(gh.gone && gh.gone < b.k ? 'Du bist weiter als ' + Ghost.show.name + '!' : gh.dead ? Ghost.show.name + ' ist hier gestorben' : Ghost.show.name + ' ist schon bei Boss ' + (b.k + 1), FW - 12, 47); }
  if (E && state === 'play' && waitT > 0.6) label('Warte auf deinen Partner \u2026', 60);
  if (state === 'over') { const r = (E || G).result(); text([fmt(r.score), 'Gestorben durch: ' + cause + '   \u00b7   ' + Math.round(r.time) + ' s   \u00b7   im Kreis ' + Math.round(100 * inZ / Math.max(1, fight)) + ' %', place10 ? 'Platz ' + place10 + ' in deinem Leaderboard!' : 'Klick oder Leertaste = neuer Lauf', place10 ? 'Klick oder Leertaste = neuer Lauf' : 'R = genau denselben Lauf nochmal', Rec.ready ? 'W = deinen Tod in Zeitlupe ansehen' : '']); }
  if (state === 'pause') text(['PAUSE', 'P = weiter']);
}
