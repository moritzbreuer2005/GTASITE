'use strict';
// Boss-Run-Trainer: DU spielst mit der Maus. Der Planer liefert nur den zuschaltbaren Tipp. Online-Duo: zwei Welten je Browser, die genaue (E, wartet auf beide) und die Anzeige (G, eigener Punkt ohne Verzögerung).
const $ = (id) => document.getElementById(id), cv = $('c'), cx = cv.getContext('2d');
const CAUSES = ['Kugel', 'Laser', 'Boss ber\u00fchrt'];
let best = {}; try { best = JSON.parse(localStorage.getItem('br-trainer') || '{}') || {}; } catch (e) { best = {}; }
const save = () => { try { localStorage.setItem('br-trainer', JSON.stringify(best)); } catch (e) { /* ohne Speicher spielbar */ } };
for (let k = 1; k <= 20; k++) $('boss').add(new Option('Boss ' + k, k));
$('boss').value = 4;
const mouse = { x: FW / 2, y: FH - 90 };
let G = null, state = 'ready', seed = 0, startK = 4, hits = 0, lastHit = -9, cause = '', flash = 0, tip = null, inZ = 0, fight = 0, again = 0, acc = 0, last = 0, assisted = false, duo = false, bt = null, myDeath = '';
let me = 0, E = null, cfg = null, run = 0, mine = [], theirs = [], sent = 0, waitT = 0, rtts = [], dead = '', lastPing = 0;
const online = () => E !== null, foe = () => 1 - me, isOnline = () => $('mode').value === '3', pos = (k) => (online() && k !== me ? G.W[k] : G.P[k]);
function start(same) {
  if (isOnline()) { if (!Net.up) return; if (Net.host) hostStart(same); else Net.send({ t: 'again', same: !!same }); return; }
  me = 0; E = null; dead = '';
  if (!same || !seed) seed = (Math.random() * 2e9) | 0;
  startK = +$('boss').value; reset();
  duo = $('mode').value === '2'; bt = null; myDeath = '';
  G = B.create({
    god: (c, who) => { if (who !== 0 || !$('god').checked) return false; assisted = true; if (G.gameTime - lastHit > 0.5) { hits++; lastHit = G.gameTime; cause = CAUSES[c]; flash = 1; } return true; },
    die: (e) => { if (e.who === 0) { cause = myDeath = CAUSES[e.cause]; } },
    respawn: (e) => { if (e.who === 0) myDeath = ''; },
    bossDown: () => { if ($('only').checked) again = 1; } });
  G.start({ seed, k0: startK - 1, n: duo ? 2 : 1, dly: 8, xs: [mouse.x, FW - 90], ys: [mouse.y, 90] });
  state = 'play';
}
function reset() { hits = 0; lastHit = -9; cause = ''; flash = 0; tip = null; inZ = 0; fight = 0; again = 0; acc = 0; assisted = false; bt = null; myDeath = ''; waitT = 0; }
/* ── Online-Duo ── */
const int = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v) || a));
function hostStart(same) {
  if (!same || !seed) seed = (Math.random() * 2e9) | 0;
  const m = rtts.length ? rtts.slice().sort((a, b) => a - b)[rtts.length >> 1] : 60, sp = +$('speed').value;
  const c = { t: 'start', run: run + 1, seed, boss: +$('boss').value, speed: sp, god: $('god').checked, only: $('only').checked, dly: int(m / 2 * 0.12 * sp / 100 + 9, 9, 50) };
  Net.send(c); begin(c);
}
function begin(c) {
  cfg = { seed: c.seed | 0, boss: int(c.boss, 1, 20), speed: int(c.speed, 20, 100), god: !!c.god, only: !!c.only, dly: int(c.dly, 9, 50) };
  run = c.run | 0; seed = cfg.seed; startK = cfg.boss; me = Net.host ? 0 : 1; duo = false; dead = ''; reset(); mine = []; theirs = []; sent = 0;
  if (!Net.host) { $('boss').value = cfg.boss; $('speed').value = cfg.speed; $('speed').oninput(); $('god').checked = cfg.god; $('only').checked = cfg.only; }
  if (cfg.speed < 100 || cfg.god) assisted = true;
  const my = run, o = { seed, k0: startK - 1, n: 2, dly: cfg.dly, xs: [90, FW - 90], ys: [FH - 90, FH - 90] };
  E = B.create({ god: () => cfg.god, bossDown: () => { if (cfg.only && Net.host) setTimeout(() => { if (run === my && Net.up && isOnline()) hostStart(false); }, 1500); } });
  E.start(o);
  G = B.create({ god: () => { if (!cfg.god) return false; if (G.gameTime - lastHit > 0.5) { hits++; lastHit = G.gameTime; flash = 1; } return true; },
    die: (e) => { if (e.who === me) cause = myDeath = CAUSES[e.cause]; }, respawn: (e) => { if (e.who === me) myDeath = ''; } });
  G.start(Object.assign({ view: me, src: E.ring }, o)); state = 'play';
}
function advance() { // genaue Welt: nur wenn beide Eingaben da sind (ein Toter braucht keine)
  const f = foe();
  while (E.state === 'play' && E.steps < G.steps) { const i = E.steps + 1, a = mine[i], b = theirs[i]; if (!b && E.P[f].alive) return;
    const xs = [0, 0], ys = [0, 0]; xs[me] = a[0] / 8; ys[me] = a[1] / 8; if (b) { xs[f] = b[0] / 8; ys[f] = b[1] / 8; }
    E.step(xs, ys); theirs[i - 1] = undefined; if (i - 1 <= sent) mine[i - 1] = undefined; }
}
function flush() { const n = G.steps - sent; if (n <= 0) return; const a = new Int32Array(2 + n * 2); a[0] = run; a[1] = sent + 1; for (let i = 0; i < n; i++) { const m = mine[sent + 1 + i]; a[2 + i * 2] = m[0]; a[3 + i * 2] = m[1]; } sent = G.steps; Net.raw(a); }
function tickOnline(d) {
  acc += d * cfg.speed / 100; advance();
  while (acc >= DT && state === 'play') {
    if (E.state !== 'play') break;
    if (G.steps + 1 - cfg.dly > E.steps) { waitT += d; acc = Math.min(acc, DT * 2); break; }
    waitT = 0; const i = G.steps + 1, q = [Math.round(mouse.x * 8), Math.round(mouse.y * 8)], xs = [0, 0], ys = [0, 0]; mine[i] = q; xs[me] = q[0] / 8; ys[me] = q[1] / 8;
    G.step(xs, ys); after(); acc -= DT; if (G.steps - sent >= 60) flush(); advance();
  }
  flush(); advance(); if (E.state === 'over') over();
}
function netMsg(m, a) {
  if (a) { if (!E || a.length < 4 || a[0] !== run) return; const s = a[1]; if (s < 1 || s > E.steps + 4000 || a.length > 4000) return;
    for (let i = 2, k = s; i + 1 < a.length; i += 2, k++) if (k > E.steps && !theirs[k]) theirs[k] = [int(a[i], 0, FW * 8), int(a[i + 1], 0, FH * 8)]; return; }
  if (m.t === 'ping') Net.send({ t: 'pong', s: +m.s || 0 }); else if (m.t === 'pong') { rtts.push(Math.max(0, performance.now() - m.s)); if (rtts.length > 9) rtts.shift(); }
  else if (m.t === 'start' && !Net.host) begin(m); else if (m.t === 'again' && Net.host && state !== 'play') hostStart(!!m.same);
}
const say = (s) => { $('netMsg').textContent = s; };
Net.on.status = (s) => { say(s === 'wait' ? 'Warte auf deinen Partner \u2026' : 'Verbinde \u2026'); $('room').hidden = s !== 'wait'; $('roomCode').textContent = Net.code; };
Net.on.open = () => { rtts = []; for (let i = 0; i < 5; i++) setTimeout(() => Net.up && Net.send({ t: 'ping', s: performance.now() }), i * 120); $('room').hidden = true; $('lobby').hidden = true; $('leave').hidden = false;
  say(Net.host ? 'Verbunden! Stell Boss und Tempo ein, dann klick ins Feld.' : 'Verbunden! Dein Partner stellt ein und startet.'); state = 'ready'; G = E = null; };
Net.on.msg = netMsg;
Net.on.close = (t) => { say(t || ''); $('room').hidden = true; $('lobby').hidden = false; $('leave').hidden = true; if (isOnline()) { state = 'ready'; G = E = null; dead = t; } };
$('mk').onclick = () => Net.create();
$('join').onclick = () => { const c = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 6) { say('Der Code hat 6 Zeichen.'); return; } Net.join(c); };
$('leave').onclick = () => { Net.leave(); Net.on.close(''); };
$('copy').onclick = async () => { const l = location.href.split('#')[0] + '#raum=' + Net.code; try { await navigator.clipboard.writeText(l); say('Link kopiert. Schick ihn deinem Partner.'); } catch (e) { say('Kopieren ging nicht. Schick einfach den Code.'); } };
function over() {
  state = 'over'; const r = (E || G).result(), id = (E ? 'o' : duo ? 'd' : '') + startK;
  if (!assisted && !(best[id] >= r.score)) { best[id] = r.score; save(); }
  bests();
}
const fmt = (s) => 'Boss ' + (Math.floor(s / 1000) + 1) + ' \u00b7 ' + Math.floor((s % 1000) / 10) + ' %';
const kind = (n) => (n[0] === 'o' ? 2 : n[0] === 'd' ? 1 : 0);
function bests() { const k = Object.keys(best).sort((a, b) => kind(a) - kind(b) || a.replace(/\D/g, '') - b.replace(/\D/g, '')); $('best').textContent = k.length ? k.map((n) => ['Solo', 'Duo mit Bot', 'Online-Duo'][kind(n)] + ' ab Boss ' + n.replace(/\D/g, '') + ':  ' + fmt(best[n])).join('\n') : 'Noch keine.'; }
function place(e) { const r = cv.getBoundingClientRect(); mouse.x = Math.max(0, Math.min(FW, (e.clientX - r.left) * FW / r.width)); mouse.y = Math.max(0, Math.min(FH, (e.clientY - r.top) * FH / r.height)); }
addEventListener('pointermove', place);
cv.addEventListener('pointerdown', (e) => { place(e); if (state !== 'play') start(false); });
addEventListener('keydown', (e) => { if (e.target.id === 'code') { if (e.code === 'Enter') $('join').click(); return; } if (isOnline() && state === 'play') { if (e.code === 'Space') e.preventDefault(); return; } if (e.code === 'Space') { e.preventDefault(); start(false); } else if (e.code === 'KeyR') start(true); else if (e.code === 'KeyP' && G) { if (state === 'play') state = 'pause'; else if (state === 'pause') state = 'play'; } });
$('new').onclick = () => start(false); $('same').onclick = () => start(true);
for (const el of document.querySelectorAll('select,input,button')) el.addEventListener('change', () => el.blur());
for (const el of document.querySelectorAll('button')) el.addEventListener('click', () => el.blur());
$('speed').oninput = () => { $('speedV').textContent = $('speed').value + ' %'; };
$('mode').addEventListener('change', () => { $('partner').hidden = $('mode').value !== '2'; $('net').hidden = !isOnline(); if (!isOnline() && (Net.up || Net.code)) { Net.leave(); Net.on.close(''); } E = null; G = null; me = 0; dead = ''; state = 'ready'; });
$('boss').addEventListener('change', () => { if (isOnline()) return; if (state !== 'play') { state = 'ready'; G = null; } else start(false); });
function step() {
  if (+$('speed').value < 100) assisted = true;
  let bx = 0, by = 0;
  if (duo) { const q = G.P[1], every = +$('skill').value; if (q.alive && (!bt || G.steps % every === 0)) bt = plan2(G, 1); if (!bt || !q.alive) bt = [q.x, q.y];
    const dx = bt[0] - q.x, dy = bt[1] - q.y, L = Math.sqrt(dx * dx + dy * dy), f = L > K.vmax * DT ? K.vmax * DT / L : 1; bx = q.x + dx * f; by = q.y + dy * f; }
  G.step([mouse.x, bx], [mouse.y, by]);
  if (G.state === 'over') { after(); over(); return; }
  if (again) { again += DT; if (again > 2.2) start(false); return; }
  after();
}
function after() {
  if (G.phase === B.FIGHT) { fight++; if (G.zoneIn & (1 << me)) inZ++; }
  if ($('tip').checked && G.P[me].alive) { if (G.steps % 6 === 0) { const t = plan2(G, me), p = G.P[me], a = [t[0] - p.x, t[1] - p.y]; tip = tip ? [tip[0] * 0.5 + a[0] * 0.5, tip[1] * 0.5 + a[1] * 0.5] : a; } } else tip = null;
}
const circ = (x, y, r, col, line, w) => { cx.beginPath(); cx.arc(x, y, r, 0, 7); if (line) { cx.strokeStyle = col; cx.lineWidth = w || 2; cx.stroke(); } else { cx.fillStyle = col; cx.fill(); } };
const FONT = 'Bahnschrift, "DIN Alternate", "Segoe UI", system-ui, sans-serif';
function text(lines) { // Titel, kurzer roter Strich, darunter die Zeilen
  cx.fillStyle = 'rgba(10,10,10,.78)'; cx.fillRect(0, 0, FW, FH); cx.textAlign = 'center';
  lines.forEach((l, i) => { cx.fillStyle = i === 0 ? '#fff' : i === 1 ? '#a78bff' : '#8b8b8b'; cx.font = i ? '700 ' + (i === 1 ? 16 : 14) + 'px ' + FONT : '700 44px ' + FONT; cx.letterSpacing = i ? '1.5px' : '6px'; cx.fillText(i ? l : l.toUpperCase(), FW / 2, FH / 2 - 44 + (i ? 30 + i * 28 : 0), FW - 40); });
  cx.letterSpacing = '0px'; cx.fillStyle = '#ff2e3e'; cx.fillRect(FW / 2 - 17, FH / 2 - 22, 34, 2);
}
function draw() {
  cx.fillStyle = '#0a0a0a'; cx.fillRect(0, 0, FW, FH);
  if (!G && isOnline()) { text(Net.up ? ['VERBUNDEN', Net.host ? 'Klick ins Feld, um f\u00fcr beide zu starten' : 'Dein Partner startet gleich'] : ['ONLINE-DUO', dead || 'Erstelle rechts einen Raum oder gib einen Code ein']); return; }
  if (!G) { text([($('mode').value === '2' ? 'DUO \u00b7 ' : '') + 'BOSS ' + $('boss').value, 'Klick ins Feld, um zu starten', 'Bleib im gr\u00fcnen Kreis, um Schaden zu machen']); return; }
  const b = G.boss, Z = G.zone, p = G.P[me];
  circ(Z.x, Z.y, Z.r, G.zoneIn & (1 << me) ? 'rgba(40,255,120,.16)' : 'rgba(40,255,120,.05)'); circ(Z.x, Z.y, Z.r, G.zoneIn & (1 << me) ? '#3f8' : '#2a6', true, 3);
  if (Z.ph === 1) { cx.setLineDash([7, 7]); circ(Z.tx, Z.ty, Z.r, '#3f8', true); cx.setLineDash([]); }
  for (const a of G.attacks) { if (a.type !== B.LASER || a.done) continue;
    const left = Math.max(0, a.warn + a.fire - Math.max(a.t, a.warn));
    for (let j = 0; j < a.beams; j++) { const e = a.ang + j * Math.PI * 2 / a.beams;
      if ($('paths').checked) { cx.fillStyle = 'rgba(255,70,255,.13)'; cx.beginPath(); cx.moveTo(b.x, b.y); cx.arc(b.x, b.y, 900, e, e + a.w * left, a.w < 0); cx.fill(); }
      cx.strokeStyle = a.on ? '#f5f' : 'rgba(255,80,255,.55)'; cx.lineWidth = a.on ? 14 : 2; cx.beginPath(); cx.moveTo(b.x, b.y); cx.lineTo(b.x + Math.cos(e) * 1000, b.y + Math.sin(e) * 1000); cx.stroke(); } }
  const it = G.bullets.items;
  if ($('paths').checked) for (let i = 0; i < G.bullets.n; i++) { const q = it[i]; cx.strokeStyle = q.kind ? 'rgba(255,60,70,.35)' : 'rgba(255,170,60,.28)'; cx.lineWidth = 2; cx.beginPath(); cx.moveTo(q.x, q.y); cx.lineTo(q.x + q.vx * 0.6, q.y + q.vy * 0.6); cx.stroke(); }
  if (G.phase !== B.OUTRO) circ(b.x, b.y, b.r, G.rage > 1 ? '#f55' : G.phase === B.INTRO ? '#5a4a80' : '#a78bff');
  for (let i = 0; i < G.bullets.n; i++) { const q = it[i]; circ(q.x, q.y, q.r, q.kind ? '#ff2e3e' : '#ffa63c'); }
  if (tip && state === 'play') { const L = Math.sqrt(tip[0] * tip[0] + tip[1] * tip[1]); if (L < 6) circ(p.x, p.y, 15, '#3df', true); else { const ux = tip[0] / L, uy = tip[1] / L, l = 26 + Math.min(40, L); cx.strokeStyle = '#3df'; cx.lineWidth = 4; cx.beginPath(); cx.moveTo(p.x + ux * 12, p.y + uy * 12); cx.lineTo(p.x + ux * l, p.y + uy * l); cx.lineTo(p.x + ux * (l - 10) - uy * 8, p.y + uy * (l - 10) + ux * 8); cx.moveTo(p.x + ux * l, p.y + uy * l); cx.lineTo(p.x + ux * (l - 10) + uy * 8, p.y + uy * (l - 10) - ux * 8); cx.stroke(); } }
  if (duo || E) { const q = pos(1 - me); circ(q.x, q.y, HR, q.alive ? '#3df' : '#355'); const m = G.mark, w = G.markNext;
    if (m >= 0 && pos(m).alive && G.phase !== B.OUTRO) circ(pos(m).x, pos(m).y, 17, '#f33', true, 3);
    if (w >= 0 && pos(w).alive) { cx.setLineDash([4, 4]); circ(pos(w).x, pos(w).y, 17, '#f99', true); cx.setLineDash([]); } }
  circ(p.x, p.y, HR, p.alive ? '#fff' : '#666');
  if ((duo || E) && !p.alive && state === 'play') { cx.fillStyle = '#fff'; cx.font = 'bold 17px ' + FONT; cx.textAlign = 'center'; cx.fillText('Du bist raus (' + myDeath + '). F\u00e4llt der Boss, bist du wieder dabei.', FW / 2, FH - 18); }
  if (flash > 0) { cx.fillStyle = 'rgba(255,40,60,' + flash * 0.3 + ')'; cx.fillRect(0, 0, FW, FH); flash -= 0.05; }
  cx.fillStyle = '#222'; cx.fillRect(0, 0, FW, 8); cx.fillStyle = '#a78bff'; cx.fillRect(0, 0, FW * Math.max(0, b.hp / b.maxHp), 8);
  cx.fillStyle = '#ddd'; cx.font = 'bold 15px ' + FONT; cx.textAlign = 'left'; cx.fillText('Boss ' + b.k + '  ' + b.name, 10, 28); cx.textAlign = 'right'; cx.fillText(((E ? cfg.god : $('god').checked) ? 'Treffer: ' + hits + '   ' : '') + Math.floor(G.gameTime) + ' s', FW - 10, 28);
  if (E && state === 'play' && waitT > 0.6) { cx.fillStyle = '#fff'; cx.font = 'bold 17px ' + FONT; cx.textAlign = 'center'; cx.fillText('Warte auf deinen Partner \u2026', FW / 2, 60); }
  if (state === 'over') { const r = (E || G).result(); text([fmt(r.score), 'Gestorben durch: ' + cause + '   \u00b7   ' + Math.round(r.time) + ' s   \u00b7   im Kreis ' + Math.round(100 * inZ / Math.max(1, fight)) + ' %', 'Klick oder Leertaste = neuer Lauf', 'R = genau denselben Lauf nochmal']); }
  if (state === 'pause') text(['PAUSE', 'P = weiter']);
}
function frame(now) { const d = Math.min(0.1, (now - last) / 1000); last = now;
  if (Net.up && now - lastPing > 2000) { lastPing = now; Net.send({ t: 'ping', s: performance.now() }); }
  if (state === 'play' && E) tickOnline(d);
  else if (state === 'play') { acc += d * $('speed').value / 100; while (acc >= DT && state === 'play') { step(); acc -= DT; } }
  draw(); requestAnimationFrame(frame); }
{ const m = /raum=([A-Za-z0-9]{6})/.exec(location.hash); if (m) { $('mode').value = '3'; $('mode').dispatchEvent(new Event('change')); $('code').value = m[1].toUpperCase(); say('Klick auf Beitreten, um dich zu verbinden.'); } }
const showMode = () => { for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === $('mode').value); };
for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { if ($('mode').value === b.dataset.mode) return; $('mode').value = b.dataset.mode; $('mode').dispatchEvent(new Event('change')); });
$('mode').addEventListener('change', showMode); showMode();
bests(); requestAnimationFrame((t) => { last = t; frame(t); });
