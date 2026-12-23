// IQMAXXING – Spielkern (Simulation), seit 17.12.2026 eine eigene Datei.
// Dieselbe Datei läuft im Browser (index.html, <script src="/sim.js">) und auf dem Server (worker.js prüft damit Replays).
//
// WARUM DETERMINISTISCH: Ein Run ist komplett beschrieben durch Modus + Zufallswerte (Seeds) + Mausposition je Schritt.
// Wer dieselben Eingaben in diese Datei steckt, bekommt auf jedem Rechner exakt denselben Run: gleiche Kugeln,
// gleicher Tod, gleiche Punkte. Darauf beruhen Replay ansehen, Teilen nach Discord und die Prüfung auf dem Server.
// Dafür gilt hier:
//   • feste Schritte: STEP = 1/120 s Echtzeit (die Seite rechnet so viele Schritte, wie Zeit vergangen ist)
//   • Zufall nur aus dem eigenen Generator (rng), nie Math.random
//   • sin/cos/atan2 selbst gerechnet (nur + − × ÷ und Wurzel): Math.sin & Co. dürfen sich je Browser in der letzten
//     Stelle unterscheiden, und schon das kann einen Run nach Minuten anders ausgehen lassen
//   • Mausposition auf 1/8 Feld-Einheit gerundet (genau das wird aufgezeichnet)
//
// 🔴 WER HIER ETWAS ÄNDERT, ÄNDERT DAS SPIEL – UND ALTE REPLAYS LAUFEN DANACH ANDERS AB.
// Jede Änderung an Regeln, Zahlen oder Reihenfolge der Zufallszahlen braucht eine neue VERSION und muss die alte
// Fassung für alte Replays behalten. Reine Darstellung (Farben, Effekte) gehört in index.html, nicht hierher.
(function (root) {
'use strict';

const VERSION = 4;
// Regel-Fassungen: 1 = bis 17.12.2026 (Treffer nur an der Endposition des Spielers je Schritt),
// 2 = ab 18.12.2026: auch der Weg des Spielers innerhalb eines Schritts zählt (kein Durchspringen von Kugeln).
// 3 = ab 20.12.2026: neuer Modus ZONE. NORMAL/HARD/DUAL rechnen in Fassung 3 exakt wie in Fassung 2 (geprüft);
// ZONE gibt es erst ab Fassung 3 (der Server nimmt ZONE-Runs mit v < 3 nicht an).
// 4 = ab 21.12.2026: DAILY (start({ daily: true }), Regeln von NORMAL). Jede Spawn-Entscheidung zieht ihren Zufall aus
// einem eigenen Strom (Tagesseed + Art + laufende Nummer), damit alle Spieler eines Tages dieselben Kugeln zur selben
// Zeit vom selben Ort bekommen – nur das Zielen folgt dem eigenen Punkt. Ohne daily rechnet Fassung 4 exakt wie 3.
// Ebenfalls ab Fassung 4: DUO (start({ duo: true, x2, y2, dly }), step(x, y, x2, y2)): zwei Spieler in derselben Welt,
// jeder stirbt für sich, die Runde läuft, bis beide tot sind. Eigene Funktionen (…Duo), der Solo-Weg bleibt unverändert.
// Die WELT (wohin gezielt wird, wo nichts spawnen darf, wann die Zeitlupe kommt) sieht die Spieler nur so, wie sie vor dly
// Schritten waren. Darum kann jeder seinen eigenen Punkt ohne Verzögerung steuern: Die Welt von jetzt steht schon fest, wenn
// die Eingaben des Partners bis jetzt-dly da sind. Die Seite rechnet zwei Welten: die genaue (beide Spieler, wartet auf den
// Partner) und die Anzeige (start({ view: eigener Platz, src: genaue.ring }): nur der eigene Punkt, läuft bis zu dly Schritte
// vor). Beide Welten sind Kugel für Kugel gleich; eingereicht wird aus der genauen.
// RANKED 1V1 (23.12.2026): start({ mode: 'dual', half: true, seed }) = nur die LINKE Hälfte von DUAL, ein Punkt, eigene Welt je Spieler.
// Kugeln wie bei DAILY aus eigenen Zufallsströmen: Beide Gegner bekommen dieselben Entscheidungen zur selben Zeit. Eigene Fassung
// DUEL_V (Suche und Match nehmen nur Seiten mit derselben); VERSION bleibt 4, alle anderen Modi rechnen unverändert.
// Alte Replays (v 1) laufen weiter mit Fassung 1, damit sie genau so ablaufen wie damals.
const VERSIONS = Object.freeze([1, 2, 3, 4]);
const DUEL_V = 1;       // Regel-Fassung von RANKED 1V1: bei jeder Änderung an halfUpdate / CONFIG.DUEL hochzählen
const STEP = 1 / 120;   // Sekunden Echtzeit je Schritt
const Q = 8;            // Mausposition in Achteln einer Feld-Einheit

/* ═══════════════════════════════════════════════════════════════════════
   EINSTELLUNGEN – Spielfeld, Schwierigkeit, Zeitlupe & Co. (unverändert aus index.html übernommen)
   Alle Größen in "Spielfeld-Einheiten" = Pixel: das Spielfenster ist ARENA_W × ARENA_H groß.
   ═══════════════════════════════════════════════════════════════════════ */
const CONFIG = {
  // ── Spielfeld & Größen ─────────────────────────────────────────
  // Maßstab wie Mouse Dash (Feld 550 × 450, Kugel-Radius 10), hier alles × 1,2
  ARENA_W: 660,              // Breite des Spielfelds
  ARENA_H: 540,              // Höhe des Spielfelds
  BALL_RADIUS: 12,           // Radius der gegnerischen Kugeln
  PLAYER_HITBOX: 5,          // Trefferradius des Spielers (= der weiße Punkt)

  // ── Schwierigkeit ──────────────────────────────────────────────
  // Alle LEVEL_SECONDS Sekunden geht es ein Level höher – ohne Ende.
  // Jeder Wert: { start = Level 1, proLevel = Änderung pro Level, grenze = weiter geht er nie }
  LEVEL_SECONDS: 12,
  BALL_SPEED:    { start: 210, proLevel: 18,   grenze: 420 },
  AIMED_PER_SEC: { start: 1.6, proLevel: 0.3,  grenze: 5 },   // gezielte Kugeln pro Sekunde
  MAX_BALLS:     { start: 14,  proLevel: 2,    grenze: 40 },  // Kugeln höchstens zugleich (ein Muster darf kurz drüber)
  PATTERN_PAUSE: { start: 2.6, proLevel: -0.2, grenze: 0.8 }, // Sekunden Pause zwischen zwei Mustern
  TWO_PATTERNS_LEVEL: 4,     // ab diesem Level laufen zwei Muster gleichzeitig (Kombinationen)
  THREE_PATTERNS_LEVEL: 7,   // ab diesem Level drei
  // Ab welchem Level ein Muster dazukommt (0 = nie). Ein neues Muster kommt direkt nach dem Level-Aufstieg.
  //   ring       Punkt erscheint nahe bei dir und platzt in einen Kugelring
  //   splitter   dicke Kugel fliegt auf dich zu und platzt vor dir in einen Fächer
  //   spiral     Punkt am Rand dreht sich und spuckt Kugeln
  //   feuerwerk  Kugel fliegt ins Feld und zerplatzt dort in einen Ring
  //   minen      2–3 Punkte platzen nacheinander in kleine Ringe
  //   kette      Kugel platzt in drei, jede davon gleich noch mal in zwei
  //   laser/wand große rote Balken quer übers Feld – für ein ruhiges Bild aus
  PATTERNS: { ring: 1, splitter: 1, spiral: 2, feuerwerk: 2, minen: 3, kette: 4, laser: 0, wand: 0 },
  WALL_GAP_START: 170,       // Lückenbreite der Wände am Anfang
  WALL_GAP_FULL: 90,         // ... bei voller Schwierigkeit
  LASER_WARN: 0.5,           // Sekunden, die ein Laser vor dem Feuern blinkt

  // ── Perfect Dodge ──────────────────────────────────────────────
  PERFECT_DIST: 10,          // Abstand Rand-zu-Rand, unter dem ein Vorbeiflug PERFECT ist

  // ── Zeitlupe ───────────────────────────────────────────────────
  SLOWMO_SCALE: 0.25,        // Spieltempo in der Zeitlupe (0.25 = 25 %)
  SLOWMO_DURATION: 0.4,      // Sekunden volle Zeitlupe
  SLOWMO_RECOVER: 0.3,       // Sekunden weiches Zurückblenden auf 100 %
  SLOWMO_COOLDOWN: 0.6,      // Pause in Sekunden, bevor die nächste Zeitlupe starten darf

  // ── Combo ──────────────────────────────────────────────────────
  COMBO_WINDOW: 3.0,         // Sekunden bis zum nächsten Perfect Dodge, sonst ist die Combo weg
  COMBO_TIER_1: 3,           // ab dieser Combo: stärkere Effekte
  COMBO_TIER_2: 5,           // ab dieser Combo: maximale Effekte

  // ── Punkte ─────────────────────────────────────────────────────
  // Punkte pro Sekunde = SCORE_PER_SECOND + SCORE_PLUS_PER_LEVEL × (Level − 1)  (Server: BASE in worker.js)
  SCORE_PER_SECOND: 12,
  SCORE_PLUS_PER_LEVEL: 3,
  SCORE_PER_PERFECT: 10,     // × Combo, höchstens × 5

  // ── Hard Mode ──────────────────────────────────────────────────
  HARD: {
    START_LEVEL: 5,          // startet direkt auf diesem Level (zwei Muster gleichzeitig)
    SPEED: 1.12,             // Kugeln × so schnell wie im normalen Modus
    MORE_BALLS: 6,           // so viele Kugeln mehr dürfen gleichzeitig im Feld sein
    START_BALLS: 8,          // so viele Kugeln fliegen schon beim Start
    EVENT_EVERY: 14,         // Sekunden zwischen zwei Spielchen
  },

  // ── Mirror/Dual Mode: Feld geteilt, du links, dein Spiegelbild rechts ─
  MIRROR: {
    LEVEL_SECONDS: 10,       // alle 10 Sekunden eine Stufe schwerer
    START: 0.55,             // Start: 55 % von Dichte und Tempo des NORMAL-Modus (je Hälfte)
    STEP: 0.08,              // + 8 Prozentpunkte pro Stufe → nach ca. 56 s volle NORMAL-Werte
  },

  // ── RANKED 1V1 (23.12.2026): eine Hälfte allein, ein Punkt. Werte wie MIRROR (Anteil der NORMAL-Werte) ─
  DUEL: {
    LEVEL_SECONDS: 8,        // alle 8 Sekunden eine Stufe schwerer
    START: 0.8,              // Start: 80 % von Dichte und Tempo des NORMAL-Modus, auf dem halben Feld
    STEP: 0.1,               // + 10 Prozentpunkte pro Stufe → nach 16 s volle NORMAL-Werte, danach weiter wie NORMAL
    MUL_LEVELS: 3,           // Warm-up-Multiplikator: je ganzem × so viele Stufen höher am Start (und × so schneller Anstieg)
  },

  // ── Ball-Spielchen: ab und zu für ein paar Sekunden andere Regeln ─
  EVENTS: { FROM_LEVEL: 2, EVERY: 24, DURATION: 6, bande: true, billard: true, kurve: true },

  // ── ZONE MODE (seit 20.12.2026 live; entworfen in tools/zone-lab): Käfig, du musst drin bleiben ─
  // Hier lässt sich alles drehen. Feld = 660 breit × 540 hoch. Werte mit {start, proLevel, grenze} wie oben.
  ZONE: {
    LEVEL_SECONDS: 12,                                     // alle 12 s ein Level schwerer
    RADIUS:     { start: 150, proLevel: -7,   grenze: 100 }, // Zonen-Radius: 150 = Kreis 300 breit (45 % vom Feld), schrumpft bis 100
    JUMP_EVERY: { start: 7.0, proLevel: -0.4, grenze: 4.5 }, // Sekunden zwischen zwei Sprüngen (±10 % Zufall)
    FIRST_JUMP: 6,           // erster Sprung nach so vielen Sekunden
    WARN: 1.2,               // Sekunden Ankündigung (Geister-Umriss + Countdown) vor dem Sprung
    MOVE: 0.3,               // Sekunden, die die Zone zum neuen Ort fliegt
    GRACE: 0.4,              // Gnadenfrist außerhalb der Zone, dann tot
    MIN_JUMP: 150,           // so weit springt die Zone mindestens (Mitte zu Mitte)
    MAX_JUMP: 250,           // ... und höchstens (war unbegrenzt bis ~400: nicht erreichbar)
    LAND_GRACE: 0.8,         // wer bei der Landung noch draußen ist, hat so lange Zeit (sonst gilt GRACE)
    CAGE_BOUNCES: 1,         // so oft prallt eine Kugel innen an der Wand ab, dann fliegt sie raus (war 3: zu hart)
    CAGE_CHANCE: 0.5,        // Zufall je Kugel beim Eintritt: so viele prallen ab, der Rest fliegt glatt durch (20.12.: "der Zufall entscheidet")
    BALL_SPEED:    { start: 185, proLevel: 15,   grenze: 360 },
    AIMED_PER_SEC: { start: 1.3, proLevel: 0.25, grenze: 4 },
    MAX_BALLS:     { start: 16,  proLevel: 2,    grenze: 36 },
    PATTERN_PAUSE: { start: 2.2, proLevel: -0.2, grenze: 0.7 },
    TWO_PATTERNS_LEVEL: 3,   // ab Level 3 zwei Muster gleichzeitig
    THREE_PATTERNS_LEVEL: 6, // ab Level 6 drei
    // Ab welchem Level ein Muster kommt (0 = nie):
    //   regen      Reihe paralleler Kugeln quer durch die Zone, mit einer Lücke
    //   salve      Fächer aus einer Ecke, genau auf die Zone gezielt
    //   implosion  Kugelring um die Zone schießt nach innen und pulsiert im Käfig
    //   splitter / spiral / kette wie im normalen Spiel
    PATTERNS: { regen: 1, salve: 1, implosion: 2, splitter: 2, spiral: 3, kette: 4 },
    SCORE_PER_JUMP: 50,      // Punkte je überlebtem Sprung
    // Fairness (19.12., "nicht leichter, aber machbarer"):
    PREMOVE: true,           // während 3 · 2 · 1 zählt das Ziel schon als sicher: man darf vorher rüber
    LAND_BREATHER: 0.8,      // Sekunden Luft nach der Landung, bevor das nächste Muster kommt
    SPAWN_GAP: 110,          // Kugeln starten mindestens so weit von der Zonenwand (kein Treffer aus dem Nichts)
    IMPLOSION_GAP: true,     // Implosionsring hat eine Lücke als Fluchtweg
  },
};

// Was sich je Combo-Stufe ändert. slow/dur multiplizieren SLOWMO_SCALE/SLOWMO_DURATION. text/zoom/ring = nur Darstellung.
const TIERS = [
  { slow: 1.0, dur: 1.0,  text: 1.0,  zoom: 0.03, ring: 45 },
  { slow: 0.7, dur: 1.25, text: 1.1,  zoom: 0.04, ring: 60 },
  { slow: 0.5, dur: 1.5,  text: 1.2,  zoom: 0.05, ring: 75 },
];
const EVENT_DEFS = [['bande', 'BOUNCE', 'Balls bounce off the walls'], ['billard', 'BILLIARDS', 'Balls bounce off each other'], ['kurve', 'CURVE', 'Balls fly in arcs']];
const EV_BANDE = 0, EV_BILLARD = 1, EV_KURVE = 2;

const TAU = Math.PI * 2, HP = Math.PI / 2;
const AW = CONFIG.ARENA_W, AH = CONFIG.ARENA_H, HW = AW / 2;
const LASER_HALF = 7, LASER_FIRE = 0.3, LASER_FADE = 0.15, WALL_HALF = 7, PERFECT_MIN_GAP = 0.15;
const COL_WHITE = 0, COL_RED = 1, COL_CYAN = 2; // Farben für Effekte (die Seite übersetzt sie)

/* ── Rechnen, das überall exakt gleich ausgeht ─────────────────────── */
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
function polySin(r) { const r2 = r * r; return r * (1 + r2 * (-1 / 6 + r2 * (1 / 120 + r2 * (-1 / 5040 + r2 * (1 / 362880 + r2 * (-1 / 39916800 + r2 * (1 / 6227020800 + r2 * (-1 / 1307674368000)))))))); }
function polyCos(r) { const r2 = r * r; return 1 + r2 * (-1 / 2 + r2 * (1 / 24 + r2 * (-1 / 720 + r2 * (1 / 40320 + r2 * (-1 / 3628800 + r2 * (1 / 479001600 + r2 * (-1 / 87178291200 + r2 * (1 / 20922789888000)))))))); }
function trig(x, off) { // x = k·π/2 + r mit |r| ≤ π/4
  const k = Math.round(x / HP), r = x - k * HP, q = (((k + off) % 4) + 4) % 4;
  return q === 0 ? polySin(r) : q === 1 ? polyCos(r) : q === 2 ? -polySin(r) : -polyCos(r);
}
const sin = (x) => trig(x, 0), cos = (x) => trig(x, 1);
function atan(x) {
  const neg = x < 0; if (neg) x = -x;
  const inv = x > 1; if (inv) x = 1 / x;
  x = x / (1 + Math.sqrt(1 + x * x)); x = x / (1 + Math.sqrt(1 + x * x)); // zweimal Winkel halbieren → |x| ≤ tan(π/16)
  const x2 = x * x;
  let s = 1 / 23;
  for (let n = 21; n >= 1; n -= 2) s = 1 / n - x2 * s;
  let r = 4 * x * s;
  if (inv) r = HP - r;
  return neg ? -r : r;
}
function atan2(y, x) {
  if (x > 0) return atan(y / x);
  if (x < 0) return y >= 0 ? atan(y / x) + Math.PI : atan(y / x) - Math.PI;
  return y > 0 ? HP : y < 0 ? -HP : 0;
}
const hypot = (x, y) => Math.sqrt(x * x + y * y);
function segDist2(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
  let t = l2 > 0 ? ((px - ax) * dx + (py - ay) * dy) / l2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = ax + t * dx - px, qy = ay + t * dy - py;
  return qx * qx + qy * qy;
}
// Zufall: mulberry32 – kleiner, schneller Generator mit 32 Bit Zustand, auf jedem Rechner gleich
function makeRng() {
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

// Ganzzahl-Mischer (nur Math.imul/Bitoperationen: auf jedem Rechner gleich) – für die Daily-Zufallsströme
function mix3(a, b, c) {
  let h = (a ^ Math.imul((b + 0x9E3779B9) | 0, 0x85EBCA6B)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x7FEB352D);
  h = (h + Math.imul(c | 0, 0xC2B2AE35)) | 0;
  h = Math.imul(h ^ (h >>> 15), 0x846CA68B);
  return (h ^ (h >>> 16)) | 0;
}

function makePool(size, make) {
  const items = new Array(size);
  for (let i = 0; i < size; i++) items[i] = make();
  return { items, n: 0, size };
}
function take(p) { return p.n < p.size ? p.items[p.n++] : null; }
function drop(p, i) { const j = --p.n, t = p.items[i]; p.items[i] = p.items[j]; p.items[j] = t; }

const NOOP = () => {};

/* ═══════════════════════════════════════════════════════════════════════
   Eine Simulation. hooks = Effekte für die Darstellung (der Server gibt keine):
     wave(x, y, maxR, life, col, w) · sound(name) · banner(text, sub, isLevel)
     perfect({ x, y, tier, combo }) · die({ x, y, side })
   ═══════════════════════════════════════════════════════════════════════ */
function create(hooks) {
  const H = Object.assign({ wave: NOOP, sound: NOOP, banner: NOOP, perfect: NOOP, die: NOOP, zone: NOOP }, hooks || {});
  const R = makeRng();
  const rnd = () => R.next();
  const rand = (a, b) => a + R.next() * (b - a);
  // DAILY (Fassung 4): eigener Zufallsstrom je Entscheidung. Arten: 0 gezielte Kugel (je Versuch) · 1 Muster · 2 Muster-Pause
  // · 3 Ereignis-Wahl · 4 Ereignis-Pause · 5 Split-Kugel platzt (je Kugel, Nummer aus dem Strom ihres Musters)
  let daily = false, dseed = 0;
  const dcnt = [0, 0, 0, 0, 0];
  const kr = (tag, n) => R.set(mix3(dseed, tag, n));
  const kn = (tag) => { if (daily) kr(tag, dcnt[tag]++); };

  const bullets  = makePool(1500, () => ({ x: 0, y: 0, vx: 0, vy: 0, r: 16, near: false, done: false, minGap: 0,
    fuse: 0, fuse0: 1, kind: 0, n: 0, spread: 0, sp2: 0, gen: 0, bn: 0, cv: 1, side: 0, cage: 0, kid: 0, n2: false, d2: false, g2: 0 })); // n2/d2/g2 = near/done/minGap für Spieler 2 (DUO) // fuse > 0 = Split-Kugel
  // cage (ZONE): 0 = noch nicht in der Zone · 1 = gefangen, prallt innen ab · 2 = freigelassen, fliegt raus
  const lasers   = makePool(12, () => ({ x: 0, y: 0, c: 1, s: 0, t: 0, phase: 0, armed: false, done: false, d2: false }));
  const walls    = makePool(4,  () => ({ axis: 0, pos: 0, dir: 1, speed: 0, gapC: 0, gapHalf: 0, near: false, done: false, n2: false, d2: false }));
  const emitters = makePool(4,  () => ({ x: 0, y: 0, nx: 0, ny: 0, t: 0, warn: 0, life: 0, every: 0, acc: 0, ang: 0, spin: 0, arms: 2, speed: 0, side: 0 }));
  const rings    = makePool(12, () => ({ x: 0, y: 0, t: 0, warn: 0, n: 0, speed: 0, phase: 0, off: 0, double: false, side: 0 }));

  let state = 'menu'; // menu | play | dead
  let hard = false, mirror = false, zone = false, god = false;
  let half = false, mul = 1; // RANKED 1V1: nur die linke Hälfte · mul = Schwierigkeit im Warm-up (im Match immer 1)
  // ZONE: phase 0 = steht · 1 = Ankündigung (Ziel tx/ty steht fest) · 2 = fliegt von fx/fy nach tx/ty
  const zn = { x: AW / 2, y: AH / 2, r: 150, fx: 0, fy: 0, tx: 0, ty: 0, phase: 0, t: 0, clock: 0, next: 0, out: 0, jumps: 0, death: false };
  const zimp = { on: false, t: 0, warn: 0.7, n: 0, off: 0, R0: 0, speed: 0, gap: -1 }; // Implosion in Vorbereitung
  let hitSide = 0, realTime = 0, gameTime = 0, timeScale = 1, hitstop = 0, steps = 0;
  let score = 0, combo = 0, comboTimer = 0, maxCombo = 0, perfects = 0, lastPerfectReal = -9;
  let deathX = 0, deathY = 0, bannerT = 9, godHits = 0;
  const flags = { noSpawn: false };
  let sweep = VERSION >= 2; // Fassung 2: Weg des Spielers zählt (start({ v }) wählt die Fassung)
  const player = { x: AW / 2, y: AH / 2, px: AW / 2, py: AH / 2, alive: true };
  // DUO: zwei Spieler. Je Spieler eigene Punkte, Combo, Perfects, Tod, Zonen-Frist. Gezielt wird abwechselnd (tgt).
  const mkP = () => ({ x: AW / 2, y: AH / 2, px: AW / 2, py: AH / 2, alive: true, score: 0, combo: 0, comboTimer: 0, maxCombo: 0,
    perfects: 0, lpr: -9, zout: 0, zdeath: false, deathX: 0, deathY: 0, deathT: 0, deathS: 0, side: 0, left: false });
  const P = [mkP(), mkP()];
  let duo = false, aimTurn = 0, tgt = 0;
  // DUO-Welt: W = die Spieler, wie die Welt sie sieht (Stand vor dly Schritten). ring = Verlauf der letzten 64 Schritte:
  // je Schritt x, y, lebt für beide (p) und die Perfects (e: Stufe·2 + Stufensprung), die die Zeitlupe auslösen.
  // view ≥ 0: Anzeige-Welt, rechnet nur diesen Spieler und liest den Verlauf der genauen Welt (src).
  let dly = 8, view = -1, src = null;
  const W = [{ x: AW / 2, y: AH / 2, alive: true }, { x: AW / 2, y: AH / 2, alive: true }];
  const ring = { p: new Float64Array(64 * 6), e: Array.from({ length: 64 }, () => []) };
  function duoWorld() { // vor jedem Schritt: Welt-Sicht auf die Spieler auffrischen, fällige Zeitlupen auslösen
    const s0 = steps - dly, s = s0 > 0 ? s0 : 0, r = view < 0 ? ring : src, j = (s & 63) * 6;
    W[0].x = r.p[j]; W[0].y = r.p[j + 1]; W[0].alive = r.p[j + 2] > 0;
    W[1].x = r.p[j + 3]; W[1].y = r.p[j + 4]; W[1].alive = r.p[j + 5] > 0;
    if (s0 >= 1 && state === 'play') for (const e of r.e[s & 63]) if ((slow.phase === 0 && slow.cooldown <= 0) || e & 1) startSlowmo(e >> 1);
  }
  function duoRecord() { // nach jedem Schritt (genaue Welt): Stand beider Spieler festhalten
    if (view >= 0) return;
    const j = (steps & 63) * 6;
    ring.p[j] = P[0].x; ring.p[j + 1] = P[0].y; ring.p[j + 2] = P[0].alive ? 1 : 0;
    ring.p[j + 3] = P[1].x; ring.p[j + 4] = P[1].y; ring.p[j + 5] = P[1].alive ? 1 : 0;
  }
  let zoneSide = 0, ZX0 = 0, ZX1 = AW, TX = 0, TY = 0;
  function setZone(side) {
    zoneSide = side; ZX0 = side === 2 ? HW : 0; ZX1 = side === 1 ? HW : AW;
    const T = duo ? W[tgt] : player; // DUO: Ziel ist der Spieler, der gerade "dran" ist (Welt-Sicht)
    TX = side === 2 ? T.x + HW : T.x; TY = T.y;
  }
  const sideCol = (side) => (side === 2 ? COL_CYAN : COL_RED);
  const slow = { phase: 0, t: 0, minScale: 1, hold: 0, cooldown: 0, tier: 0 };
  const director = { aimAcc: 0, patT: 1.5, last: -1, fresh: -1, level: 1, busy: [0, 0, 0] };
  const ev = { kind: -1, end: 0, next: 0, last: -1 };
  const mz = [{ aimAcc: 0, patT: 1.0, last: -1, busy: 0 }, { aimAcc: 0, patT: 2.2, last: -1, busy: 0 }];
  const PICK = new Array(8);
  function banner(text, sub, isLevel) { bannerT = 0; H.banner(text, sub, isLevel); }

  function levelNow() {
    if (half) return 1 + (mul > 1 ? (mul - 1) * CONFIG.DUEL.MUL_LEVELS : 0) + (gameTime * mul) / CONFIG.DUEL.LEVEL_SECONDS;
    if (mirror) return 1 + gameTime / CONFIG.MIRROR.LEVEL_SECONDS;
    if (zone) return 1 + gameTime / CONFIG.ZONE.LEVEL_SECONDS;
    return 1 + gameTime / CONFIG.LEVEL_SECONDS + (hard ? CONFIG.HARD.START_LEVEL - 1 : 0);
  }
  function lv(p, L) { const v = p.start + p.proLevel * (L - 1); return p.proLevel >= 0 ? Math.min(v, p.grenze) : Math.max(v, p.grenze); }
  function setPlayerD(p, x, y) { // DUO: wie setPlayer, für einen der beiden Spieler
    if (!(x === x) || !(y === y)) return;
    p.x = mirror ? clamp(x, CONFIG.PLAYER_HITBOX + 1, HW - CONFIG.PLAYER_HITBOX - 1) : clamp(x, 0, AW);
    p.y = clamp(y, 0, AH);
  }
  function duoTarget() { // DUO: nächste Kugel/Muster zielt abwechselnd auf beide (Tote zählen nicht)
    if (!duo) return;
    aimTurn++;
    const k = aimTurn & 1;
    tgt = W[k].alive ? k : 1 - k;
    setZone(zoneSide);
  }
  function setPlayer(x, y) { // gleiche Grenzen wie früher pointerToArena
    if (!(x === x) || !(y === y)) return; // NaN: Position bleibt
    player.x = mirror ? clamp(x, CONFIG.PLAYER_HITBOX + 1, HW - CONFIG.PLAYER_HITBOX - 1) : clamp(x, 0, AW);
    player.y = clamp(y, 0, AH);
  }

  /* ── Spawner ─────────────────────────────────────────────────────── */
  function addBullet(x, y, vx, vy) {
    const b = take(bullets);
    if (!b) return null;
    b.x = x; b.y = y; b.vx = vx; b.vy = vy; b.r = CONFIG.BALL_RADIUS;
    b.near = false; b.done = false; b.minGap = 1e9; b.fuse = 0; b.kind = 0; b.gen = 0;
    b.side = zoneSide; b.bn = 0; // Abpraller-Zähler
    // Kurven-Richtung. DAILY: aus dem Startpunkt statt aus dem Zufall (Kugeln aus Ringen/Spiralen entstehen später,
    // dann wäre der Zufall schon von anderen, spielerabhängigen Würfen verbraucht)
    b.cv = daily ? ((((x * 8) | 0) ^ ((y * 8) | 0)) & 1 ? 1 : -1) : rnd() < 0.5 ? -1 : 1;
    b.cage = 0; b.n2 = false; b.d2 = false; b.g2 = 1e9;
    return b;
  }
  const EP = { x: 0, y: 0, nx: 0, ny: 0 }; // Randpunkt + Normale nach innen
  function edgePoint(margin) {
    if (zoneSide) { // Mirror: oben, unten oder äußere Seite der eigenen Hälfte – nie an der Mittellinie
      const r0 = rnd() * (2 * HW + AH);
      if (r0 < HW) { EP.x = ZX0 + r0; EP.y = -margin; EP.nx = 0; EP.ny = 1; return; }
      if (r0 < 2 * HW) { EP.x = ZX0 + r0 - HW; EP.y = AH + margin; EP.nx = 0; EP.ny = -1; return; }
      EP.y = r0 - 2 * HW;
      if (zoneSide === 1) { EP.x = -margin; EP.nx = 1; } else { EP.x = AW + margin; EP.nx = -1; }
      EP.ny = 0; return;
    }
    let r = rnd() * 2 * (AW + AH);
    if (r < AW) { EP.x = r; EP.y = -margin; EP.nx = 0; EP.ny = 1; return; }
    r -= AW;
    if (r < AH) { EP.x = AW + margin; EP.y = r; EP.nx = -1; EP.ny = 0; return; }
    r -= AH;
    if (r < AW) { EP.x = r; EP.y = AH + margin; EP.nx = 0; EP.ny = -1; return; }
    r -= AW;
    EP.x = -margin; EP.y = r; EP.nx = 1; EP.ny = 0;
  }
  function farFromPlayer(x, y, d) {
    if (duo) { // DUO: weit weg von BEIDEN lebenden Spielern (Welt-Sicht)
      for (let k = 0; k < 2; k++) {
        const p = W[k]; if (!p.alive) continue;
        const dx = x - (zoneSide === 2 ? p.x + HW : p.x), dy = y - p.y;
        if (dx * dx + dy * dy <= d * d) return false;
      }
      return true;
    }
    const dx = x - TX, dy = y - TY; return dx * dx + dy * dy > d * d;
  }
  function edgeFarFromPlayer(margin, d) { let t = 0; do { edgePoint(margin); t++; } while (t < 8 && !farFromPlayer(EP.x, EP.y, d)); }

  function spawnAimed(d, bs, randomTarget) {
    edgeFarFromPlayer(CONFIG.BALL_RADIUS + 2, 240);
    const tx = randomTarget ? rand(ZX0 + (ZX1 - ZX0) * 0.15, ZX0 + (ZX1 - ZX0) * 0.85) : TX;
    const ty = randomTarget ? rand(AH * 0.15, AH * 0.85) : TY;
    const base = atan2(ty - EP.y, tx - EP.x);
    const sp = bs * rand(0.88, 1.12);
    const a = base + rand(-0.12, 0.12);
    addBullet(EP.x, EP.y, cos(a) * sp, sin(a) * sp);
  }
  // Split-Kugel: kind 1 = Fächer nach vorn · 2 = Ring rundum · 3 = Kette (platzt in Fächer-Split-Kugeln)
  function addShell(x, y, vx, vy, fuse, kind, n, spread, sp2, gen) {
    const b = addBullet(x, y, vx, vy);
    if (!b) return;
    b.fuse = b.fuse0 = Math.max(0.05, fuse); b.kind = kind; b.n = n; b.spread = spread; b.sp2 = sp2; b.gen = gen;
    b.r = CONFIG.BALL_RADIUS * (gen > 0 ? 1.15 : 1.35);
    b.kid = daily ? (R.next() * 4294967296) | 0 : 0; // DAILY: eigener Strom fürs Platzen
  }
  function splitShell(b) {
    const zs = zoneSide; zoneSide = b.side; // Kinder bleiben in derselben Hälfte
    if (daily) kr(5, b.kid);
    const n = b.n, sp = b.sp2, base = atan2(b.vy, b.vx), off = rnd() * TAU;
    for (let k = 0; k < n; k++) {
      const a = b.kind === 2 ? off + (k * TAU) / n : n === 1 ? base : base - b.spread + (2 * b.spread * k) / (n - 1);
      const c = cos(a), s = sin(a);
      if (b.kind === 3) addShell(b.x + c * 4, b.y + s * 4, c * sp, s * sp, 0.45, 1, 2, 0.3, sp * 1.15, 1);
      else addBullet(b.x + c * 4, b.y + s * 4, c * sp, s * sp);
    }
    zoneSide = zs;
    H.wave(b.x, b.y, b.r * 2.2, 0.25, sideCol(b.side), 1.5);
    H.sound('pop');
  }
  function spawnRing(d, bs, lvl) {
    if (rings.n >= rings.size - 3) return 0;
    let x = 0, y = 0, tries = 0;
    const m = CONFIG.BALL_RADIUS + 20;
    do {
      const a = rnd() * TAU, r = rand(170, 300);
      x = TX + cos(a) * r; y = TY + sin(a) * r; tries++;
    } while (tries < 10 && (x < ZX0 + m || x > ZX1 - m || y < m || y > AH - m));
    x = clamp(x, ZX0 + m, ZX1 - m); y = clamp(y, m, AH - m);
    if (!farFromPlayer(x, y, 140)) return 0;
    const g = take(rings);
    if (!g) return 0;
    g.x = x; g.y = y; g.t = 0; g.warn = 0.55; g.phase = 0; g.side = zoneSide;
    g.n = 8 + Math.min(lvl - 1, 6);
    g.speed = bs * 0.56; g.off = rnd() * TAU; g.double = false;
    return g.warn + 0.6;
  }
  function fireRing(g, off) {
    const zs = zoneSide; zoneSide = g.side;
    for (let k = 0; k < g.n; k++) {
      const a = off + (k * TAU) / g.n, c = cos(a), s = sin(a);
      addBullet(g.x + c * 4, g.y + s * 4, c * g.speed, s * g.speed);
    }
    zoneSide = zs;
    H.sound('pop');
  }
  function spawnSplitter(d, bs, lvl) {
    edgeFarFromPlayer(CONFIG.BALL_RADIUS * 1.35 + 2, 300);
    const dx = TX - EP.x, dy = TY - EP.y, dist = hypot(dx, dy);
    const a = atan2(dy, dx) + rand(-0.06, 0.06), sp = bs * 0.7;
    const n = lvl >= 5 ? 5 : lvl >= 3 ? 4 : 3;
    const fuse = clamp((dist - rand(150, 200)) / sp, 0.45, 2.5); // platzt ca. 150–200 vor dir
    addShell(EP.x, EP.y, cos(a) * sp, sin(a) * sp, fuse, 1, n, 0.2 * (n - 1), bs * 0.95, 0);
    return fuse + 0.6;
  }
  function spawnFirework(d, bs, lvl) {
    const m = 70;
    let tx = 0, ty = 0, tries = 0;
    do { tx = rand(ZX0 + m, ZX1 - m); ty = rand(m, AH - m); tries++; } while (tries < 12 && !farFromPlayer(tx, ty, 190));
    if (!farFromPlayer(tx, ty, 150)) return 0;
    edgeFarFromPlayer(CONFIG.BALL_RADIUS * 1.35 + 2, 220);
    const dx = tx - EP.x, dy = ty - EP.y, dist = hypot(dx, dy), sp = bs * 0.85;
    const fuse = Math.max(0.4, dist / sp);
    addShell(EP.x, EP.y, (dx / dist) * sp, (dy / dist) * sp, fuse, 2, 8 + Math.min(lvl - 1, 6), 0, bs * 0.55, 0);
    return fuse + 0.6;
  }
  function spawnChain(d, bs, lvl) {
    edgeFarFromPlayer(CONFIG.BALL_RADIUS * 1.35 + 2, 340);
    const dx = TX - EP.x, dy = TY - EP.y, dist = hypot(dx, dy);
    const a = atan2(dy, dx) + rand(-0.06, 0.06), sp = bs * 0.65;
    const fuse = clamp((dist - rand(240, 290)) / sp, 0.4, 2.5);
    addShell(EP.x, EP.y, cos(a) * sp, sin(a) * sp, fuse, 3, 3, 0.5, bs * 0.7, 0);
    return fuse + 0.45 + 0.6;
  }
  function spawnMines(d, bs, lvl) {
    const count = lvl >= 6 ? 3 : 2, m = 60;
    let last = 0, placed = 0;
    for (let k = 0; k < count; k++) {
      let x = 0, y = 0, ok = false;
      for (let t = 0; t < 14 && !ok; t++) {
        x = rand(ZX0 + m, ZX1 - m); y = rand(m, AH - m);
        ok = farFromPlayer(x, y, 170);
        for (let j = rings.n - placed; ok && j < rings.n; j++) {
          const o = rings.items[j], ex = o.x - x, ey = o.y - y;
          if (ex * ex + ey * ey < 140 * 140) ok = false;
        }
      }
      if (!ok) continue;
      const g = take(rings);
      if (!g) break;
      g.x = x; g.y = y; g.t = 0; g.warn = 0.75 + placed * 0.4; g.phase = 0; g.side = zoneSide;
      g.n = 6; g.speed = bs * 0.55; g.off = rnd() * TAU; g.double = false;
      last = g.warn; placed++;
    }
    return placed ? last + 0.6 : 0;
  }
  function spawnSpiral(d, bs, lvl) {
    if (emitters.n >= emitters.size) return 0;
    let tries = 0;
    do {
      edgePoint(0);
      if (EP.ny !== 0) EP.x = clamp(EP.x, ZX0 + (ZX1 - ZX0) * 0.15, ZX0 + (ZX1 - ZX0) * 0.85); else EP.y = clamp(EP.y, AH * 0.15, AH * 0.85);
      tries++;
    } while (tries < 6 && !farFromPlayer(EP.x, EP.y, 220));
    const e = take(emitters);
    if (!e) return 0;
    const dd = Math.min(d, 1.5);
    e.x = EP.x; e.y = EP.y; e.nx = EP.nx; e.ny = EP.ny; e.side = zoneSide;
    e.t = 0; e.warn = 0.6; e.life = 0.9 + 0.3 * dd;
    e.every = Math.max(0.1, 0.15 - 0.008 * (lvl - 1)); e.acc = 0;
    e.ang = rnd() * TAU; e.spin = (rnd() < 0.5 ? -1 : 1) * (1.6 + 0.9 * dd);
    e.arms = lvl >= 6 ? 3 : 2;
    e.speed = bs * 0.68;
    return e.warn + e.life + 0.3;
  }
  function addLaser(x, y, ang) {
    const L = take(lasers);
    if (!L) return;
    L.x = x; L.y = y; L.c = cos(ang); L.s = sin(ang);
    L.t = 0; L.phase = 0; L.armed = false; L.done = false; L.d2 = false;
  }
  function spawnLaser(d, bs, lvl) {
    const aimed = rnd() < 0.75, T = duo ? W[tgt] : player;
    const ax = aimed ? T.x + rand(-20, 20) : rand(AW * 0.15, AW * 0.85);
    const ay = aimed ? T.y + rand(-20, 20) : rand(AH * 0.15, AH * 0.85);
    addLaser(ax, ay, rnd() * Math.PI);
    return CONFIG.LASER_WARN + LASER_FIRE + LASER_FADE + 0.3;
  }
  function spawnWall(d, bs, lvl) {
    if (walls.n >= 1) return 0;
    const w = take(walls);
    if (!w) return 0;
    w.axis = rnd() < 0.5 ? 0 : 1; // 0 = senkrechte Wand, fährt waagerecht
    const len = w.axis === 0 ? AH : AW, span = w.axis === 0 ? AW : AH;
    w.gapHalf = Math.max(24, lerp(CONFIG.WALL_GAP_START, CONFIG.WALL_GAP_FULL, Math.min(d, 1.3)) / 2);
    w.gapC = rand(w.gapHalf + 20, Math.max(w.gapHalf + 21, len - w.gapHalf - 20));
    w.dir = rnd() < 0.5 ? 1 : -1;
    w.pos = w.dir > 0 ? -WALL_HALF : span + WALL_HALF;
    w.speed = bs * 0.62 * rand(0.9, 1.1);
    w.near = false; w.done = false; w.n2 = false; w.d2 = false;
    return (span + 2 * WALL_HALF) / w.speed + 0.3;
  }
  const PATTERN_DEFS = [
    ['ring', spawnRing], ['splitter', spawnSplitter], ['spiral', spawnSpiral], ['feuerwerk', spawnFirework],
    ['minen', spawnMines], ['kette', spawnChain], ['laser', spawnLaser], ['wand', spawnWall],
  ];
  function unlockLevel(k) { return CONFIG.PATTERNS[PATTERN_DEFS[k][0]] || 0; }
  function spawnPattern(d, bs, lvl) {
    let k = director.fresh; // gerade freigeschaltet → kommt als Nächstes
    director.fresh = -1;
    if (k < 0) {
      let cnt = 0;
      for (let i = 0; i < PATTERN_DEFS.length; i++) {
        const u = unlockLevel(i);
        if (u > 0 && u <= lvl && i !== director.last) PICK[cnt++] = i;
      }
      if (cnt) k = PICK[(rnd() * cnt) | 0];
      else if (director.last >= 0 && unlockLevel(director.last) > 0) k = director.last;
      else return 0;
    }
    director.last = k;
    return PATTERN_DEFS[k][1](d, bs, lvl) || 0;
  }
  function levelUp(lvl) {
    director.level = lvl;
    banner('LEVEL ' + lvl, '', true);
    H.sound('level');
    for (let i = 0; i < PATTERN_DEFS.length; i++) {
      if (unlockLevel(i) === lvl) { director.fresh = i; director.patT = Math.min(director.patT, 0.6); break; }
    }
  }
  function nextEventIn() { kn(4); return (hard ? CONFIG.HARD.EVENT_EVERY : CONFIG.EVENTS.EVERY) * rand(0.85, 1.15); }
  function eventUpdate(lvl) {
    const E = CONFIG.EVENTS;
    if (ev.kind >= 0) {
      if (gameTime >= ev.end) { ev.kind = -1; ev.next = gameTime + nextEventIn(); }
      return;
    }
    if (gameTime < ev.next || lvl < E.FROM_LEVEL || bannerT < 1.7) return;
    let cnt = 0;
    for (let i = 0; i < EVENT_DEFS.length; i++) if (E[EVENT_DEFS[i][0]] && i !== ev.last) PICK[cnt++] = i;
    if (!cnt) { ev.next = gameTime + nextEventIn(); return; }
    kn(3);
    const k = PICK[(rnd() * cnt) | 0];
    ev.kind = k; ev.last = k; ev.end = gameTime + E.DURATION;
    banner(EVENT_DEFS[k][1], EVENT_DEFS[k][2], false);
    H.sound('level');
  }
  function directorUpdate(dt) {
    if (flags.noSpawn) return; // nur Test (?debug)
    setZone(0);
    const L = levelNow(), lvl = Math.floor(L), d = (L - 1) / 4;
    if (lvl > director.level) levelUp(lvl);
    eventUpdate(lvl);
    const bs = lv(CONFIG.BALL_SPEED, L) * (hard ? CONFIG.HARD.SPEED : 1);
    const cap = lv(CONFIG.MAX_BALLS, L) + (hard ? CONFIG.HARD.MORE_BALLS : 0);
    director.aimAcc += dt * lv(CONFIG.AIMED_PER_SEC, L);
    while (director.aimAcc >= 1) {
      director.aimAcc -= 1;
      kn(0); // DAILY: jeder Versuch zählt, auch wenn das Feld gerade voll ist
      duoTarget();
      if (bullets.n < cap) spawnAimed(d, bs, false);
    }
    const allowed = lvl >= CONFIG.THREE_PATTERNS_LEVEL ? 3 : lvl >= CONFIG.TWO_PATTERNS_LEVEL ? 2 : 1;
    let active = 0, free = 0;
    for (let i = 0; i < 3; i++) { if (director.busy[i] > gameTime) active++; else free = i; }
    if (active >= allowed) return;
    director.patT -= dt;
    if (director.patT <= 0 && bullets.n <= cap - 6) {
      kn(1); duoTarget();
      const dur = spawnPattern(d, bs, lvl);
      if (dur > 0) director.busy[free] = gameTime + dur;
      kn(2);
      director.patT = lv(CONFIG.PATTERN_PAUSE, L) * rand(0.85, 1.15);
    }
  }
  function mirrorFactor(L) { const M = CONFIG.MIRROR; return Math.min(M.START + M.STEP * (L - 1), 1); }
  function pickMirrorPattern(lvl, last, other) { // nie Laser/Wand, möglichst anders als die andere Hälfte
    for (let pass = 0; pass < 2; pass++) {
      let cnt = 0;
      for (let i = 0; i < PATTERN_DEFS.length; i++) {
        const u = unlockLevel(i), key = PATTERN_DEFS[i][0];
        if (u > 0 && u <= lvl && key !== 'laser' && key !== 'wand' && i !== last && (pass || i !== other)) PICK[cnt++] = i;
      }
      if (cnt) return PICK[(rnd() * cnt) | 0];
    }
    return -1;
  }
  function mirrorUpdate(dt) {
    if (flags.noSpawn) return; // nur Test (?debug)
    const M = CONFIG.MIRROR, L = levelNow(), lvl = Math.floor(L);
    if (lvl > director.level) levelUp(lvl);
    const f = mirrorFactor(L), Lb = 1 + Math.max(0, L - (1 + (1 - M.START) / M.STEP));
    const bs = lv(CONFIG.BALL_SPEED, Lb) * f;
    const cap = Math.max(4, Math.round(lv(CONFIG.MAX_BALLS, Lb) * f));
    const rate = lv(CONFIG.AIMED_PER_SEC, Lb) * f, pause = lv(CONFIG.PATTERN_PAUSE, Lb) / f;
    const plvl = Math.floor(Lb), d = (Lb - 1) / 4;
    let nL = 0, nR = 0;
    for (let i = 0; i < bullets.n; i++) { if (bullets.items[i].side === 2) nR++; else nL++; }
    for (let k = 0; k < 2; k++) {
      const z = mz[k], n = k ? nR : nL;
      setZone(k + 1);
      z.aimAcc += dt * rate;
      while (z.aimAcc >= 1) { z.aimAcc -= 1; duoTarget(); if (n < cap) spawnAimed(d, bs, false); }
      if (z.busy > gameTime) continue;
      z.patT -= dt;
      if (z.patT <= 0 && n <= cap - 3) {
        const p = pickMirrorPattern(lvl, z.last, mz[1 - k].last);
        duoTarget();
        if (p >= 0) { z.last = p; const dur = PATTERN_DEFS[p][1](d, bs, plvl); if (dur > 0) z.busy = gameTime + dur; }
        z.patT = pause * rand(0.85, 1.15);
      }
    }
    setZone(0);
  }
  function halfUpdate(dt) { // RANKED 1V1: wie eine Hälfte von mirrorUpdate; kn() = eigener Zufall je Entscheidung (beide Gegner gleich)
    if (flags.noSpawn) return; // nur Test (?debug)
    const M = CONFIG.DUEL, L = levelNow(), lvl = Math.floor(L), z = mz[0];
    if (lvl > director.level) levelUp(lvl);
    const f = Math.min(M.START + M.STEP * (L - 1), 1), Lb = 1 + Math.max(0, L - (1 + (1 - M.START) / M.STEP));
    const bs = lv(CONFIG.BALL_SPEED, Lb) * f, cap = Math.max(4, Math.round(lv(CONFIG.MAX_BALLS, Lb) * f));
    const rate = lv(CONFIG.AIMED_PER_SEC, Lb) * f, pause = lv(CONFIG.PATTERN_PAUSE, Lb) / f, d = (Lb - 1) / 4;
    setZone(1);
    z.aimAcc += dt * rate;
    while (z.aimAcc >= 1) { z.aimAcc -= 1; kn(0); if (bullets.n < cap) spawnAimed(d, bs, false); }
    if (z.busy <= gameTime) {
      z.patT -= dt;
      if (z.patT <= 0 && bullets.n <= cap - 3) {
        kn(1);
        const p = pickMirrorPattern(lvl, z.last, -1);
        if (p >= 0) { z.last = p; const dur = PATTERN_DEFS[p][1](d, bs, Math.floor(Lb)); if (dur > 0) z.busy = gameTime + dur; }
        kn(2);
        z.patT = pause * rand(0.85, 1.15);
      }
    }
    setZone(0);
  }
  function menuDirector(dt) { // Startbildschirm: ein paar ruhige Kugeln, ohne Kollision
    setZone(0);
    director.aimAcc += dt * 1.2;
    while (director.aimAcc >= 1) { director.aimAcc -= 1; spawnAimed(0, CONFIG.BALL_SPEED.start * 0.7, true); }
  }

  /* ── ZONE MODE: Käfig, Sprünge, eigene Muster ────────────────────── */
  const ZM = 12; // Abstand der Zone zum Feldrand
  function zoneClampPos() { zn.x = clamp(zn.x, zn.r + ZM, AW - zn.r - ZM); zn.y = clamp(zn.y, zn.r + ZM, AH - zn.r - ZM); }
  function zoneReset(x, y, menu) {
    const Z = CONFIG.ZONE;
    zn.r = lv(Z.RADIUS, 1); zn.x = x; zn.y = y; zoneClampPos();
    zn.phase = 0; zn.t = 0; zn.clock = 0; zn.next = menu ? 2.5 : Z.FIRST_JUMP; zn.out = 0; zn.jumps = 0; zn.death = false;
    zimp.on = false;
  }
  function zonePickTarget() {
    const m = zn.r + ZM;
    const lo = CONFIG.ZONE.MIN_JUMP, hi = CONFIG.ZONE.MAX_JUMP;
    let bx = zn.x, by = zn.y, bs = 1e9;
    for (let i = 0; i < 24; i++) { // Ziel mit Abstand zwischen MIN_JUMP und MAX_JUMP (sonst so nah dran wie möglich)
      const x = rand(m, AW - m), y = rand(m, AH - m), d = hypot(x - zn.x, y - zn.y);
      const miss = d < lo ? lo - d : d > hi ? d - hi : 0;
      if (miss < bs) { bs = miss; bx = x; by = y; }
      if (miss === 0) break;
    }
    zn.tx = bx; zn.ty = by;
  }
  function zoneStep(dt, playing) {
    const Z = CONFIG.ZONE, L = playing ? levelNow() : 1;
    zn.r = lv(Z.RADIUS, L);
    zn.clock += dt; zn.t += dt;
    if (zn.phase === 0) {
      zoneClampPos();
      if (zn.clock >= zn.next) { zonePickTarget(); zn.phase = 1; zn.t = 0; H.zone('warn', zn.tx, zn.ty); }
    } else if (zn.phase === 1) {
      zoneClampPos();
      if (zn.t >= Z.WARN) {
        zn.phase = 2; zn.t = 0; zn.fx = zn.x; zn.fy = zn.y;
        for (let i = 0; i < bullets.n; i++) if (bullets.items[i].cage === 1) bullets.items[i].cage = 2; // Käfig auf: alle raus
        H.zone('jump', zn.x, zn.y);
      }
    } else {
      const k = Math.min(1, zn.t / Z.MOVE), e = 1 - (1 - k) * (1 - k) * (1 - k);
      zn.x = lerp(zn.fx, zn.tx, e); zn.y = lerp(zn.fy, zn.ty, e);
      if (k >= 1) {
        zn.phase = 0; zn.t = 0; zn.jumps++;
        zn.next = zn.clock + lv(Z.JUMP_EVERY, L) * rand(0.9, 1.1);
        if (playing && duo) { // DUO: je lebendem Spieler
          director.patT = Z.LAND_BREATHER;
          for (const p of P) if (p.alive) {
            p.score += Z.SCORE_PER_JUMP;
            const lx = p.x - zn.x, ly = p.y - zn.y;
            if (lx * lx + ly * ly > zn.r * zn.r) p.zout = Math.min(p.zout, Z.GRACE - Z.LAND_GRACE);
          }
        } else if (playing) { score += Z.SCORE_PER_JUMP; director.patT = Z.LAND_BREATHER; } // kurz Luft holen, dann Ansturm
        if (playing && !duo) { // noch nicht drüben? Dann gilt LAND_GRACE statt GRACE
          const lx = player.x - zn.x, ly = player.y - zn.y;
          if (lx * lx + ly * ly > zn.r * zn.r) zn.out = Math.min(zn.out, Z.GRACE - Z.LAND_GRACE);
        }
        H.zone('land', zn.x, zn.y);
      }
    }
    if (!playing || state !== 'play') return;
    if (duo) { zoneOutDuo(dt); return; }
    if (zn.phase === 2) { zn.out = Math.min(zn.out, 0); return; } // während des Flugs zählt die Gnadenfrist nicht
    const dx = player.x - zn.x, dy = player.y - zn.y, r2 = zn.r * zn.r;
    const ex = player.x - zn.tx, ey = player.y - zn.ty;
    const inTarget = zn.phase === 1 && Z.PREMOVE && ex * ex + ey * ey <= r2; // schon im angekündigten Ziel
    if (dx * dx + dy * dy > r2 && !inTarget) {
      if (zn.out <= 0 && zn.out + dt > 0) H.zone('out', player.x, player.y);
      zn.out += dt;
      if (zn.out >= Z.GRACE) { zn.death = true; hitSide = 0; die(); }
    } else if (zn.out > 0) zn.out = 0; // wieder drin: Frist zurück (negative Start-Frist bleibt)
  }
  function zoneOutDuo(dt) { // DUO: Gnadenfrist außerhalb der Zone je Spieler
    const Z = CONFIG.ZONE, r2 = zn.r * zn.r;
    for (let k = 0; k < 2; k++) {
      const p = P[k];
      if (!p.alive) continue;
      if (zn.phase === 2) { p.zout = Math.min(p.zout, 0); continue; }
      const dx = p.x - zn.x, dy = p.y - zn.y, ex = p.x - zn.tx, ey = p.y - zn.ty;
      const inTarget = zn.phase === 1 && Z.PREMOVE && ex * ex + ey * ey <= r2;
      if (dx * dx + dy * dy > r2 && !inTarget) {
        if (p.zout <= 0 && p.zout + dt > 0) H.zone('out', p.x, p.y, k);
        p.zout += dt;
        if (p.zout >= Z.GRACE) { p.zdeath = true; dieDuo(k, 0); }
      } else if (p.zout > 0) p.zout = 0;
    }
  }
  function cageBall(b) { // Kugel im Käfig: prallt innen an der Zonenwand ab
    const dx = b.x - zn.x, dy = b.y - zn.y, d2 = dx * dx + dy * dy, lim = zn.r - b.r;
    if (b.cage === 0) { if (lim > 0 && d2 < lim * lim) b.cage = rnd() < CONFIG.ZONE.CAGE_CHANCE ? 1 : 2; return; } // 2 = fliegt durch
    if (b.cage !== 1 || d2 <= lim * lim) return;
    const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, vn = b.vx * nx + b.vy * ny;
    if (vn <= 0) return;
    if (b.bn >= CONFIG.ZONE.CAGE_BOUNCES) { b.cage = 2; return; }
    b.vx -= 2 * vn * nx; b.vy -= 2 * vn * ny; b.bn++;
    b.x = zn.x + nx * lim; b.y = zn.y + ny * lim;
    H.zone('bounce', zn.x + nx * zn.r, zn.y + ny * zn.r);
  }
  function edgeFarFromZone(margin, dPlayer) { // Randpunkt weit genug weg von Spieler UND Zonenwand
    const need = zn.r + CONFIG.ZONE.SPAWN_GAP;
    for (let t = 0; t < 10; t++) {
      edgePoint(margin);
      const zx = EP.x - zn.x, zy = EP.y - zn.y;
      if (farFromPlayer(EP.x, EP.y, dPlayer) && zx * zx + zy * zy > need * need) return;
    }
  }
  function zSpawnAimed(bs) {
    edgeFarFromZone(CONFIG.BALL_RADIUS + 2, 200);
    let tx = TX, ty = TY;
    if (rnd() < 0.5) { const a = rnd() * TAU, rr = Math.sqrt(rnd()) * zn.r * 0.7; tx = zn.x + cos(a) * rr; ty = zn.y + sin(a) * rr; }
    const a = atan2(ty - EP.y, tx - EP.x) + rand(-0.08, 0.08), sp = bs * rand(0.9, 1.1);
    addBullet(EP.x, EP.y, cos(a) * sp, sin(a) * sp);
  }
  function zSalve(d, bs, lvl) { // Fächer aus einem Randpunkt, deckt die ganze Zone ab
    edgeFarFromZone(CONFIG.BALL_RADIUS + 2, 260);
    const dx = zn.x - EP.x, dy = zn.y - EP.y, dist = Math.max(hypot(dx, dy), zn.r + 20);
    const base = atan2(dy, dx), half = atan(zn.r / dist), n = 5 + Math.min(lvl - 1, 2), sp = bs * 0.9;
    for (let k = 0; k < n; k++) {
      const a = base - half + (2 * half * k) / (n - 1);
      addBullet(EP.x, EP.y, cos(a) * sp, sin(a) * sp);
    }
    H.sound('pop');
    return 1.1;
  }
  function zRegen(d, bs, lvl) { // gerade Reihe(n) von einer Feldseite quer durch die Zone, mit Lücke
    const dir = (rnd() * 4) | 0, sp = 58, speed = bs * 0.8, m = CONFIG.BALL_RADIUS + 4;
    const ux = dir === 0 ? 1 : dir === 2 ? -1 : 0, uy = dir === 1 ? 1 : dir === 3 ? -1 : 0; // Flugrichtung
    const px = -uy, py = ux;
    const K = Math.ceil((zn.r + 20) / sp), rows = lvl >= 4 ? 2 : 1;
    for (let row = 0; row < rows; row++) {
      const gap = ((rnd() * (2 * K - 1)) | 0) - K + 1, off = row ? sp / 2 : 0, back = row * 75;
      // Startlinie knapp außerhalb des Felds, gegenüber der Flugrichtung
      const sx = ux > 0 ? -m - back : ux < 0 ? AW + m + back : zn.x, sy = uy > 0 ? -m - back : uy < 0 ? AH + m + back : zn.y;
      for (let k = -K; k <= K; k++) {
        if (k === gap) continue;
        const o = k * sp + off, x = (ux ? sx : sx + px * o), y = (uy ? sy : sy + py * o);
        addBullet(x, y, ux * speed, uy * speed);
      }
    }
    return (ux ? AW : AH) / speed * 0.55 + 0.4;
  }
  function zImplosion(d, bs, lvl) { // Ring um die Zone, zeigt sich kurz, schießt dann nach innen
    if (zimp.on) return 0;
    zimp.on = true; zimp.t = 0; zimp.warn = 0.9; zimp.n = 10 + Math.min(lvl, 6); zimp.off = rnd() * TAU;
    zimp.R0 = zn.r + 45; zimp.speed = bs * 0.75;
    zimp.gap = CONFIG.ZONE.IMPLOSION_GAP ? (rnd() * zimp.n) | 0 : -1;
    return zimp.warn + 1.6;
  }
  function zImplosionFire() {
    zimp.on = false;
    for (let k = 0; k < zimp.n; k++) {
      if (k === zimp.gap) continue; // Fluchtweg
      const a = zimp.off + (k * TAU) / zimp.n, c = cos(a), s = sin(a);
      const b = addBullet(zn.x + c * zimp.R0, zn.y + s * zimp.R0, -c * zimp.speed, -s * zimp.speed);
      if (b) b.bn = CONFIG.ZONE.CAGE_BOUNCES; // fliegt durch und raus, kein Zurückprallen
    }
    H.sound('pop');
  }
  const ZPATTERN_DEFS = [['regen', zRegen], ['salve', zSalve], ['implosion', zImplosion], ['splitter', spawnSplitter], ['spiral', spawnSpiral], ['kette', spawnChain]];
  const zUnlock = (k) => CONFIG.ZONE.PATTERNS[ZPATTERN_DEFS[k][0]] || 0;
  function zoneDirector(dt) {
    if (flags.noSpawn) return; // nur Test (?debug)
    setZone(0);
    const Z = CONFIG.ZONE, L = levelNow(), lvl = Math.floor(L), d = (L - 1) / 4;
    if (lvl > director.level) {
      director.level = lvl; banner('LEVEL ' + lvl, '', true); H.sound('level');
      for (let i = 0; i < ZPATTERN_DEFS.length; i++) if (zUnlock(i) === lvl) { director.fresh = i; break; }
    }
    const bs = lv(Z.BALL_SPEED, L), cap = lv(Z.MAX_BALLS, L);
    director.aimAcc += dt * lv(Z.AIMED_PER_SEC, L);
    while (director.aimAcc >= 1) { director.aimAcc -= 1; duoTarget(); if (bullets.n < cap) zSpawnAimed(bs); }
    if (zn.phase !== 0) return; // Ankündigung & Sprung: keine neuen Muster, man soll den Sprung lesen können
    const allowed = lvl >= Z.THREE_PATTERNS_LEVEL ? 3 : lvl >= Z.TWO_PATTERNS_LEVEL ? 2 : 1;
    let active = 0, free = 0;
    for (let i = 0; i < 3; i++) { if (director.busy[i] > gameTime) active++; else free = i; }
    if (active >= allowed) return;
    director.patT -= dt;
    if (director.patT > 0 || bullets.n > cap - 6) return;
    let k = director.fresh; director.fresh = -1;
    if (k < 0) {
      let cnt = 0;
      const soon = zn.next - zn.clock < 2.4; // Implosion nur, wenn bis zum nächsten Sprung Zeit ist
      for (let i = 0; i < ZPATTERN_DEFS.length; i++) {
        const u = zUnlock(i);
        if (u > 0 && u <= lvl && i !== director.last && !(soon && i === 2)) PICK[cnt++] = i;
      }
      if (!cnt) return;
      k = PICK[(rnd() * cnt) | 0];
    }
    director.last = k; duoTarget();
    const dur = ZPATTERN_DEFS[k][1](d, bs, lvl) || 0;
    if (dur > 0) director.busy[free] = gameTime + dur;
    director.patT = lv(Z.PATTERN_PAUSE, L) * rand(0.85, 1.15);
  }

  /* ── Perfect Dodge, Zeitlupe, Tod ────────────────────────────────── */
  function startSlowmo(tier) {
    const T = TIERS[tier];
    slow.phase = 1; slow.t = 0; slow.tier = tier;
    slow.minScale = clamp(CONFIG.SLOWMO_SCALE * T.slow, 0.02, 1);
    slow.hold = CONFIG.SLOWMO_DURATION * T.dur;
  }
  function updateSlowmo(rdt) {
    if (slow.phase === 1) {
      slow.t += rdt; timeScale = slow.minScale;
      if (slow.t >= slow.hold) { slow.phase = 2; slow.t = 0; }
    } else if (slow.phase === 2) {
      slow.t += rdt;
      const k = Math.min(slow.t / Math.max(0.001, CONFIG.SLOWMO_RECOVER), 1), e = k * k * (3 - 2 * k);
      timeScale = slow.minScale + (1 - slow.minScale) * e;
      if (k >= 1) { slow.phase = 0; slow.cooldown = CONFIG.SLOWMO_COOLDOWN; timeScale = 1; }
    } else {
      if (slow.cooldown > 0) slow.cooldown -= rdt;
      timeScale = 1;
    }
  }
  function perfect(tx) {
    if (state !== 'play' || realTime - lastPerfectReal < PERFECT_MIN_GAP) return;
    lastPerfectReal = realTime;
    perfects++;
    combo = comboTimer > 0 ? combo + 1 : 1;
    comboTimer = CONFIG.COMBO_WINDOW;
    if (combo > maxCombo) maxCombo = combo;
    const tier = combo >= CONFIG.COMBO_TIER_2 ? 2 : combo >= CONFIG.COMBO_TIER_1 ? 1 : 0;
    score += CONFIG.SCORE_PER_PERFECT * Math.min(combo, 5);
    H.perfect({ x: mirror && tx > HW ? player.x + HW : player.x, y: player.y, tier, combo });
    // Ein Stufen-Sprung (x3, x5) bekommt immer die volle Zeitlupe – auch während der Abkühlpause.
    const tierUp = combo === CONFIG.COMBO_TIER_1 || combo === CONFIG.COMBO_TIER_2;
    if ((slow.phase === 0 && slow.cooldown <= 0) || tierUp) startSlowmo(tier);
  }
  function die() {
    if (state !== 'play') return;
    if (god) { godHits++; return; }
    state = 'dead'; hitstop = 0.08;
    player.alive = false; deathX = hitSide === 2 ? player.x + HW : player.x; deathY = player.y;
    slow.phase = 0; slow.cooldown = 0;
    H.die({ x: deathX, y: deathY, side: hitSide });
  }

  function perfectDuo(k, tx) {
    const p = P[k];
    if (state !== 'play' || !p.alive || realTime - p.lpr < PERFECT_MIN_GAP) return;
    p.lpr = realTime; p.perfects++;
    p.combo = p.comboTimer > 0 ? p.combo + 1 : 1;
    p.comboTimer = CONFIG.COMBO_WINDOW;
    if (p.combo > p.maxCombo) p.maxCombo = p.combo;
    const tier = p.combo >= CONFIG.COMBO_TIER_2 ? 2 : p.combo >= CONFIG.COMBO_TIER_1 ? 1 : 0;
    p.score += CONFIG.SCORE_PER_PERFECT * Math.min(p.combo, 5);
    H.perfect({ x: mirror && tx > HW ? p.x + HW : p.x, y: p.y, tier, combo: p.combo, who: k });
    const tierUp = p.combo === CONFIG.COMBO_TIER_1 || p.combo === CONFIG.COMBO_TIER_2;
    if (view < 0) ring.e[steps & 63].push(tier * 2 + (tierUp ? 1 : 0)); // Zeitlupe gilt für die ganze Welt, kommt dly Schritte später
  }
  function dieDuo(k, side) {
    const p = P[k];
    if (state !== 'play' || !p.alive) return;
    if (god) { godHits++; return; }
    p.alive = false; p.deathX = side === 2 ? p.x + HW : p.x; p.deathY = p.y; p.deathT = gameTime; p.deathS = steps; p.side = side;
    H.die({ x: p.deathX, y: p.deathY, side, who: k });
    if (view < 0 && !P[1 - k].alive) { // beide raus: Runde vorbei (die Anzeige-Welt beendet die Seite)
      state = 'dead'; hitstop = 0.08; slow.phase = 0; slow.cooldown = 0; deathX = p.deathX; deathY = p.deathY; hitSide = side;
    }
  }

  /* ── Bewegung & Treffer ──────────────────────────────────────────── */
  function updateBullets(dt) {
    const items = bullets.items, Rh = CONFIG.PLAYER_HITBOX, PD = CONFIG.PERFECT_DIST;
    const px1 = player.x, px2 = player.x + HW, py = player.y; // Mirror: px2 = zweiter Punkt
    const ppx1 = player.px, ppx2 = player.px + HW, ppy = player.py; // Position im vorigen Schritt (Fassung 2)
    const pmv = sweep ? Math.abs(player.x - player.px) + Math.abs(player.y - player.py) : 0;
    const m = CONFIG.BALL_RADIUS + 40, minX = -m, maxX = AW + m, minY = -m, maxY = AH + m;
    let playing = state === 'play';
    for (let i = 0; i < bullets.n; i++) {
      const b = items[i];
      const ox = b.x, oy = b.y;
      if (ev.kind === EV_KURVE) { // Geschwindigkeit leicht drehen → Bogen
        const w = b.cv * 1.1 * dt, c = cos(w), sn = sin(w), vx = b.vx;
        b.vx = vx * c - b.vy * sn; b.vy = vx * sn + b.vy * c;
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (ev.kind === EV_BANDE && b.bn < 2) { // am Rand abprallen statt rausfliegen
        let hit = false;
        if ((b.x < b.r && b.vx < 0) || (b.x > AW - b.r && b.vx > 0)) { b.vx = -b.vx; hit = true; }
        if ((b.y < b.r && b.vy < 0) || (b.y > AH - b.r && b.vy > 0)) { b.vy = -b.vy; hit = true; }
        if (hit) { b.bn++; H.wave(b.x, b.y, b.r * 1.8, 0.2, COL_WHITE, 1); H.sound('click'); }
      }
      if (b.side === 1 && b.x > HW - b.r) { if (b.vx > 0) b.vx = -b.vx; b.x = HW - b.r; } // Mirror: an der Mittellinie abprallen
      else if (b.side === 2 && b.x < HW + b.r) { if (b.vx < 0) b.vx = -b.vx; b.x = HW + b.r; }
      if (zone && zn.phase !== 2) cageBall(b); // ZONE: im Käfig gefangen
      if (b.fuse > 0) { // Split-Kugel: Zeit abgelaufen → platzt an Ort und Stelle
        b.fuse -= dt;
        if (b.fuse <= 0) { splitShell(b); drop(bullets, i); i--; continue; }
      }
      if (b.x < minX || b.x > maxX || b.y < minY || b.y > maxY) {
        if (playing && b.near && !b.done) { b.done = true; perfect(b.x); }
        drop(bullets, i); i--; continue;
      }
      if (!playing) continue;
      const px = b.side === 2 ? px2 : px1;
      const reach = b.r + Rh + PD + Math.abs(b.x - ox) + Math.abs(b.y - oy) + pmv;
      const qx = b.x - px, qy = b.y - py;
      if (qx > reach || qx < -reach || qy > reach || qy < -reach) {
        if (b.near && !b.done) { b.done = true; perfect(b.x); }
        continue;
      }
      // Abstand zur ganzen Flugstrecke dieses Schritts (kein Durchtunneln). Fassung 2: Spieler und Kugel bewegen sich
      // beide; gerechnet wird mit der Bewegung relativ zur Kugel (Spieler-Weg von voriger zu jetziger Position).
      // Steht der Spieler still, ist das derselbe Abstand wie in Fassung 1.
      let gap;
      if (sweep) {
        const ppx = b.side === 2 ? ppx2 : ppx1;
        gap = Math.sqrt(segDist2(0, 0, ppx - ox, ppy - oy, px - b.x, py - b.y)) - b.r - Rh;
      } else gap = Math.sqrt(segDist2(px, py, ox, oy, b.x, b.y)) - b.r - Rh;
      if (gap < 0) { hitSide = b.side; die(); playing = state === 'play'; continue; }
      if (b.done) continue;
      if (gap < PD) {
        b.near = true;
        if (gap < b.minGap) b.minGap = gap;
        else if (gap > b.minGap + 1.5) { b.done = true; perfect(b.x); } // entfernt sich wieder
      } else if (b.near) { b.done = true; perfect(b.x); }
    }
    if (ev.kind === EV_BILLARD) collideBalls();
  }
  function updateBulletsDuo(dt) { // DUO: Bewegung wie updateBullets, Treffer/Perfect je Spieler (Weg des Spielers zählt)
    const items = bullets.items, Rh = CONFIG.PLAYER_HITBOX, PD = CONFIG.PERFECT_DIST;
    const m = CONFIG.BALL_RADIUS + 40, minX = -m, maxX = AW + m, minY = -m, maxY = AH + m;
    for (let i = 0; i < bullets.n; i++) {
      const b = items[i];
      const ox = b.x, oy = b.y;
      if (ev.kind === EV_KURVE) {
        const w = b.cv * 1.1 * dt, c = cos(w), sn = sin(w), vx = b.vx;
        b.vx = vx * c - b.vy * sn; b.vy = vx * sn + b.vy * c;
      }
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (ev.kind === EV_BANDE && b.bn < 2) {
        let hit = false;
        if ((b.x < b.r && b.vx < 0) || (b.x > AW - b.r && b.vx > 0)) { b.vx = -b.vx; hit = true; }
        if ((b.y < b.r && b.vy < 0) || (b.y > AH - b.r && b.vy > 0)) { b.vy = -b.vy; hit = true; }
        if (hit) { b.bn++; H.wave(b.x, b.y, b.r * 1.8, 0.2, COL_WHITE, 1); H.sound('click'); }
      }
      if (b.side === 1 && b.x > HW - b.r) { if (b.vx > 0) b.vx = -b.vx; b.x = HW - b.r; }
      else if (b.side === 2 && b.x < HW + b.r) { if (b.vx < 0) b.vx = -b.vx; b.x = HW + b.r; }
      if (zone && zn.phase !== 2) cageBall(b);
      if (b.fuse > 0) {
        b.fuse -= dt;
        if (b.fuse <= 0) { splitShell(b); drop(bullets, i); i--; continue; }
      }
      const out = b.x < minX || b.x > maxX || b.y < minY || b.y > maxY;
      for (let k = 0; k < 2; k++) {
        const p = P[k];
        if (state !== 'play' || !p.alive) continue;
        let near = k ? b.n2 : b.near, done = k ? b.d2 : b.done, mg = k ? b.g2 : b.minGap;
        if (out) { if (near && !done) { done = true; perfectDuo(k, b.x); } }
        else {
          const px = b.side === 2 ? p.x + HW : p.x, py = p.y, ppx = b.side === 2 ? p.px + HW : p.px, ppy = p.py;
          const pmv = Math.abs(p.x - p.px) + Math.abs(p.y - p.py);
          const reach = b.r + Rh + PD + Math.abs(b.x - ox) + Math.abs(b.y - oy) + pmv;
          const qx = b.x - px, qy = b.y - py;
          if (qx > reach || qx < -reach || qy > reach || qy < -reach) { if (near && !done) { done = true; perfectDuo(k, b.x); } }
          else {
            const gap = Math.sqrt(segDist2(0, 0, ppx - ox, ppy - oy, px - b.x, py - b.y)) - b.r - Rh;
            if (gap < 0) dieDuo(k, b.side);
            else if (!done) {
              if (gap < PD) {
                near = true;
                if (gap < mg) mg = gap;
                else if (gap > mg + 1.5) { done = true; perfectDuo(k, b.x); }
              } else if (near) { done = true; perfectDuo(k, b.x); }
            }
          }
        }
        if (k) { b.n2 = near; b.d2 = done; b.g2 = mg; } else { b.near = near; b.done = done; b.minGap = mg; }
      }
      if (out) { drop(bullets, i); i--; continue; }
    }
    if (ev.kind === EV_BILLARD) collideBalls();
  }
  function updateLasersDuo(dt) {
    const Rh = CONFIG.PLAYER_HITBOX;
    for (let i = 0; i < lasers.n; i++) {
      const L = lasers.items[i];
      L.t += dt;
      if (L.phase === 0) {
        if (L.t >= CONFIG.LASER_WARN) { L.phase = 1; L.t -= CONFIG.LASER_WARN; L.armed = false; }
      } else if (L.phase === 1) {
        if (L.t >= LASER_FIRE) { L.phase = 2; L.t -= LASER_FIRE; }
      } else if (L.t >= LASER_FADE) { drop(lasers, i); i--; continue; }
      if (L.phase === 1 && state === 'play') {
        const armed = L.armed;
        for (let k = 0; k < 2; k++) {
          const p = P[k];
          if (!p.alive || state !== 'play') continue;
          const sd = (p.x - L.x) * -L.s + (p.y - L.y) * L.c, gap = Math.abs(sd) - LASER_HALF - Rh;
          let hit = gap < 0;
          if (!hit && armed) { const sp = (p.px - L.x) * -L.s + (p.py - L.y) * L.c; if ((sp > 0) !== (sd > 0)) hit = true; }
          const dn = k ? L.d2 : L.done;
          if (hit) dieDuo(k, 0);
          else if (gap < CONFIG.PERFECT_DIST && !dn) { if (k) L.d2 = true; else L.done = true; perfectDuo(k, p.x + L.s * sd); }
        }
        L.armed = true;
      }
    }
  }
  function updateWallsDuo(dt) {
    const Rh = CONFIG.PLAYER_HITBOX;
    for (let i = 0; i < walls.n; i++) {
      const w = walls.items[i];
      const prev = w.pos;
      w.pos += w.dir * w.speed * dt;
      const span = w.axis === 0 ? AW : AH;
      if ((w.dir > 0 && w.pos > span + 20) || (w.dir < 0 && w.pos < -20)) { drop(walls, i); i--; continue; }
      for (let k = 0; k < 2; k++) {
        const p = P[k];
        if (state !== 'play' || !p.alive) continue;
        const along = w.axis === 0 ? p.x : p.y, across = w.axis === 0 ? p.y : p.x;
        const pAlong = w.axis === 0 ? p.px : p.py, pAcross = w.axis === 0 ? p.py : p.px;
        const free = w.gapHalf - Rh;
        let hit = false, near = k ? w.n2 : w.near, done = k ? w.d2 : w.done;
        const s0 = pAlong - prev, s1 = along - w.pos;
        if (s0 !== 0 && (s0 > 0) !== (s1 > 0)) {
          const t = s0 / (s0 - s1);
          if (Math.abs(pAcross + (across - pAcross) * t - w.gapC) > free) hit = true;
        }
        if (Math.abs(s1) < WALL_HALF + Rh) {
          const edgeGap = free - Math.abs(across - w.gapC);
          if (edgeGap < 0) hit = true;
          else if (edgeGap < CONFIG.PERFECT_DIST) near = true;
        } else if (near && !done && !hit) { done = true; perfectDuo(k, w.axis === 0 ? w.pos : p.x); }
        if (k) { w.n2 = near; w.d2 = done; } else { w.near = near; w.done = done; }
        if (hit) dieDuo(k, 0);
      }
    }
  }
  function collideBalls() { // Billard: gleich schwer, elastisch
    const it = bullets.items, n = bullets.n;
    for (let i = 0; i < n; i++) {
      const a = it[i];
      if (a.x < 0 || a.x > AW || a.y < 0 || a.y > AH) continue;
      for (let j = i + 1; j < n; j++) {
        const b = it[j], dx = b.x - a.x, dy = b.y - a.y, rr = a.r + b.r, d2 = dx * dx + dy * dy;
        if (d2 >= rr * rr || d2 < 0.0001 || b.x < 0 || b.x > AW || b.y < 0 || b.y > AH) continue;
        const d = Math.sqrt(d2), nx = dx / d, ny = dy / d;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rel <= 0) continue; // laufen schon auseinander
        a.vx -= rel * nx; a.vy -= rel * ny; b.vx += rel * nx; b.vy += rel * ny;
        const o = (rr - d) / 2;
        a.x -= nx * o; a.y -= ny * o; b.x += nx * o; b.y += ny * o;
        H.wave(a.x + nx * a.r, a.y + ny * a.r, a.r * 1.6, 0.2, COL_WHITE, 1);
        H.sound('click');
      }
    }
  }
  function updateLasers(dt) {
    const Rh = CONFIG.PLAYER_HITBOX;
    for (let i = 0; i < lasers.n; i++) {
      const L = lasers.items[i];
      L.t += dt;
      if (L.phase === 0) {
        if (L.t >= CONFIG.LASER_WARN) { L.phase = 1; L.t -= CONFIG.LASER_WARN; L.armed = false; }
      } else if (L.phase === 1) {
        if (L.t >= LASER_FIRE) { L.phase = 2; L.t -= LASER_FIRE; }
      } else if (L.t >= LASER_FADE) { drop(lasers, i); i--; continue; }
      if (L.phase === 1 && state === 'play') {
        const sd = (player.x - L.x) * -L.s + (player.y - L.y) * L.c; // Abstand mit Vorzeichen
        const gap = Math.abs(sd) - LASER_HALF - Rh;
        let hit = gap < 0;
        if (!hit && L.armed) { // mit der Maus durch den aktiven Strahl gesprungen?
          const sp = (player.px - L.x) * -L.s + (player.py - L.y) * L.c;
          if ((sp > 0) !== (sd > 0)) hit = true;
        }
        L.armed = true;
        if (hit) die();
        else if (gap < CONFIG.PERFECT_DIST && !L.done) { L.done = true; perfect(player.x + L.s * sd); }
      }
    }
  }
  function updateWalls(dt) {
    const Rh = CONFIG.PLAYER_HITBOX;
    for (let i = 0; i < walls.n; i++) {
      const w = walls.items[i];
      const prev = w.pos;
      w.pos += w.dir * w.speed * dt;
      const span = w.axis === 0 ? AW : AH;
      if ((w.dir > 0 && w.pos > span + 20) || (w.dir < 0 && w.pos < -20)) { drop(walls, i); i--; continue; }
      if (state !== 'play') continue;
      const along = w.axis === 0 ? player.x : player.y, across = w.axis === 0 ? player.y : player.x;
      const pAlong = w.axis === 0 ? player.px : player.py, pAcross = w.axis === 0 ? player.py : player.px;
      const free = w.gapHalf - Rh;
      let hit = false;
      const s0 = pAlong - prev, s1 = along - w.pos; // Wand in diesem Schritt überquert?
      if (s0 !== 0 && (s0 > 0) !== (s1 > 0)) {
        const t = s0 / (s0 - s1);
        if (Math.abs(pAcross + (across - pAcross) * t - w.gapC) > free) hit = true;
      }
      if (Math.abs(s1) < WALL_HALF + Rh) {
        const edgeGap = free - Math.abs(across - w.gapC);
        if (edgeGap < 0) hit = true;
        else if (edgeGap < CONFIG.PERFECT_DIST) w.near = true;
      } else if (w.near && !w.done && !hit) {
        w.done = true;
        perfect(w.axis === 0 ? w.pos : player.x);
      }
      if (hit) die();
    }
  }
  function updateEmitters(dt) {
    for (let i = 0; i < emitters.n; i++) {
      const e = emitters.items[i];
      e.t += dt;
      if (e.t < e.warn) continue;
      e.ang += e.spin * dt;
      e.acc += dt;
      const zs = zoneSide; zoneSide = e.side || 0;
      while (e.acc >= e.every) {
        e.acc -= e.every;
        const a0 = e.ang - e.spin * e.acc; // Winkel zum exakten Schusszeitpunkt
        for (let a = 0; a < e.arms; a++) {
          const ang = a0 + (a * TAU) / e.arms, c = cos(ang), s = sin(ang);
          if (c * e.nx + s * e.ny > 0.08) addBullet(e.x + c * 6, e.y + s * 6, c * e.speed, s * e.speed);
        }
      }
      zoneSide = zs;
      if (e.t >= e.warn + e.life) { drop(emitters, i); i--; }
    }
  }
  function updateRings(dt) {
    for (let i = 0; i < rings.n; i++) {
      const g = rings.items[i];
      g.t += dt;
      if (g.phase === 0 && g.t >= g.warn) {
        fireRing(g, g.off);
        if (g.double) { g.phase = 1; g.t = 0; } else { drop(rings, i); i--; }
      } else if (g.phase === 1 && g.t >= 0.22) {
        fireRing(g, g.off + Math.PI / g.n);
        drop(rings, i); i--;
      }
    }
  }

  function clearAll() { bullets.n = 0; lasers.n = 0; walls.n = 0; emitters.n = 0; rings.n = 0; zimp.on = false; }
  function setMode(m) { hard = m === 'hard'; mirror = m === 'dual' || m === 'mirror'; zone = m === 'zone'; }

  /* ── Steuerung von außen ─────────────────────────────────────────── */
  const sim = {
    bullets, lasers, walls, emitters, rings, player, slow, ev, zone: zn, zimp,
    get state() { return state; }, get hard() { return hard; }, get mirror() { return mirror; }, get isZone() { return zone; },
    get mode() { return zone ? 'zone' : mirror ? 'dual' : hard ? 'hard' : 'normal'; }, get daily() { return daily && !half; }, get duo() { return duo; }, get half() { return half; }, P,
    kill(k) { // DUO: Spieler k hat das Spiel verlassen (seine Eingaben enden) → zählt als tot, vor dem nächsten Schritt
      if (!duo || state !== 'play' || !P[k].alive) return;
      const g = god; god = false; P[k].left = true; dieDuo(k, 0); god = g;
    },
    end() { // DUO-Anzeige: Runde vorbei (die genaue Welt hat beide als tot gemeldet)
      if (state === 'play') { state = 'dead'; hitstop = 0.08; slow.phase = 0; slow.cooldown = 0; }
    },
    ring, get dly() { return dly; }, get view() { return view; },
    get hitSide() { return hitSide; }, get gameTime() { return gameTime; }, get realTime() { return realTime; },
    get timeScale() { return hitstop > 0 ? 0 : timeScale; }, get score() { return score; }, get combo() { return combo; },
    get comboTimer() { return comboTimer; }, get maxCombo() { return maxCombo; }, get perfects() { return perfects; },
    get deathX() { return deathX; }, get deathY() { return deathY; }, get steps() { return steps; }, get godHits() { return godHits; },
    levelNow,
    // Startbildschirm im gewählten Modus (Kugeln ohne Kollision)
    menu(mode, seed) {
      clearAll(); setMode(mode); daily = false; duo = false; half = false; mul = 1;
      state = 'menu'; player.alive = true; hitSide = 0; steps = 0;
      slow.phase = 0; slow.cooldown = 0; timeScale = 1; hitstop = 0; bannerT = 9;
      R.set(seed);
      if (zone) zoneReset(AW / 2, AH / 2, true);
    },
    // Rundenstart. o = { mode, seed, x, y, t0 (nur Test), god (nur Test) }
    start(o) {
      clearAll(); setMode(o.mode);
      R.set(o.seed);
      // DAILY nur mit NORMAL-Regeln und ab Fassung 4
      const ver = o.v === undefined ? VERSION : o.v;
      duo = !!o.duo && ver >= 4; aimTurn = 0; tgt = 0;
      dly = Math.max(1, Math.min(60, o.dly | 0 || 8));
      view = duo && (o.view === 0 || o.view === 1) && o.src ? o.view : -1; src = view >= 0 ? o.src : null;
      daily = !!o.daily && !duo && !hard && !mirror && !zone && ver >= 4;
      half = !!o.half && mirror && !duo && ver >= 4; mul = half && o.mul > 0 ? Math.min(5, Math.max(0.25, o.mul)) : 1;
      if (half) daily = true; // eigene Zufallsströme (nach außen meldet sim.daily weiter false)
      dseed = o.seed | 0; dcnt.fill(0);
      god = !!o.god; godHits = 0;
      state = 'play'; steps = 0; realTime = 0; lastPerfectReal = -9;
      gameTime = o.t0 || 0; score = 0; combo = 0; comboTimer = 0; maxCombo = 0; perfects = 0;
      slow.phase = 0; slow.cooldown = 0; slow.t = 0; slow.tier = 0; timeScale = 1; hitstop = 0;
      director.aimAcc = 0; director.patT = 1.5; director.last = -1; director.fresh = -1;
      director.busy[0] = director.busy[1] = director.busy[2] = 0;
      director.level = Math.floor(levelNow()); bannerT = 9;
      ev.kind = -1; ev.last = -1; ev.end = 0; hitSide = 0;
      mz[0].aimAcc = mz[1].aimAcc = 0; mz[0].patT = 1.0; mz[1].patT = 2.2;
      mz[0].last = mz[1].last = -1; mz[0].busy = mz[1].busy = 0;
      ev.next = hard ? gameTime + 6 : Math.max(gameTime + 8, (CONFIG.EVENTS.FROM_LEVEL - 1) * CONFIG.LEVEL_SECONDS + 5);
      player.alive = true; deathX = 0; deathY = 0;
      sweep = (o.v === undefined ? VERSION : o.v) >= 2;
      setPlayer(o.x, o.y); player.px = player.x; player.py = player.y;
      if (duo) {
        for (let k = 0; k < 2; k++) {
          const p = P[k], nw = mkP(); for (const f in nw) p[f] = nw[f];
          setPlayerD(p, k ? o.x2 : o.x, k ? o.y2 : o.y); p.px = p.x; p.py = p.y;
        }
        if (view < 0) { for (const e of ring.e) e.length = 0; duoRecord(); } // Schritt 0 = Startpositionen
        duoWorld();
        if (view >= 0) P[1 - view].alive = false; // Anzeige-Welt: der Partner wird hier nicht gerechnet
      }
      setZone(0); // Ziel = neue Startposition (nicht die vom vorigen Run)
      if (mirror && !half) banner('DUAL MODE', 'two dots · one hit ends it', false);
      if (zone) { // Zone startet um den Spieler; liegt er trotzdem draußen (Ecke), gibt es extra Zeit zum Reinlaufen
        zoneReset(player.x, player.y, false);
        const dx = player.x - zn.x, dy = player.y - zn.y;
        if (dx * dx + dy * dy > zn.r * zn.r) zn.out = -1.2;
        if (duo) { // Zone um die Mitte der beiden; wer draußen startet, bekommt extra Zeit
          zoneReset((P[0].x + P[1].x) / 2, (P[0].y + P[1].y) / 2, false);
          for (const p of P) { const ex = p.x - zn.x, ey = p.y - zn.y; if (ex * ex + ey * ey > zn.r * zn.r) p.zout = -1.2; }
        }
        banner('ZONE MODE', 'stay inside the zone', false);
      }
      if (hard) { // direkt rein ins Chaos: schon Kugeln im Feld, erstes Muster sofort
        banner('HARD MODE', 'good luck', false);
        const bs = lv(CONFIG.BALL_SPEED, levelNow()) * CONFIG.HARD.SPEED;
        for (let i = 0; i < CONFIG.HARD.START_BALLS; i++) spawnAimed(1, bs, true);
        director.patT = 0.4;
      }
    },
    // Zufall des Servers übernehmen (kommt kurz nach dem Start mit der Lauf-Karte)
    reseed(seed) { R.set(seed); },
    // Ein Schritt (STEP Sekunden Echtzeit) mit der Mausposition (x, y) in Feld-Einheiten
    step(x, y, x2, y2) {
      steps++;
      realTime += STEP;
      if (duo) { if (view < 0) ring.e[steps & 63].length = 0; duoWorld(); }
      player.px = player.x; player.py = player.y;
      setPlayer(x, y);
      if (duo) for (let k = 0; k < 2; k++) { // Tote bleiben stehen
        const p = P[k]; p.px = p.x; p.py = p.y;
        if (p.alive) setPlayerD(p, k ? x2 : x, k ? y2 : y);
      }
      updateSlowmo(STEP);
      if (state === 'dead') timeScale = 0.3;
      let dt = STEP * timeScale;
      if (hitstop > 0) { hitstop -= STEP; dt = 0; }
      if (state === 'play') {
        gameTime += dt;
        const inc = dt * (CONFIG.SCORE_PER_SECOND + CONFIG.SCORE_PLUS_PER_LEVEL * (levelNow() - 1));
        if (duo) {
          for (const p of P) if (p.alive) { p.score += inc; if (p.comboTimer > 0) { p.comboTimer -= STEP; if (p.comboTimer <= 0) { p.comboTimer = 0; p.combo = 0; } } }
          score = Math.max(P[0].score, P[1].score);
        } else {
        score += inc;
        if (comboTimer > 0) { comboTimer -= STEP; if (comboTimer <= 0) { comboTimer = 0; combo = 0; } }
        }
        if (zone) { zoneDirector(dt); zoneStep(dt, true); } else if (half) halfUpdate(dt); else if (mirror) mirrorUpdate(dt); else directorUpdate(dt);
      } else if (state === 'menu') {
        menuDirector(dt);
        if (zone) zoneStep(dt, false);
      } else if (zone && zn.phase === 2) zoneStep(dt, false); // nach dem Tod: Flug noch zu Ende bringen
      if (zimp.on && (zimp.t += dt) >= zimp.warn) zImplosionFire();
      if (duo) { updateEmitters(dt); updateRings(dt); updateLasersDuo(dt); updateWallsDuo(dt); updateBulletsDuo(dt); }
      else { updateEmitters(dt); updateRings(dt); updateLasers(dt); updateWalls(dt); updateBullets(dt); }
      if (duo) duoRecord();
      bannerT += STEP;
    },
    // nur für Tests (?debug)
    debugBullet(x, y, vx, vy) { setZone(0); return !!addBullet(x, y, vx, vy); },
    debugClear() { clearAll(); },
    set noSpawn(v) { flags.noSpawn = !!v; },
  };
  return sim;
}

/* ═══════════════════════════════════════════════════════════════════════
   Aufzeichnung: Mausposition je Schritt als ganze Zahlen (Achtel-Einheiten).
   Platzsparend: Differenz zum vorigen Schritt, als "varint" (kleine Zahlen = 1 Byte). Komprimieren macht der Aufrufer.
   ═══════════════════════════════════════════════════════════════════════ */
const quant = (v) => Math.round(v * Q);
function encode(xs, ys, n) {
  const out = new Uint8Array(n * 6 + 16);
  let o = 0, px = 0, py = 0;
  const put = (v) => { let z = v < 0 ? -2 * v - 1 : 2 * v; while (z >= 0x80) { out[o++] = (z & 0x7f) | 0x80; z = Math.floor(z / 128); } out[o++] = z; };
  for (let i = 0; i < n; i++) { put(xs[i] - px); put(ys[i] - py); px = xs[i]; py = ys[i]; }
  return out.subarray(0, o);
}
function decode(bytes, maxN) { // → { xs, ys, n } oder null (kaputt / zu lang)
  let i = 0;
  const get = () => {
    let v = 0, mul = 1, b;
    do { if (i >= bytes.length || mul > 2097152) return null; b = bytes[i++]; v += (b & 0x7f) * mul; mul *= 128; } while (b & 0x80);
    return v & 1 ? -(v + 1) / 2 : v / 2;
  };
  const cap = Math.min(maxN, Math.ceil(bytes.length / 2));
  const xs = new Int32Array(cap), ys = new Int32Array(cap);
  let n = 0, px = 0, py = 0;
  while (i < bytes.length) {
    if (n >= cap) return null;
    const dx = get(), dy = get();
    if (dx === null || dy === null) return null;
    px += dx; py += dy;
    if (px < -8 || px > AW * Q + 8 || py < -8 || py > AH * Q + 8) return null;
    xs[n] = px; ys[n] = py; n++;
  }
  return { xs, ys, n };
}

// Run nachspielen. r = { mode, cs (Zufall des Spielers), k (Schritt, ab dem der Server-Zufall gilt), ss (Server-Zufall), xs, ys, n,
// daily (Fassung 4: Tages-Run, mode = 'normal', cs = ss = Tagesseed, k = 1) }
// → { ok, score, time, steps } oder { ok:false, err }
// Gültig nur, wenn der Spieler im LETZTEN aufgezeichneten Schritt stirbt (nicht früher, nicht gar nicht).
function replay(r) {
  if (!r || r.n < 2) return { ok: false, err: 'short' };
  const s = create();
  if (r.duo) return replayDuo(s, r);
  s.start({ mode: r.mode, seed: r.cs, x: r.xs[0] / Q, y: r.ys[0] / Q, v: r.v === undefined ? VERSION : r.v, daily: !!r.daily, half: !!r.half });
  for (let i = 1; i < r.n; i++) {
    if (s.steps === r.k) s.reseed(r.ss);
    s.step(r.xs[i] / Q, r.ys[i] / Q);
    if (s.state !== 'play') {
      if (i !== r.n - 1) return { ok: false, err: 'early', at: i };
      return { ok: true, score: Math.floor(s.score), time: s.gameTime, steps: r.n - 1, perfects: s.perfects };
    }
  }
  return { ok: false, err: 'alive', score: Math.floor(s.score), time: s.gameTime, perfects: s.perfects };
}

// DUO nachspielen: r = { mode, duo: true, cs (Raum-Seed), k, ss, xs, ys, n0, xs2, ys2, n1, n, who, dl (Welt-Verzögerung) }
// xs/ys = Spieler 0 (Gastgeber), xs2/ys2 = Spieler 1. Endet eine Eingabe-Reihe früher (n0/n1 < n), hat der Spieler das Spiel
// verlassen: Er gilt ab dort als tot (kill), genau wie live. who = 0/1: das Replay endet mit dem Tod dieses Spielers
// (so reicht jeder seinen eigenen Run ein, sobald er tot ist); sonst endet es, wenn beide tot sind.
function replayDuo(s, r) {
  if (!r.xs2 || !r.ys2) return { ok: false, err: 'p2' };
  const n0 = Math.min(r.n0 === undefined ? r.n : r.n0, r.n), n1 = Math.min(r.n1 === undefined ? r.n : r.n1, r.n), who = r.who;
  if (!(n0 >= 1) || !(n1 >= 1)) return { ok: false, err: 'p2' };
  s.start({ mode: r.mode, seed: r.cs, x: r.xs[0] / Q, y: r.ys[0] / Q, x2: r.xs2[0] / Q, y2: r.ys2[0] / Q, v: r.v === undefined ? VERSION : r.v, duo: true, dly: r.dl });
  const res = () => s.P.map((p) => ({ score: Math.floor(p.score), time: p.deathT, perfects: p.perfects, alive: p.alive, s: p.deathS, left: p.left }));
  const over = () => (who === 0 || who === 1 ? !s.P[who].alive : s.state !== 'play');
  for (let i = 1; i < r.n; i++) {
    if (s.steps === r.k) s.reseed(r.ss);
    if (i >= n0) s.kill(0);
    if (i >= n1) s.kill(1);
    if (!over()) { const a = Math.min(i, n0 - 1), b = Math.min(i, n1 - 1); s.step(r.xs[a] / Q, r.ys[a] / Q, r.xs2[b] / Q, r.ys2[b] / Q); }
    if (over()) {
      if (i !== r.n - 1) return { ok: false, err: 'early', at: i };
      return { ok: true, players: res(), time: s.gameTime, steps: r.n - 1 };
    }
  }
  return { ok: false, err: 'alive', players: res(), time: s.gameTime };
}

// Server-Zufall aus der Lauf-Karte ("<zeit>.<modus>.<16 hex>.<unterschrift>"): die ersten 8 Hex-Zeichen
function seedOfTicket(tk) {
  const m = /^[0-9a-z]{6,11}\.[nhdzyNHDZ]\.([0-9a-f]{16})\./.exec(String(tk || '')); // y = DAILY (Seed = Tagesseed), NHDZ = DUO (Raum-Seed)
  return m ? parseInt(m[1].slice(0, 8), 16) | 0 : null;
}

// Eingefroren: Von der Browser-Konsole aus lassen sich Regeln und Zahlen nicht verbiegen (die Seite nimmt sich die
// Schnittstelle beim Laden und entfernt sie danach aus window).
const freeze = (o) => { if (o && typeof o === 'object' && !Object.isFrozen(o)) { Object.freeze(o); for (const k of Object.keys(o)) freeze(o[k]); } return o; };
freeze(CONFIG); freeze(TIERS); freeze(EVENT_DEFS);
const api = Object.freeze({ VERSION, VERSIONS, DUEL_V, STEP, Q, CONFIG, TIERS, EVENT_DEFS, AW, AH, HW, create, encode, decode, replay, quant, seedOfTicket,
  math: Object.freeze({ sin, cos, atan2 }) });
root.IQSim = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
