'use strict';
// Boss-Run-Trainer: DU spielst mit der Maus. Der Planer liefert nur den zuschaltbaren Tipp. Online-Duo: zwei Welten je Browser, die genaue (E, wartet auf beide) und die Anzeige (G, eigener Punkt ohne Verzögerung).
const $ = (id) => document.getElementById(id), cv = $('c'), cx = cv.getContext('2d');
const CAUSES = ['Kugel', 'Laser', 'Boss ber\u00fchrt'];
const mode = () => +$('mode').value, daily = () => mode() === 4, laserOnly = () => mode() === 5, godOn = () => !daily() && $('god').checked, onlyOn = () => !daily() && $('only').checked, boostOn = () => daily() || $('boost').checked, tempo = () => (daily() ? 100 : +$('speed').value);
const training = () => laserOnly() || (E ? cfg.only : onlyOn()); // zaehlt nicht in die Statistik
const boardId = (boost) => (mode() === 4 || !boost ? mode() : mode() + 5); // eigene Liste, wenn PERFECT-Boost an war
for (let k = 1; k <= 20; k++) $('boss').add(new Option('Boss ' + k, k));
$('boss').value = 4;
const mouse = { x: FW / 2, y: FH - 90 };
let G = null, state = 'ready', seed = 0, startK = 4, hits = 0, lastHit = -9, cause = '', flash = 0, tip = null, inZ = 0, fight = 0, again = 0, acc = 0, last = 0, assisted = false, duo = false, bt = null, myDeath = '';
let me = 0, E = null, cfg = null, run = 0, mine = [], theirs = [], sent = 0, waitT = 0, rtts = [], dead = '', lastPing = 0, foeName = '', place10 = 0, combo = 0, comboT = -9, runDay = 0, runBoost = false;
const online = () => E !== null, foe = () => 1 - me, isOnline = () => $('mode').value === '3', pos = (k) => (online() && k !== me ? G.W[k] : G.P[k]);
// Ton und Effekte haengen sich an die Ereignisse der Anzeige-Welt, sie aendern am Spiel nichts
function wired(o, boost) { const h = Object.assign({}, o), add = (n, f) => { const q = o[n]; h[n] = (e) => { if (q) q(e); f(e); }; };
  if (boost) h.crit = makeCrit((k, n, tier) => { Fx.crit = { n, tier }; if (E) Slow.go(tier, n === 3 || n === 5); }); // online bremst jedes PERFECT beide gleich
  add('perfect', (e) => { if (e.who === me) { combo = G.gameTime - comboT <= 2.5 ? combo + 1 : 1; comboT = G.gameTime; Sfx.play('perfect'); if (boost && !E) Slow.go(tierOf(combo), combo === 3 || combo === 5); } Fx.perfect(e); });
  add('dmg', (e) => { Fx.dmg(e); if (boost) Sfx.play('crit'); });
  add('die', (e) => { if (e.who === me) { const c = deathKind(e); cause = myDeath = Stats.NAMES[c]; if (!training()) Stats.death(c, G.boss.k); Slow.reset(); } Fx.die(e); Sfx.play('die'); });
  add('respawn', (e) => { if (e.who === me) Rec.resume(); Fx.respawn(e); Sfx.play('respawn'); });
  add('bossIn', () => { if (laserOnly()) { G.boss.atk = [B.LASER]; G.boss.lanes = Math.min(2, G.boss.lanes); } Fx.bossIn(); Sfx.play('bossIn'); }); add('bossDown', (e) => { Fx.bossDown(e); Sfx.play('bossDown'); });
  add('sound', (n) => Sfx.play(n)); add('enrage', () => Sfx.play('enrage')); add('mark', (e) => { if (G.np > 1 && e.who === me && e.next < 0) Sfx.play('mark'); });
  add('zone', (ph) => { if (ph === 1) Sfx.play('warn'); else if (ph === 2) Sfx.play('zone'); else Fx.zoneAt(G.zone.x, G.zone.y, G.zone.r); }); return h; }
function deathKind(e) { // 0 Boss-Kugel, 1 rote Kugel, 2 Laser, 3 Boss
  if (e.cause === 1) return 2; if (e.cause === 2) return 3; let m = 1e9, k = null; for (let i = 0; i < G.bullets.n; i++) { const q = G.bullets.items[i], d = Math.sqrt((q.x - e.x) * (q.x - e.x) + (q.y - e.y) * (q.y - e.y)) - q.r; if (d < m) { m = d; k = q; } }
  if (k) Rec.death({ x: k.x, y: k.y, r: k.r }); return k && k.kind ? 1 : 0; }
let retry = null; // Lauf, der noch auf einen eigenen Namen wartet
function openName(taken) { $('nameIn').value = Board.name; $('nameErr').textContent = taken ? 'Dieser Name geh\u00f6rt schon jemandem. Nimm einen anderen oder gib den Code dazu ein.' : ''; $('codeRow').hidden = !taken; $('codeIn').value = ''; if (!$('nameDlg').open) $('nameDlg').showModal(); $('nameIn').focus(); }
function needName() { if (Board.name.length >= 2) return false; openName(false); return true; }
function showName() { $('name').textContent = Board.name || '\u2013'; $('codeShow').hidden = !World.on || Board.name.length < 2; $('codeOut').hidden = true; }
async function saveName() { const v = Board.clean($('nameIn').value), typed = $('codeRow').hidden ? '' : Me.tidy($('codeIn').value), bad = (s, f) => { $('nameErr').textContent = s; $(f || 'nameIn').focus(); };
  if (v.length < 2) { bad('Mindestens 2 Buchstaben oder Zahlen.'); return; } if (typed && !/^[2-9A-HJ-NP-Z]{10}$/.test(typed)) { bad('Der Code hat 10 Zeichen.', 'codeIn'); return; }
  let own = false; if (World.on) { $('nameOk').disabled = true; try { own = await World.claim(v, typed || Me.code); if (!own) { $('codeRow').hidden = false; bad(typed ? 'Der Code passt nicht zu diesem Namen.' : 'Dieser Name geh\u00f6rt schon jemandem. Nimm einen anderen oder gib den Code dazu ein.', typed ? 'codeIn' : 'nameIn'); return; } } catch (e) { if (typed) { bad('Gerade nicht erreichbar. Versuch es gleich nochmal.', 'codeIn'); return; } if (e.message === 'too many own names') { bad('Du hast schon 5 Namen mit Eintr\u00e4gen. Nimm einen davon.'); return; } } finally { $('nameOk').disabled = false; } }
  if (typed && own) Me.code = typed; Board.name = v; if (own) Me.mine = v; showName(); $('nameDlg').close(); if (Net.up) Net.send({ t: 'hi', name: v }); if (retry && own) { const q = retry; retry = null; report(q); } else if (state !== 'play') board(); }
function report(q) { World.send(...q).then((st) => { if (st === 'taken') { retry = q; openName(true); return; } showName(); if (state !== 'play') board(); if (st === 'wait') setTimeout(() => { if (state !== 'play') board(); }, 2500); }).catch(() => {}); }
function practice(m, k) { $('mode').value = m; $('mode').dispatchEvent(new Event('change')); $('boss').value = k; $('only').checked = m === 1; place10 = 0; start(false); cv.scrollIntoView({ block: 'nearest' }); }
function start(same) {
  if (needName()) return;
  if (isOnline()) { if (!Net.up) return; if (Net.host) hostStart(same); else Net.send({ t: 'again', same: !!same }); return; }
  me = 0; E = null; dead = '';
  runDay = today(); if (daily()) seed = daySeed(runDay); else if (!same || !seed) seed = (Math.random() * 2e9) | 0;
  startK = daily() ? 1 : +$('boss').value; const boost = boostOn(); runBoost = boost; reset();
  duo = $('mode').value === '2'; bt = null; myDeath = '';
  G = B.create(wired({
    god: (c, who) => { if (who !== 0 || !godOn()) return false; assisted = true; if (G.gameTime - lastHit > 0.5) { hits++; lastHit = G.gameTime; cause = CAUSES[c]; flash = 1; Sfx.play('hit'); } return true; },
    die: (e) => { if (e.who === 0) { cause = myDeath = CAUSES[e.cause]; } },
    respawn: (e) => { if (e.who === 0) myDeath = ''; },
    noRed: laserOnly(), sync: daily(), bossDown: () => { if (onlyOn()) again = 1; } }, boost));
  G.start({ seed, k0: startK - 1, n: duo ? 2 : 1, dly: 8, xs: [mouse.x, FW - 90], ys: [mouse.y, 90] });
  state = 'play';
}
function reset() { hits = 0; lastHit = -9; cause = ''; flash = 0; tip = null; inZ = 0; fight = 0; again = 0; acc = 0; assisted = false; bt = null; myDeath = ''; waitT = 0; place10 = 0; World.back = 0; combo = 0; comboT = -9; Slow.reset(); Rec.clear(); Ghost.start(daily()); Fx.clear(); Sfx.play('start'); board(); }
/* ── Online-Duo ── */
const int = (v, a, b) => Math.max(a, Math.min(b, Math.round(+v) || a));
function hostStart(same) {
  if (!same || !seed) seed = (Math.random() * 2e9) | 0;
  const m = rtts.length ? rtts.slice().sort((a, b) => a - b)[rtts.length >> 1] : 60, sp = +$('speed').value;
  const c = { t: 'start', run: run + 1, seed, boss: +$('boss').value, speed: sp, god: $('god').checked, only: $('only').checked, boost: $('boost').checked, dly: int(m / 2 * 0.12 * sp / 100 + 9, 9, 50) };
  Net.send(c); begin(c);
}
function begin(c) {
  cfg = { seed: c.seed | 0, boss: int(c.boss, 1, 20), speed: int(c.speed, 20, 100), god: !!c.god, only: !!c.only, boost: !!c.boost, dly: int(c.dly, 9, 50) };
  run = c.run | 0; seed = cfg.seed; startK = cfg.boss; runBoost = cfg.boost; me = Net.host ? 0 : 1; duo = false; dead = ''; reset(); mine = []; theirs = []; sent = 0;
  if (!Net.host) { $('boss').value = cfg.boss; $('speed').value = cfg.speed; $('speed').oninput(); $('god').checked = cfg.god; $('only').checked = cfg.only; $('boost').checked = cfg.boost; board(); }
  if (cfg.speed < 100 || cfg.god) assisted = true;
  const my = run, o = { seed, k0: startK - 1, n: 2, dly: cfg.dly, xs: [90, FW - 90], ys: [FH - 90, FH - 90] };
  E = B.create({ crit: cfg.boost ? makeCrit(null) : null, god: () => cfg.god, bossDown: () => { if (cfg.only && Net.host) setTimeout(() => { if (run === my && Net.up && isOnline()) hostStart(false); }, 1500); } });
  E.start(o);
  G = B.create(wired({ god: () => { if (!cfg.god) return false; if (G.gameTime - lastHit > 0.5) { hits++; lastHit = G.gameTime; flash = 1; Sfx.play('hit'); } return true; },
    die: (e) => { if (e.who === me) cause = myDeath = CAUSES[e.cause]; }, respawn: (e) => { if (e.who === me) myDeath = ''; } }, cfg.boost));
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
  acc += d * cfg.speed / 100 * Slow.tick(d); advance();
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
  if (m.t === 'hi') foeName = Board.clean(m.name); else if (m.t === 'ping') Net.send({ t: 'pong', s: +m.s || 0 }); else if (m.t === 'pong') { rtts.push(Math.max(0, performance.now() - m.s)); if (rtts.length > 9) rtts.shift(); }
  else if (m.t === 'start' && !Net.host) begin(m); else if (m.t === 'again' && Net.host && state !== 'play') hostStart(!!m.same);
}
const say = (s) => { $('netMsg').textContent = s; };
Net.on.status = (s) => { say(s === 'wait' ? 'Warte auf deinen Partner \u2026' : 'Verbinde \u2026'); $('room').hidden = s !== 'wait'; $('roomCode').textContent = Net.code; };
Net.on.open = () => { rtts = []; foeName = ''; Net.send({ t: 'hi', name: Board.name }); for (let i = 0; i < 5; i++) setTimeout(() => Net.up && Net.send({ t: 'ping', s: performance.now() }), i * 120); $('room').hidden = true; $('lobby').hidden = true; $('leave').hidden = false;
  say(Net.host ? 'Verbunden! Stell Boss und Tempo ein, dann klick ins Feld.' : 'Verbunden! Dein Partner stellt ein und startet.'); state = 'ready'; G = E = null; };
Net.on.msg = netMsg;
Net.on.close = (t) => { say(t || ''); $('room').hidden = true; $('lobby').hidden = false; $('leave').hidden = true; if (isOnline()) { state = 'ready'; G = E = null; dead = t; } };
$('mk').onclick = () => { if (!needName()) Net.create(); };
$('join').onclick = () => { if (needName()) return; const c = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, ''); if (c.length !== 6) { say('Der Code hat 6 Zeichen.'); return; } Net.join(c); };
$('leave').onclick = () => { Net.leave(); Net.on.close(''); };
$('copy').onclick = async () => { const l = location.href.split('#')[0] + '#raum=' + Net.code; try { await navigator.clipboard.writeText(l); say('Link kopiert. Schick ihn deinem Partner.'); } catch (e) { say('Kopieren ging nicht. Schick einfach den Code.'); } };
function over() {
  state = 'over'; const r = (E || G).result();
  World.back = 0; if (!assisted) place10 = Board.add(boardId(runBoost), startK, r.score, Math.round(r.time), E ? foeName : '', runDay);
  if (!training()) Stats.run(r.time, r.players[me].perfects); Stats.render($('stats')); $('replay').disabled = !Rec.ready; $('share').hidden = !daily();
  if (place10 === 1) Sfx.play('record'); if (!assisted && World.on) report([boardId(runBoost), startK, r.score, Math.round(r.time), E ? foeName : '', runDay, daily() ? Ghost.text() : null]); board();
}
const fmt = (s) => 'Boss ' + (Math.floor(s / 1000) + 1) + ' \u00b7 ' + Math.floor((s % 1000) / 10) + ' %';
function board() { const m = mode(), k = daily() ? 1 : +$('boss').value, bo = boostOn(), n = ['Solo', 'Duo mit Bot', 'Duo online', 'Tageslauf' + (World.show ? '' : ' ' + dayText(today())), 'Laser-Training'][m - 1];
  $('boardFor').textContent = n + (daily() ? '' : ' \u00b7 Start bei Boss ' + k + (bo ? ' \u00b7 mit PERFECT-Boost' : ' \u00b7 echte Regeln')); $('who').hidden = !World.on; for (const b of document.querySelectorAll('[data-who]')) b.setAttribute('aria-pressed', (b.dataset.who === 'all') === World.show);
  if (World.show) World.render($('lb'), boardId(bo), k); else { World.stop(); Board.render($('lb'), boardId(bo), k, place10); $('boardMsg').textContent = 'Die besten 10 auf diesem Ger\u00e4t. Z\u00e4hlt nur bei 100 % Tempo und ohne Unsterblich.'; } $('share').hidden = !(daily() && Board.list(4, 1).length);
  $('nav').hidden = !World.show; $('span').textContent = World.show ? World.span(m) : ''; $('older').disabled = World.first(m); $('newer').disabled = World.back === 0; World.winner($('winner'), boardId(bo), k);
  $('ghostRow').hidden = !(daily() && World.on); if (daily() && World.on) Ghost.load(); }
function replay() { if (state !== 'over' || !Rec.start()) return; Fx.clear(); state = 'replay'; }
function place(e) { const r = cv.getBoundingClientRect(); mouse.x = Math.max(0, Math.min(FW, (e.clientX - r.left) * FW / r.width)); mouse.y = Math.max(0, Math.min(FH, (e.clientY - r.top) * FH / r.height)); }
addEventListener('pointermove', place);
cv.addEventListener('pointerdown', (e) => { place(e); if (state !== 'play') start(false); });
addEventListener('keydown', (e) => { if ($('nameDlg').open) { if (e.code === 'Enter') { e.preventDefault(); $('nameOk').click(); } return; }
  if (e.target.type === 'text') { if (e.code === 'Enter') { if (e.target.id === 'code') $('join').click(); else e.target.blur(); } return; } if (e.code === 'KeyM') { $('ton').checked = !$('ton').checked; Sfx.on = $('ton').checked; return; } if (isOnline() && state === 'play') { if (e.code === 'Space') e.preventDefault(); return; } if (e.code === 'Space') { e.preventDefault(); start(false); } else if (e.code === 'KeyR') start(true); else if (e.code === 'KeyW') replay(); else if (e.code === 'KeyP' && G) { if (state === 'play') state = 'pause'; else if (state === 'pause') state = 'play'; } });
$('new').onclick = () => start(false); $('same').onclick = () => start(true);
for (const el of document.querySelectorAll('select,input,button')) el.addEventListener('change', () => el.blur());
for (const el of document.querySelectorAll('button')) el.addEventListener('click', () => el.blur());
$('speed').oninput = () => { $('speedV').textContent = $('speed').value + ' %'; };
$('mode').addEventListener('change', () => { $('partner').hidden = $('mode').value !== '2'; $('net').hidden = !isOnline(); $('sets').hidden = daily(); $('dayInfo').hidden = !daily(); $('laserInfo').hidden = !laserOnly(); if (!isOnline() && (Net.up || Net.code)) { Net.leave(); Net.on.close(''); } E = null; G = null; me = 0; dead = ''; state = 'ready'; place10 = 0; World.back = 0; board(); });
$('boss').addEventListener('change', () => { place10 = 0; board(); if (isOnline()) return; if (state !== 'play') { state = 'ready'; G = null; } else start(false); });
function step() {
  if (tempo() < 100) assisted = true;
  let bx = 0, by = 0;
  if (duo) { const q = G.P[1], every = +$('skill').value; if (q.alive && (!bt || G.steps % every === 0)) bt = plan2(G, 1); if (!bt || !q.alive) bt = [q.x, q.y];
    const dx = bt[0] - q.x, dy = bt[1] - q.y, L = Math.sqrt(dx * dx + dy * dy), f = L > K.vmax * DT ? K.vmax * DT / L : 1; bx = q.x + dx * f; by = q.y + dy * f; }
  G.step([mouse.x, bx], [mouse.y, by]);
  if (G.state === 'over') { after(); over(); return; }
  if (again) { again += DT; if (again > 2.2) start(false); return; }
  after();
}
function after() {
  Rec.take(); if (daily()) Ghost.rec(); if (G.phase === B.FIGHT) { fight++; if (G.zoneIn & (1 << me)) inZ++; }
  if ($('tip').checked && G.P[me].alive) { if (G.steps % 6 === 0) { const t = plan2(G, me), p = G.P[me], a = [t[0] - p.x, t[1] - p.y]; tip = tip ? [tip[0] * 0.5 + a[0] * 0.5, tip[1] * 0.5 + a[1] * 0.5] : a; } } else tip = null;
}
function frame(now) { requestAnimationFrame(frame); const d = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now;
  if (Net.up && now - lastPing > 2000) { lastPing = now; Net.send({ t: 'ping', s: performance.now() }); }
  if (state === 'play' && E) tickOnline(d);
  else if (state === 'play') { acc += d * tempo() / 100 * Slow.tick(d); while (acc >= DT && state === 'play') { step(); acc -= DT; } }
  if (state === 'replay') { const real = G, f = Rec.frame(d); if (f) { G = f; try { draw(d * 0.3); } finally { G = real; } } else { state = 'over'; draw(d); } } else draw(d); }
{ const m = /raum=([A-Za-z0-9]{6})/.exec(location.hash); if (m) { $('mode').value = '3'; $('mode').dispatchEvent(new Event('change')); $('code').value = m[1].toUpperCase(); say('Klick auf Beitreten, um dich zu verbinden.'); } }
const showMode = () => { for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', b.dataset.mode === $('mode').value); };
for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { if ($('mode').value === b.dataset.mode) return; $('mode').value = b.dataset.mode; $('mode').dispatchEvent(new Event('change')); });
$('mode').addEventListener('change', showMode); showMode();
for (const ev of ['pointerdown', 'keydown']) addEventListener(ev, () => Sfx.wake(), true);
$('ton').checked = Sfx.on; $('vol').value = Math.round(Sfx.vol * 100); $('ton').addEventListener('change', () => { Sfx.on = $('ton').checked; }); $('vol').oninput = () => { Sfx.vol = $('vol').value / 100; }; $('vol').addEventListener('change', () => Sfx.play('perfect'));
$('boost').addEventListener('change', () => { place10 = 0; board(); }); $('replay').onclick = replay; $('older').onclick = () => { if (!World.first(mode())) World.back++; board(); }; $('newer').onclick = () => { World.back--; board(); }; for (const b of document.querySelectorAll('[data-who]')) b.addEventListener('click', () => { World.show = b.dataset.who === 'all'; board(); });
if (World.on) $('nameInfo').textContent = 'Der Name geh\u00f6rt dann nur dir und steht \u00f6ffentlich im Leaderboard. Nimm einen Spitznamen, nicht deinen echten Namen.';
$('share').onclick = async () => { const e = Board.list(4, 1)[0]; if (!e) return; const s = 'Boss Run \u00b7 Tageslauf ' + dayText(today()) + '\n' + e.n + ': ' + fmt(e.s) + ' in ' + e.sec + ' s\nSchaffst du mehr? https://wantedlevel.news'; let ok = true; try { await navigator.clipboard.writeText(s); } catch (x) { ok = false; } $('shareT').textContent = ok ? 'Kopiert' : 'Ging nicht'; $('share').classList.toggle('ok', ok); setTimeout(() => { $('shareT').textContent = 'Ergebnis teilen'; $('share').classList.remove('ok'); }, 1800); };
$('nameOk').onclick = saveName; $('nameCh').onclick = () => openName(false); showName();
$('codeShow').onclick = async () => { if (!$('codeOut').hidden) { $('codeOut').hidden = true; return; } let ok = Me.mine; if (!ok) try { ok = await World.claim(Board.name, Me.code); if (ok) Me.mine = Board.name; else { openName(true); return; } } catch (e) { /* unten */ } $('codeVal').textContent = ok ? Me.code.slice(0, 5) + '-' + Me.code.slice(5) : 'Gerade nicht erreichbar'; $('codeOut').hidden = false; };
try { $('ghost').checked = localStorage.getItem('br-ghost') !== '0'; } catch (e) { /* an */ } $('ghost').addEventListener('change', () => { try { localStorage.setItem('br-ghost', $('ghost').checked ? '1' : '0'); } catch (e) { /* egal */ } });
try { $('fx').checked = localStorage.getItem('br-fx') !== '0'; } catch (e) { /* an */ } $('fx').addEventListener('change', () => { try { localStorage.setItem('br-fx', $('fx').checked ? '1' : '0'); } catch (e) { /* egal */ } });
addEventListener('resize', fit); new ResizeObserver(fit).observe(cv); fit(); board(); Stats.render($('stats')); needName();
requestAnimationFrame((t) => { last = t; frame(t); });
