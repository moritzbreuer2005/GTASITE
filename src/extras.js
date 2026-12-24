'use strict';
// PERFECT-Boost (Zeitlupe + Crit), Todes-Statistik, Tageslauf und Wiederholung
const Slow = { ph: 0, t: 0, cd: 0, min: 1, hold: 0, k: 1, reset() { this.ph = 0; this.t = 0; this.cd = 0; this.k = 1; },
  go(tier, up) { if ((this.ph === 0 && this.cd <= 0) || up) { this.ph = 1; this.t = 0; this.min = 0.25 * [1, 0.7, 0.5][tier]; this.hold = 0.4 * [1, 1.25, 1.5][tier]; } }, // Werte wie in den anderen IQMAXXING-Modi
  tick(d) { this.cd -= d; if (this.ph === 1) { this.t += d; this.k = this.min; if (this.t >= this.hold) { this.ph = 2; this.t = 0; } } else if (this.ph === 2) { this.t += d; const u = Math.min(1, this.t / 0.3); this.k = this.min + (1 - this.min) * u * u * (3 - 2 * u); if (u >= 1) { this.ph = 0; this.cd = 0.6; } } else this.k = 1; return this.k; } };
const CRIT = [3, 4, 6], tierOf = (n) => (n >= 5 ? 2 : n >= 3 ? 1 : 0);
// Crit rechnet nur mit Spielschritten: Beide Online-Welten kommen so immer auf denselben Schaden
function makeCrit(show) { const c = [{ n: 0, s: -1e9 }, { n: 0, s: -1e9 }]; return (k, s) => { const q = c[k]; q.n = s - q.s <= 300 ? q.n + 1 : 1; q.s = s; const t = tierOf(q.n); if (show) show(k, q.n, t); return CRIT[t]; }; }

const today = () => +new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Berlin', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()).replace(/\D/g, '');
const daySeed = (d) => { let h = d | 0; h = Math.imul(h ^ (h >>> 15), 0x2C1B3C6D); h = Math.imul(h ^ (h >>> 12), 0x297A2D39); return ((h ^ (h >>> 15)) & 0x7fffffff) || 1; };
const dayText = (d) => String(d).slice(6) + '.' + String(d).slice(4, 6) + '.';

const Stats = (() => { const KEY = 'br-stats', N = ['Boss-Kugel', 'Rote Kugel', 'Laser', 'Boss ber\u00fchrt']; let S = { runs: 0, sec: 0, perf: 0, c: [0, 0, 0, 0], b: {} };
  const n = (v) => Math.max(0, Math.floor(+v) || 0);
  try { const j = JSON.parse(localStorage.getItem(KEY) || 'null'); if (j) { S = { runs: n(j.runs), sec: n(j.sec), perf: n(j.perf), c: N.map((_, i) => n(j.c && j.c[i])), b: {} }; for (const k of Object.keys(j.b || {})) if (/^\d{1,3}$/.test(k)) S.b[k] = n(j.b[k]); } } catch (e) { /* neu anfangen */ }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { /* egal */ } };
  return { NAMES: N, death(i, boss) { S.c[i]++; S.b[boss] = (S.b[boss] || 0) + 1; save(); }, run(sec, perf) { S.runs++; S.sec += n(sec); S.perf += n(perf); save(); }, get data() { return S; },
    render(box) { box.textContent = ''; const all = S.c.reduce((a, b) => a + b, 0), el = (tag, cl, t, to) => { const x = document.createElement(tag); if (cl) x.className = cl; if (t !== undefined) x.textContent = t; to.append(x); return x; };
      if (!all) { el('p', 'leer', 'Noch keine Tode. Spiel eine Runde.', box); return; }
      N.map((t, i) => [t, S.c[i]]).sort((a, b) => b[1] - a[1]).forEach(([t, v]) => { const r = el('div', 'st', undefined, box); el('span', '', t, r); el('b', '', Math.round(100 * v / all) + ' %', r); const bar = el('i', '', undefined, r); el('i', '', undefined, bar).style.width = 100 * v / all + '%'; });
      const w = Object.entries(S.b).sort((a, b) => b[1] - a[1])[0]; el('p', 'leer', 'Am h\u00e4ufigsten gestorben bei Boss ' + w[0] + ' (' + w[1] + ' von ' + all + '). ' + S.runs + ' L\u00e4ufe, im Schnitt ' + Math.round(S.sec / Math.max(1, S.runs)) + ' s.', box); } }; })();

// Merkt sich die letzten 5 Sekunden (60 Bilder je Sekunde) bis zu deinem Tod
const Rec = (() => { const MAX = 300, F = []; let n = 0, stop = false, play = null, killer = null;
  const copy = (p) => ({ x: p.x, y: p.y, alive: p.alive, perfects: p.perfects || 0 });
  return { get ready() { return n > 30; }, get killer() { return killer; }, clear() { n = 0; stop = false; play = null; killer = null; }, resume() { if (stop) { n = 0; stop = false; killer = null; } },
    take() { if (stop || G.steps % 2) { if (stop || G.P[me].alive) return; } const f = F[n % MAX] || (F[n % MAX] = { b: new Float32Array(600) }), it = G.bullets.items, c = G.bullets.n; if (f.b.length < c * 6) f.b = new Float32Array(c * 6 + 300);
      for (let i = 0, j = 0; i < c; i++) { const q = it[i]; f.b[j++] = q.x; f.b[j++] = q.y; f.b[j++] = q.vx; f.b[j++] = q.vy; f.b[j++] = q.r; f.b[j++] = q.kind; }
      f.n = c; f.boss = Object.assign({}, G.boss); f.zone = Object.assign({}, G.zone); f.attacks = G.attacks.map((a) => Object.assign({}, a)); f.p = [0, 1].map((k) => copy(k < G.np ? pos(k) : G.P[k])); f.m = [G.mark, G.markNext, G.phase, G.phaseT, G.rage, G.gameTime, G.zoneIn, G.np]; n++;
      if (!G.P[me].alive) { stop = true; } },
    death(k) { killer = k; }, start() { if (n <= 30) return false; play = { i: Math.max(0, n - MAX), hold: 1.2 }; return true; },
    frame(d) { // naechstes Bild der Wiederholung als Welt zum Zeichnen, null = fertig
      play.i += d * 60 * 0.3; if (play.i > n - 1) { play.i = n - 1; play.hold -= d; if (play.hold <= 0) return null; }
      const f = F[Math.floor(play.i) % MAX], items = []; for (let i = 0, j = 0; i < f.n; i++, j += 6) items.push({ x: f.b[j], y: f.b[j + 1], vx: f.b[j + 2], vy: f.b[j + 3], r: f.b[j + 4], kind: f.b[j + 5] });
      return { boss: f.boss, zone: f.zone, attacks: f.attacks, bullets: { items, n: f.n }, P: f.p, W: f.p, mark: f.m[0], markNext: f.m[1], phase: f.m[2], phaseT: f.m[3], rage: f.m[4], gameTime: f.m[5], zoneIn: f.m[6], np: f.m[7], end: play.i >= n - 1 }; } }; })();
