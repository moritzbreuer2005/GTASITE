// IQMAXXING – BOSS RUN: Team-Modus im Freunde-Raum (2–4 Spieler) und Solo-Modus (1 Spieler, Knopf BOSS RUN), Spielkern.
// Seit 21.12.2026, EARLY BETA. SOLO = dieselbe Welt mit n = 1: eigene Zahlen nur an Stelle 1 von TEAM_HP und ZONE_R, die
// Werte für 2–4 Spieler sind unverändert (darum keine neue BOSS_VERSION). Allein heißt: immer gejagt, tot = Run vorbei.
// Läuft wie sim.js im Browser (index.html) und auf dem Server (worker.js prüft damit Team-Runs).
// Braucht sim.js DAVOR (nimmt von dort sin/cos/atan2, Schrittlänge, Feldgröße).
//
// DAS SPIEL: Alle weichen nur aus – den Kugeln des Bosses UND die ganze Zeit roten Kugeln vom Rand wie im Hauptspiel.
// Ein leuchtender TREFFERKREIS springt durchs Feld: Wer drinsteht, zieht dem Boss Leben
// ab (je mehr Spieler drin, desto schneller). Knappe Ausweicher (PERFECT) machen Extra-Schaden. Den Boss berühren = tot.
// ROLLEN: Der Boss jagt einen MARKIERTEN Spieler (roter Zielring) mit gezielten Salven; die Markierung wandert alle paar
// Sekunden zum nächsten (1 s vorher angekündigt). Die anderen machen im Trefferkreis Schaden.
// TOD: Wer stirbt, bleibt tot, bis der Boss fällt – dann kommen ALLE Toten zurück (seine Ansage 21.12.: kein Wiederbeleben
// im Kampf, "einer kann carrien"). Alle tot = Run vorbei. Endlos: jeder Boss zufällig gebaut, jeder schwerer.
//
// DETERMINISTISCH nach denselben Regeln wie sim.js: feste Schritte (1/120 s), Zufall nur aus eigenem Generator,
// sin/cos/atan2 aus sim.js, kein Math.pow/exp/log/hypot/sin (die dürfen je Browser in der letzten Stelle abweichen).
// VERZÖGERTE WELT wie DUO in sim.js: Die Welt (Trefferkreis-Schaden, Markierung, Zielen, Perfect-Schaden) sieht die Spieler
// nur so, wie sie vor dly Schritten waren. Darum steuert jeder seinen eigenen Punkt OHNE Verzögerung: Die Welt von jetzt
// steht fest, sobald die Eingaben aller anderen bis jetzt-dly da sind. Die Seite rechnet zwei Welten: die genaue (alle
// Spieler, wartet auf die Eingaben aller) und die Anzeige (start({ view: eigener Platz, src: genaue.ring }): nur der eigene
// Punkt, läuft bis zu dly Schritte vor). Beide Welten sind Kugel für Kugel gleich; eingereicht wird aus der genauen.
// Was die Welt verändert, darf NIE vom Jetzt-Stand eines Spielers abhängen (sonst laufen die Welten auseinander):
// Kugeln fliegen durch Spieler hindurch, ein Tod ändert die Welt erst über den verzögerten Stand.
//
// 🔴 WER HIER REGELN, ZAHLEN ODER DIE REIHENFOLGE DES ZUFALLS ÄNDERT, BRAUCHT EINE NEUE BOSS_VERSION
// und muss die alte Fassung für alte Replays behalten. Reine Darstellung gehört in index.html.
(function (root) {
'use strict';
const IQ = root.IQSim;
if (!IQ) throw new Error('boss.js braucht sim.js davor');

const BOSS_VERSION = 1;
const VERSIONS = Object.freeze([1]);
const STEP = IQ.STEP, Q = IQ.Q, AW = IQ.AW, AH = IQ.AH;
const SPS = 120; // Schritte je Sekunde
const { sin, cos, atan2 } = IQ.math;
const TAU = Math.PI * 2;

/* ═══════════════════════════════════════════════════════════════════════
   EINSTELLUNGEN – hier wird die Schwierigkeit gedreht (alles an einem Ort).
   Feld = 660 × 540. D = Boss-Nummer − 1 (Boss 1 → D = 0).
   ═══════════════════════════════════════════════════════════════════════ */
const CONFIG = {
  MIN_PLAYERS: 1, MAX_PLAYERS: 4,
  HITBOX: 5,                 // Trefferradius eines Spielers (wie im Hauptspiel)
  PERFECT_DIST: 10,          // Rand-zu-Rand-Abstand für PERFECT (wie im Hauptspiel)
  PERFECT_GAP: 0.15,         // s: frühestens so oft ein Perfect je Spieler
  BALL_R: 11,                // Kugelradius

  // ── Ablauf je Boss ─────────────────────────────────────────────
  INTRO: 2.0,                // s: Boss erscheint mit Namen, greift noch nicht an, Berühren harmlos
  OUTRO: 1.8,                // s: nach dem Tod eines Bosses (Explosion, alle Toten sind wieder da), dann kommt der nächste

  // ── Leben & Schaden ────────────────────────────────────────────
  HP_BASE: 100,              // Leben von Boss 1 bei 2 Spielern
  HP_GROW: 1.10,             // jeder Boss hat × 1,10 Leben
  TEAM_HP: [0, 0.5, 0.85, 1.8, 2.7], // Faktor je Teamgröße (Index = Spieler): mehr Leute im Kreis, mehr Leben
  ZONE_DPS: 3.6,             // Schaden je Sekunde je Spieler im Trefferkreis
  PERFECT_DMG: 0.012,        // Schaden je Perfect: Anteil der vollen Boss-Leben (1,2 %)

  // ── Trefferkreis ───────────────────────────────────────────────
  ZONE_R: [0, 62, 62, 66, 70], // Radius je Teamgröße
  ZONE_EVERY: 7.0,           // s zwischen zwei Sprüngen …
  ZONE_JITTER: 1.0,          // … ± so viel Zufall
  ZONE_WARN: 1.3,            // s Ankündigung (Geister-Kreis am neuen Ort)
  ZONE_FLY: 0.35,            // s Flug zum neuen Ort (in der Zeit kein Schaden)
  ZONE_MIN_JUMP: 150,        // so weit springt er mindestens
  ZONE_BOSS_GAP: 28,         // Mindestabstand Kreis-Rand zu Boss-Rand

  // ── Markierung (der Gejagte) ───────────────────────────────────
  MARK_TIME: 7.0,            // s, die ein Spieler gejagt wird
  MARK_WARN: 1.0,            // s Ankündigung beim nächsten

  // ── Schwierigkeit je Boss ──────────────────────────────────────
  SPEED:   { start: 130, per: 12,    max: 300 },  // Grundtempo der Kugeln (px/s)
  DENSITY: { start: 0.7, per: 0.09,  max: 2.2 },  // Kugelmenge ×
  GAP:     { start: 1.7, per: -0.11, min: 0.35 }, // s Pause zwischen zwei Angriffen einer Spur
  LANES: [3, 8],             // bis Boss 3 ein Angriff zugleich, bis Boss 8 zwei, danach drei
  ATTACKS_AT: [2, 6],        // Angriffsarten je Boss: bis Boss 2 zwei, bis Boss 6 drei, danach vier
  LASER_HALF: 7,             // halbe Laserbreite
  // ── Wut: Wer sich nur versteckt, gewinnt nicht ─────────────────
  // Lebt ein Boss länger als ENRAGE_AT Sekunden Kampf (× HP_GROW je Boss, wie seine Leben), wird er wütend: eine
  // Angriffs-Spur mehr, halbe Pausen, und seine Kugeln werden jede Sekunde schneller. So endet auch ein Run, in dem der
  // letzte Überlebende nur in der Ecke wartet.
  ENRAGE_AT: 60,
  ENRAGE_RAMP: 0.02,         // je Sekunde Wut: Kugeltempo + 2 % …
  ENRAGE_MAX: 1.8,           // … höchstens × 1,8
  ENRAGE_GAP: 0.5,           // Pausen × 0,5

  // ── Rote Kugeln wie im Hauptspiel (seine Ansage 21.12.: "die ganze Zeit … unsere roten Balls … sonst zu einfach") ──
  // Fliegen vom Rand quer übers Feld auf einen lebenden Spieler zu (reihum), in Auftritt und Kampf. Fällt der Boss,
  // verschwinden sie mit seinen Kugeln (kurze Atempause, die Toten kommen sicher zurück). Menge je LEBENDEM Spieler:
  // Wer allein übrig ist und carryt, hat denselben Druck wie vorher – das Team insgesamt aber mehr Kugeln.
  // Stufe x = D (+ im Kampf je RED_GROW_T Sekunden eins mehr: wer trödelt, bekommt mehr).
  RED_R: 12,                 // Radius (wie im Hauptspiel)
  RED_RATE:  { start: 1.1, per: 0.15, max: 2.6 },  // Kugeln je Sekunde je lebendem Spieler
  RED_SPEED: { start: 210, per: 12,   max: 380 },  // px/s
  RED_CAP:   { start: 6,   per: 1.5,  max: 18 },   // höchstens so viele rote zugleich je lebendem Spieler
  RED_GROW_T: 30,
  RED_SAFE: 220,             // starten mindestens so weit von jedem lebenden Spieler
};
// Angriffe (Stufe 2: vier). VOLLEY hat jeder Boss: die Jagd auf den Markierten ist der Kern der Rollen.
const RING = 0, VOLLEY = 1, LASER = 2, SPIRAL = 3;
const ATTACK_NAMES = Object.freeze(['RING', 'VOLLEY', 'LASER', 'SPIRAL']);
const INTRO = 0, FIGHT = 1, OUTRO = 2;
const PRE = ['VOR', 'KRA', 'ZEN', 'MOR', 'AX', 'NYX', 'OB', 'TRI', 'VEX', 'GOR', 'SOL', 'KYR', 'DRA', 'ULM', 'QUA', 'PHA', 'HEX', 'RHO', 'ZY', 'XAL'];
const SUF = ['TEX', 'LOS', 'RAX', 'ION', 'ARA', 'UNE', 'OTH', 'IX', 'ERA', 'ON', 'ULL', 'AK', 'EON', 'IS'];

/* ── Rechnen, das überall exakt gleich ausgeht (wie sim.js) ─────────── */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}
function segSeg2(ax, ay, bx, by, cx, cy, dx, dy) { // kleinster Abstand² zweier Strecken AB und CD
  const ux = bx - ax, uy = by - ay, vx = dx - cx, vy = dy - cy, den = ux * vy - uy * vx;
  if (den !== 0) {
    const wx = cx - ax, wy = cy - ay, t = (wx * vy - wy * vx) / den, u = (wx * uy - wy * ux) / den;
    if (t >= 0 && t <= 1 && u >= 0 && u <= 1) return 0;
  }
  return Math.min(segDist2(ax, ay, cx, cy, dx, dy), segDist2(bx, by, cx, cy, dx, dy), segDist2(cx, cy, ax, ay, bx, by), segDist2(dx, dy, ax, ay, bx, by));
}
function makeRng() { // mulberry32 (wie sim.js)
  let s = 0;
  return {
    next() {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    set(v) { s = v | 0; },
  };
}
function mix3(a, b, c) { // Ganzzahl-Mischer (wie sim.js)
  let h = (a ^ Math.imul((b + 0x9E3779B9) | 0, 0x85EBCA6B)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7FEB352D);
  h = (h + Math.imul(c | 0, 0xC2B2AE35)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x846CA68B);
  return (h ^ (h >>> 16)) | 0;
}
const NOOP = () => {};

/* ── Boss bauen: alles aus dem Raum-Seed + Boss-Nummer (jeder Rechner baut denselben) ─── */
function genBoss(seed, k, np) {
  const C = CONFIG, G = makeRng();
  G.set(mix3(seed, 0x0B05, k));
  const g = () => G.next(), D = k - 1;
  let grow = 1;
  for (let i = 0; i < D; i++) grow *= C.HP_GROW;
  const hp = C.HP_BASE * grow * C.TEAM_HP[np];
  const name = PRE[(g() * PRE.length) | 0] + SUF[(g() * SUF.length) | 0] + '-' + (2 + ((g() * 98) | 0));
  const color = (g() * 8) | 0, shape = (g() * 4) | 0, r = 26 + ((g() * 14) | 0);
  const x = AW / 2 + (g() - 0.5) * 100, y = AH / 2 + (g() - 0.5) * 80;
  const pool = [RING, LASER, SPIRAL];
  for (let i = pool.length - 1; i > 0; i--) { const j = (g() * (i + 1)) | 0, t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
  const nA = k <= C.ATTACKS_AT[0] ? 2 : k <= C.ATTACKS_AT[1] ? 3 : 4;
  const atk = [VOLLEY].concat(pool.slice(0, nA - 1));
  const lanes = k > C.LANES[1] ? 3 : k > C.LANES[0] ? 2 : 1;
  const spd = Math.min(C.SPEED.max, C.SPEED.start + C.SPEED.per * D) * (0.94 + 0.12 * g());
  const dens = Math.min(C.DENSITY.max, C.DENSITY.start + C.DENSITY.per * D);
  const gap = Math.max(C.GAP.min, C.GAP.start + C.GAP.per * D);
  return { k, name, color, shape, r, x, y, hp, maxHp: hp, atk, lanes, spd, dens, gap, D, enrAt: C.ENRAGE_AT * grow };
}

/* ═══════════════════════════════════════════════════════════════════════
   Eine Boss-Run-Welt. hooks = Effekte für die Darstellung (der Server gibt keine):
     die({x,y,who}) · respawn({x,y,who}) · perfect({x,y,who}) · dmg({who,amt,x,y}) (Perfect-Schaden kommt an)
     bossIn({k,name}) · bossDown({x,y,k,name}) · mark({who,next}) · zone(phase) · attack({type,lane}) · sound(name)
   ═══════════════════════════════════════════════════════════════════════ */
function create(hooks) {
  const C = CONFIG;
  const H = Object.assign({ die: NOOP, respawn: NOOP, perfect: NOOP, dmg: NOOP, bossIn: NOOP, bossDown: NOOP, mark: NOOP,
    zone: NOOP, attack: NOOP, sound: NOOP, enrage: NOOP }, hooks || {});
  const R = makeRng();
  const rnd = () => R.next();

  const NB = 1400;
  const bullets = { items: new Array(NB), n: 0 };
  for (let i = 0; i < NB; i++) bullets.items[i] = { x: 0, y: 0, ox: 0, oy: 0, vx: 0, vy: 0, r: 11, kind: 0, nm: 0, dm: 0, g: [99, 99, 99, 99] };
  const mkP = (k) => ({ k, x: AW / 2, y: AH / 2, px: AW / 2, py: AH / 2, alive: false, left: false, lpr: -9999,
    perfects: 0, dmg: 0, deaths: 0, hunted: 0, respawns: 0, deathS: -1, deathX: 0, deathY: 0 });
  const P = [mkP(0), mkP(1), mkP(2), mkP(3)];
  const W = [0, 1, 2, 3].map(() => ({ x: AW / 2, y: AH / 2, alive: false }));
  // Verlauf der letzten 64 Schritte: je Spieler x, y, lebt (p) und je Schritt die Perfects (e: Spieler·16 + Art)
  const ring = { p: new Float64Array(64 * 12), e: Array.from({ length: 64 }, () => []) };
  let state = 'menu', np = 2, seed = 0, dly = 8, view = -1, src = null, steps = 0, gameTime = 0, endStep = -1;
  let boss = genBoss(0, 1, 2), phase = INTRO, phaseT = 0, killed = 0;
  const zone = { x: AW / 2, y: AH / 2, r: 54, ph: 0, t: 0, tx: 0, ty: 0, fx: 0, fy: 0, f: 0 }; // ph 0 steht · 1 Ankündigung · 2 fliegt
  let zoneIn = 0; // Bitmaske: wer gerade im Kreis steht (Welt-Sicht)
  let mark = -1, markNext = -1, markT = 0, rage = 1; // rage > 1: Boss ist wütend (Tempo-Faktor)
  let redAcc = 0, redTurn = 0; // rote Kugeln: angesammelte Würfe, wer als Nächster das Ziel ist
  const lanes = [0, 1, 2, 3].map(() => ({ t: 0, last: -1, a: null }));
  const attacks = [];

  /* ── Verzögerte Welt ─────────────────────────────────────────────── */
  function worldView() { // vor jedem Schritt: Welt-Sicht auf alle Spieler auffrischen, fällige Perfects anwenden
    const s0 = steps - dly, s = s0 > 0 ? s0 : 0, r = view < 0 ? ring : src, j = (s & 63) * 12;
    for (let k = 0; k < np; k++) {
      const w = W[k], was = w.alive;
      w.x = r.p[j + k * 3]; w.y = r.p[j + k * 3 + 1]; w.alive = r.p[j + k * 3 + 2] > 0;
      if (view >= 0 && k !== view && s0 >= 1 && was !== w.alive) (w.alive ? H.respawn : H.die)({ x: w.x, y: w.y, who: k });
    }
    if (s0 >= 1) for (const e of r.e[s & 63]) {
      const k = e >> 4;
      if ((e & 15) === 0 && phase === FIGHT && k < np) { // Perfect: Extra-Schaden
        const amt = C.PERFECT_DMG * boss.maxHp;
        boss.hp -= amt; P[k].dmg += amt;
        H.dmg({ who: k, amt, x: W[k].x, y: W[k].y });
      }
    }
  }
  function record() { // nach jedem Schritt (nur genaue Welt): Stand aller Spieler festhalten
    if (view >= 0) return;
    const j = (steps & 63) * 12;
    for (let k = 0; k < np; k++) { const p = P[k]; ring.p[j + k * 3] = p.x; ring.p[j + k * 3 + 1] = p.y; ring.p[j + k * 3 + 2] = p.alive ? 1 : 0; }
  }
  const here = (k) => view < 0 || k === view; // wird dieser Spieler in dieser Welt gerechnet?

  /* ── Trefferkreis ────────────────────────────────────────────────── */
  function pickZone(fresh) {
    const Z = zone, m = Z.r + 12;
    let x = AW / 2, y = AH / 2;
    for (let i = 0; i < 14; i++) {
      x = m + rnd() * (AW - 2 * m); y = m + rnd() * (AH - 2 * m);
      const bx = x - boss.x, by = y - boss.y, bd = boss.r + Z.r + C.ZONE_BOSS_GAP;
      if (bx * bx + by * by < bd * bd) continue;
      const jx = x - Z.x, jy = y - Z.y;
      if (!fresh && jx * jx + jy * jy < C.ZONE_MIN_JUMP * C.ZONE_MIN_JUMP) continue;
      break;
    }
    if (fresh) { Z.x = x; Z.y = y; Z.ph = 0; Z.t = C.ZONE_EVERY; } else { Z.tx = x; Z.ty = y; }
  }
  function zoneStep(active) {
    const Z = zone;
    zoneIn = 0;
    if (Z.ph === 2) {
      Z.f += STEP;
      if (Z.f >= C.ZONE_FLY) { Z.ph = 0; Z.x = Z.tx; Z.y = Z.ty; Z.t = C.ZONE_EVERY + (rnd() * 2 - 1) * C.ZONE_JITTER; H.zone(0); }
      else { const u = Z.f / C.ZONE_FLY, e = u * u * (3 - 2 * u); Z.x = Z.fx + (Z.tx - Z.fx) * e; Z.y = Z.fy + (Z.ty - Z.fy) * e; }
      return;
    }
    Z.t -= STEP;
    if (Z.ph === 0 && Z.t <= C.ZONE_WARN) { pickZone(false); Z.ph = 1; H.zone(1); }
    if (Z.ph === 1 && Z.t <= 0) { Z.ph = 2; Z.f = 0; Z.fx = Z.x; Z.fy = Z.y; H.zone(2); return; }
    if (!active) return;
    const r2 = Z.r * Z.r, d = C.ZONE_DPS * STEP;
    for (let k = 0; k < np; k++) {
      const w = W[k];
      if (!w.alive) continue;
      const dx = w.x - Z.x, dy = w.y - Z.y;
      if (dx * dx + dy * dy < r2) { boss.hp -= d; P[k].dmg += d; zoneIn |= 1 << k; }
    }
  }

  /* ── Markierung: wen der Boss jagt ───────────────────────────────── */
  function nextAlive(from) {
    for (let i = 1; i <= np; i++) { const k = (((from + i) % np) + np) % np; if (W[k].alive) return k; }
    return -1;
  }
  function markStep() {
    if (mark < 0 || !W[mark].alive) {
      const n = nextAlive(mark < 0 ? -1 : mark);
      if (n !== mark) { mark = n; markNext = -1; markT = C.MARK_TIME; H.mark({ who: mark, next: -1 }); }
      return;
    }
    markT -= STEP;
    if (phase === FIGHT) P[mark].hunted += STEP;
    if (markNext < 0 && markT <= C.MARK_WARN) { const n = nextAlive(mark); if (n !== mark && n >= 0) { markNext = n; H.mark({ who: mark, next: n }); } }
    if (markT <= 0) {
      const n = markNext >= 0 && W[markNext].alive ? markNext : nextAlive(mark);
      if (n >= 0) mark = n;
      markNext = -1; markT = C.MARK_TIME; H.mark({ who: mark, next: -1 });
    }
  }
  function aimAt(def) { // Winkel vom Boss zum Gejagten (Welt-Sicht)
    if (mark >= 0 && W[mark].alive) return atan2(W[mark].y - boss.y, W[mark].x - boss.x);
    return def;
  }

  /* ── Kugeln ──────────────────────────────────────────────────────── */
  function fire(ang, spd, r) {
    if (bullets.n >= NB) return;
    const b = bullets.items[bullets.n++], c = cos(ang), s = sin(ang), d = boss.r - 4;
    b.x = b.ox = boss.x + c * d; b.y = b.oy = boss.y + s * d; b.vx = c * spd; b.vy = s * spd; b.r = r || C.BALL_R;
    b.nm = 0; b.dm = 0; b.g[0] = b.g[1] = b.g[2] = b.g[3] = 99; b.kind = 0;
  }
  // Rote Kugeln (kind 1): vom Rand, weit weg von allen Lebenden, auf einen Lebenden gezielt (Welt-Sicht, wie sim.js spawnAimed)
  function redStep() {
    let alive = 0;
    for (let k = 0; k < np; k++) if (W[k].alive) alive++;
    if (!alive) return;
    const x = boss.D + (phase === FIGHT ? Math.min(phaseT, 120) / C.RED_GROW_T : 0);
    const lv = (v) => Math.min(v.max, v.start + v.per * x);
    redAcc += STEP * lv(C.RED_RATE) * alive;
    if (redAcc < 1) return;
    const cap = Math.round(lv(C.RED_CAP) * alive), it = bullets.items;
    let n = 0;
    for (let i = 0; i < bullets.n; i++) if (it[i].kind === 1) n++;
    while (redAcc >= 1) {
      redAcc -= 1;
      if (n >= cap || bullets.n >= NB) continue;
      let t = -1;
      for (let i = 0; i < np && t < 0; i++) { const k = (redTurn + i) % np; if (W[k].alive) t = k; }
      redTurn = (t + 1) % np;
      const m = C.RED_R + 2, S2 = C.RED_SAFE * C.RED_SAFE;
      let ex = 0, ey = 0;
      for (let tries = 0; tries < 8; tries++) {
        let r = rnd() * 2 * (AW + AH);
        if (r < AW) { ex = r; ey = -m; } else if ((r -= AW) < AH) { ex = AW + m; ey = r; } else if ((r -= AH) < AW) { ex = r; ey = AH + m; } else { ex = -m; ey = r - AW; }
        let far = true;
        for (let k = 0; k < np; k++) { if (!W[k].alive) continue; const dx = ex - W[k].x, dy = ey - W[k].y; if (dx * dx + dy * dy <= S2) far = false; }
        if (far) break;
      }
      const a = atan2(W[t].y - ey, W[t].x - ex) + (rnd() * 2 - 1) * 0.12, sp = lv(C.RED_SPEED) * (0.88 + 0.24 * rnd());
      const b = it[bullets.n++];
      b.x = b.ox = ex; b.y = b.oy = ey; b.vx = cos(a) * sp; b.vy = sin(a) * sp; b.r = C.RED_R;
      b.nm = 0; b.dm = 0; b.g[0] = b.g[1] = b.g[2] = b.g[3] = 99; b.kind = 1;
      n++;
    }
  }
  function dropBullet(i) { const j = --bullets.n, it = bullets.items, t = it[i]; it[i] = it[j]; it[j] = t; }

  /* ── Angriffe ────────────────────────────────────────────────────── */
  function startAttack(type, lane) {
    const B = boss, D = B.D, sp = B.spd * rage, a = { type, lane, t: 0, i: 0, done: false, on: false, ang: 0 };
    if (type === RING) {
      a.waves = 2 + (D >= 3 ? 1 : 0) + (D >= 8 ? 1 : 0); a.every = 0.4; a.cnt = Math.min(44, Math.round(14 * B.dens));
      a.off = rnd() * TAU; a.next = 0.3; a.spd = sp * 0.95;
    } else if (type === VOLLEY) {
      a.bursts = Math.min(6, 3 + ((D / 3) | 0)); a.fan = Math.min(7, 3 + 2 * ((D / 4) | 0)); a.spread = 0.2;
      a.every = 0.28; a.lock = 0.5; a.spd = sp * 1.25; a.ang = aimAt(rnd() * TAU);
    } else if (type === LASER) {
      const w = (0.7 + 0.06 * Math.min(D, 10)) * (rage < 1.4 ? rage : 1.4); // Drehtempo (rad/s)
      a.beams = Math.min(3, 1 + ((D / 4) | 0)); a.warn = Math.max(0.55, 1.0 - 0.03 * D); a.dir = rnd() < 0.5 ? -1 : 1;
      a.w = w * a.dir; a.fire = (1.1 + 0.4 * rnd() + 0.08 * Math.min(D, 10)) / w; // Schwenk: 1,1–1,5 rad, später länger
      a.ang = aimAt(rnd() * TAU) - a.dir * 0.5;
    } else { // SPIRAL
      a.arms = Math.min(5, 2 + ((D / 3) | 0)); a.dur = 2.4 + 0.4 * rnd(); a.every = Math.max(0.06, 0.11 / B.dens);
      a.spin = (1.4 + 0.8 * rnd()) * (rnd() < 0.5 ? -1 : 1); a.ang = rnd() * TAU; a.next = 0.2; a.spd = sp * 0.8;
    }
    attacks.push(a);
    H.attack({ type, lane });
    return a;
  }
  function attackStep(a) {
    a.t += STEP;
    if (a.type === RING) {
      while (a.i < a.waves && a.t >= a.next) {
        const off = a.off + (a.i % 2) * (Math.PI / a.cnt);
        for (let j = 0; j < a.cnt; j++) fire(off + (j * TAU) / a.cnt, a.spd);
        a.i++; a.next += a.every; H.sound('ring');
      }
      if (a.i >= a.waves) a.done = true;
    } else if (a.type === VOLLEY) {
      if (a.t < a.lock) { a.ang = aimAt(a.ang); return; }
      while (a.i < a.bursts && a.t >= a.lock + a.i * a.every) {
        a.ang = aimAt(a.ang);
        const h = (a.fan - 1) / 2;
        for (let j = 0; j < a.fan; j++) fire(a.ang + (j - h) * a.spread, a.spd, 9);
        a.i++; H.sound('volley');
      }
      if (a.i >= a.bursts) a.done = true;
    } else if (a.type === LASER) {
      if (a.t >= a.warn) { if (!a.on) { a.on = true; H.sound('laser'); } a.ang += a.w * STEP; }
      if (a.t >= a.warn + a.fire) a.done = true;
    } else {
      a.ang += a.spin * STEP;
      while (a.t >= a.next && a.t < a.dur) {
        for (let j = 0; j < a.arms; j++) fire(a.ang + (j * TAU) / a.arms, a.spd);
        a.next += a.every;
      }
      if (a.t >= a.dur) a.done = true;
    }
  }
  function lanesStep() {
    if (phaseT >= boss.enrAt) {
      if (rage === 1) H.enrage({ k: boss.k });
      rage = Math.min(C.ENRAGE_MAX, 1.000001 + C.ENRAGE_RAMP * (phaseT - boss.enrAt));
    }
    const nl = Math.min(4, boss.lanes + (rage > 1 ? 1 : 0)), gap = boss.gap * (rage > 1 ? C.ENRAGE_GAP : 1);
    for (let l = 0; l < nl; l++) {
      const L = lanes[l];
      if (L.a) { if (!L.a.done) continue; L.a = null; L.t = gap * (0.8 + 0.4 * rnd()); }
      L.t -= STEP;
      if (L.t > 0) continue;
      const busy = (t) => { for (let m = 0; m < nl; m++) if (m !== l && lanes[m].a && lanes[m].a.type === t) return true; return false; };
      let c = boss.atk.filter((t) => !busy(t) && t !== L.last);
      if (!c.length) c = boss.atk.filter((t) => !busy(t));
      if (!c.length) c = boss.atk;
      const t = c[(rnd() * c.length) | 0];
      L.last = t; L.a = startAttack(t, l);
    }
  }

  /* ── Boss-Ablauf ─────────────────────────────────────────────────── */
  function nextBoss() {
    boss = genBoss(seed, killed + 1, np);
    phase = INTRO; phaseT = 0; rage = 1;
    pickZone(true);
    H.bossIn({ k: boss.k, name: boss.name });
  }
  function bossDown() {
    boss.hp = 0; killed++; phase = OUTRO; phaseT = 0;
    bullets.n = 0; attacks.length = 0;
    for (const L of lanes) { L.a = null; L.last = -1; L.t = 0; }
    H.bossDown({ x: boss.x, y: boss.y, k: boss.k, name: boss.name });
    for (let k = 0; k < np; k++) { // ALLE Toten kommen zurück (wer gegangen ist, nicht)
      const p = P[k];
      if (!here(k) || p.alive || p.left) continue;
      p.alive = true; p.respawns++; p.px = p.x; p.py = p.y;
      H.respawn({ x: p.x, y: p.y, who: k });
    }
  }
  function world() {
    phaseT += STEP;
    if (phase === INTRO) {
      zoneStep(false); markStep(); redStep();
      if (phaseT >= C.INTRO) { phase = FIGHT; phaseT = 0; for (let l = 0; l < 4; l++) { lanes[l].a = null; lanes[l].last = -1; lanes[l].t = 0.5 + 1.3 * l; } }
    } else if (phase === FIGHT) {
      zoneStep(true); markStep(); lanesStep(); redStep();
    } else if (phaseT >= C.OUTRO) nextBoss();
    for (let i = 0; i < attacks.length; i++) { const a = attacks[i]; if (!a.done) attackStep(a); if (a.done) { attacks.splice(i, 1); i--; } }
    const it = bullets.items, m = 60;
    for (let i = 0; i < bullets.n; i++) {
      const b = it[i];
      b.ox = b.x; b.oy = b.y; b.x += b.vx * STEP; b.y += b.vy * STEP;
      if (b.x < -m || b.x > AW + m || b.y < -m || b.y > AH + m) {
        for (let k = 0; k < np; k++) if ((b.nm >> k) & 1 && !((b.dm >> k) & 1)) perfect(k); // knapp vorbei und raus: PERFECT
        dropBullet(i); i--;
      }
    }
    if (phase === FIGHT && boss.hp <= 0) bossDown();
  }

  /* ── Spieler: Treffer & Perfect (nur wer in dieser Welt gerechnet wird) ─ */
  function perfect(k) {
    const p = P[k];
    if (!here(k) || !p.alive || steps - p.lpr < C.PERFECT_GAP * SPS) return;
    p.lpr = steps; p.perfects++;
    H.perfect({ x: p.x, y: p.y, who: k });
    if (view < 0) ring.e[steps & 63].push(k * 16); // Schaden kommt dly Schritte später (Welt-Sicht)
  }
  function die(k, cause) { // cause: 0 Kugel · 1 Laser · 2 Boss berührt
    const p = P[k];
    p.alive = false; p.deaths++; p.deathS = steps; p.deathX = p.x; p.deathY = p.y;
    H.die({ x: p.x, y: p.y, who: k, cause });
  }
  function collide() {
    const it = bullets.items, Rh = C.HITBOX, PD = C.PERFECT_DIST;
    for (let k = 0; k < np; k++) {
      const p = P[k];
      if (!here(k) || !p.alive) continue;
      const bit = 1 << k, mv = Math.abs(p.x - p.px) + Math.abs(p.y - p.py);
      let hit = false, cause = 0;
      for (let i = 0; i < bullets.n && !hit; i++) {
        const b = it[i];
        const reach = b.r + Rh + PD + Math.abs(b.x - b.ox) + Math.abs(b.y - b.oy) + mv;
        const qx = b.x - p.x, qy = b.y - p.y;
        if (qx > reach || qx < -reach || qy > reach || qy < -reach) {
          if (b.nm & bit && !(b.dm & bit)) { b.dm |= bit; perfect(k); }
          continue;
        }
        // Abstand über den ganzen Schritt (Spieler-Weg relativ zur Kugel): kein Durchtunneln
        const gap = Math.sqrt(segDist2(0, 0, p.px - b.ox, p.py - b.oy, p.x - b.x, p.y - b.y)) - b.r - Rh;
        if (gap < 0) { hit = true; break; }
        if (b.dm & bit) continue;
        if (gap < PD) {
          b.nm |= bit;
          if (gap < b.g[k]) b.g[k] = gap;
          else if (gap > b.g[k] + 1.5) { b.dm |= bit; perfect(k); } // entfernt sich wieder
        } else if (b.nm & bit) { b.dm |= bit; perfect(k); }
      }
      if (!hit) for (const a of attacks) {
        if (a.type !== LASER || !a.on) continue;
        const lim = (C.LASER_HALF + Rh) * (C.LASER_HALF + Rh);
        for (let j = 0; j < a.beams && !hit; j++) {
          const an = a.ang + (j * TAU) / a.beams, ex = boss.x + cos(an) * 1000, ey = boss.y + sin(an) * 1000;
          if (segSeg2(p.px, p.py, p.x, p.y, boss.x, boss.y, ex, ey) < lim) { hit = true; cause = 1; }
        }
        if (hit) break;
      }
      if (!hit && phase === FIGHT) { const rr = boss.r + Rh; if (segDist2(boss.x, boss.y, p.px, p.py, p.x, p.y) < rr * rr) { hit = true; cause = 2; } }
      if (hit) die(k, cause);
    }
  }

  function result() {
    const prog = phase === FIGHT ? clamp(Math.floor((1 - boss.hp / boss.maxHp) * 1000), 0, 999) : 0;
    return {
      killed, boss: killed + 1, prog, score: killed * 1000 + prog, time: gameTime, steps,
      players: P.slice(0, np).map((p) => ({ dmg: Math.round(p.dmg * 10) / 10, perfects: p.perfects, deaths: p.deaths,
        hunted: Math.round(p.hunted * 10) / 10, respawns: p.respawns, left: p.left, alive: p.alive, s: p.deathS })),
    };
  }

  const sim = {
    get state() { return state; }, get steps() { return steps; }, get gameTime() { return gameTime; },
    get np() { return np; }, get dly() { return dly; }, get view() { return view; }, get endStep() { return endStep; },
    get boss() { return boss; }, get phase() { return phase; }, get phaseT() { return phaseT; }, get killed() { return killed; },
    get mark() { return mark; }, get markNext() { return markNext; }, get markT() { return markT; }, get zoneIn() { return zoneIn; },
    get rage() { return rage; },
    zone, bullets, attacks, P, W, ring, result,
    // o = { seed, n (Spieler 1–4), xs, ys (Startpositionen in Feld-Einheiten), dly, view, src }
    start(o) {
      np = clamp(o.n | 0, C.MIN_PLAYERS, C.MAX_PLAYERS); seed = o.seed | 0; dly = clamp(o.dly | 0, 1, 60);
      view = o.view === undefined || o.view === null ? -1 : o.view | 0; src = view >= 0 ? o.src : null;
      R.set(mix3(seed, 0x5EED, 1));
      state = 'play'; steps = 0; gameTime = 0; endStep = -1; killed = 0; zoneIn = 0; rage = 1; redAcc = 0; redTurn = 0;
      bullets.n = 0; attacks.length = 0;
      for (const L of lanes) { L.a = null; L.last = -1; L.t = 0; }
      for (let k = 0; k < 4; k++) {
        const p = P[k], nw = mkP(k);
        for (const f in nw) p[f] = nw[f];
        if (k < np) { p.x = p.px = clamp(+o.xs[k] || 0, 0, AW); p.y = p.py = clamp(+o.ys[k] || 0, 0, AH); p.alive = here(k); }
        else p.left = true;
      }
      if (view < 0) { for (const e of ring.e) e.length = 0; record(); } // Schritt 0 = Startpositionen
      worldView();
      zone.r = C.ZONE_R[np];
      boss = genBoss(seed, 1, np); phase = INTRO; phaseT = 0;
      pickZone(true);
      mark = (rnd() * np) | 0; markNext = -1; markT = C.MARK_TIME;
      H.bossIn({ k: 1, name: boss.name });
    },
    // Ein Schritt: xs/ys = Mausposition je Platz (Feld-Einheiten). Die Anzeige-Welt liest nur ihren eigenen Platz.
    step(xs, ys) {
      if (state !== 'play') return;
      steps++; gameTime = steps * STEP;
      if (view < 0) ring.e[steps & 63].length = 0;
      worldView();
      // Nur Lebende bewegen sich. Tote bleiben am Todesort liegen und kommen dort zurück (Kugeln sind dann weg): So braucht
      // die Welt die Eingaben eines Toten nicht, und ein Toter mit schlechtem Netz hält das Team nicht auf.
      for (let k = 0; k < np; k++) {
        const p = P[k];
        if (!here(k) || !p.alive) continue;
        p.px = p.x; p.py = p.y;
        p.x = clamp(+xs[k] || 0, 0, AW); p.y = clamp(+ys[k] || 0, 0, AH);
      }
      world();
      collide();
      if (view < 0) { // alle tot (oder gegangen): Run vorbei. Nur die genaue Welt entscheidet das.
        let any = false;
        for (let k = 0; k < np; k++) if (P[k].alive) any = true;
        if (!any) { state = 'over'; endStep = steps; }
      }
      record();
    },
    // Spieler hat das Spiel verlassen: Die Seite ruft das, wenn er lebt, seine Eingabe für den nächsten Schritt fehlt und
    // "left" vom Server da ist (das Replay: wenn seine Reihe zu Ende ist). Ab jetzt tot, kommt nie zurück. Nur genaue Welt.
    // Wer als Toter geht, kommt beim nächsten Boss-Tod noch einmal zurück und wird im Schritt danach hier gestrichen –
    // so hängt das Zurückkommen nie davon ab, wann die Nachricht "left" bei welchem Rechner ankommt.
    kill(k) { const p = P[k]; if (!p || p.left) return; p.left = true; if (p.alive) { p.alive = false; p.deathS = steps; p.deathX = p.x; p.deathY = p.y; } },
  };
  return sim;
}

// Team-Run nachspielen (Server-Prüfung, Replay). r = { v, seed, np, dl, n (Schritte + 1), s: [{ xs, ys, n }] je Platz }
// xs/ys in Achtel-Einheiten (wie aufgezeichnet). Endet eine Reihe früher (s[k].n < n), hat der Spieler das Spiel verlassen:
// ab dort tot, genau wie live. Gültig nur, wenn das Team im LETZTEN Schritt komplett tot ist.
function replay(r) {
  if (!r || r.v !== BOSS_VERSION || !Array.isArray(r.s)) return { ok: false, err: 'bad' };
  const np = r.np | 0;
  if (np < CONFIG.MIN_PLAYERS || np > CONFIG.MAX_PLAYERS || r.s.length !== np || !(r.n >= 2)) return { ok: false, err: 'bad' };
  const ns = r.s.map((s) => Math.min(s && s.n, r.n));
  if (ns.some((n) => !(n >= 1))) return { ok: false, err: 'bad' };
  const b = create();
  b.start({ seed: r.seed, n: np, dly: r.dl, xs: r.s.map((s) => s.xs[0] / Q), ys: r.s.map((s) => s.ys[0] / Q) });
  const xs = new Array(np), ys = new Array(np);
  for (let i = 1; i < r.n; i++) {
    for (let k = 0; k < np; k++) if (i >= ns[k] && b.P[k].alive) b.kill(k); // Eingabe fehlt, gebraucht wird sie nur von Lebenden
    for (let k = 0; k < np; k++) { const j = Math.min(i, ns[k] - 1); xs[k] = r.s[k].xs[j] / Q; ys[k] = r.s[k].ys[j] / Q; }
    b.step(xs, ys);
    if (b.state !== 'play') {
      if (i !== r.n - 1) return { ok: false, err: 'early', at: i };
      return Object.assign({ ok: true }, b.result());
    }
  }
  return Object.assign({ ok: false, err: 'alive' }, b.result());
}

const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) freeze(o[k]); } return o; };
freeze(CONFIG);
root.IQBoss = Object.freeze({ VERSION: BOSS_VERSION, VERSIONS, CONFIG, ATTACK_NAMES, RING, VOLLEY, LASER, SPIRAL, INTRO, FIGHT, OUTRO,
  create, replay, genBoss });
})(typeof globalThis !== 'undefined' ? globalThis : this);
