'use strict';
// Leaderboard auf diesem Geraet: die besten 10 je Modus (1 Solo, 2 Duo mit Bot, 3 Duo online, 4 Tageslauf, 5 Laser; +5 mit PERFECT-Boost) und Start-Boss.
const Board = (() => {
  const KEY = 'br-board', clean = (s) => String(s ?? '').replace(/[^\p{L}\p{N} _.\-]/gu, '').trim().slice(0, 14);
  const num = (v, a, b) => Math.max(a, Math.min(b, Math.floor(+v) || 0));
  let L = [], name = '';
  const read = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } }, write = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* ohne Speicher spielbar */ } };
  const entry = (e) => ({ m: num(e.m, 1, 10), k: num(e.k, 1, 20), s: num(e.s, 0, 1e6), sec: num(e.sec, 0, 1e6), n: clean(e.n) || 'Du', p: clean(e.p), t: num(e.t, 0, 1e14), d: num(e.d, 0, 99999999) });
  const list = (m, k) => L.filter((e) => e.m === m && e.k === k && (m !== 4 || e.d === today())).sort((a, b) => b.s - a.s || a.sec - b.sec);
  name = clean(read('br-name'));
  try { const j = JSON.parse(read(KEY) || 'null'); if (Array.isArray(j)) L = j.slice(0, 600).filter((e) => e && typeof e === 'object').map(entry);
    else { const old = JSON.parse(read('br-trainer') || '{}') || {}; for (const id of Object.keys(old)) L.push(entry({ m: id[0] === 'o' ? 3 : id[0] === 'd' ? 2 : 1, k: id.replace(/\D/g, ''), s: old[id], n: name })); } } catch (e) { L = []; }
  return { clean, list, get name() { return name; }, set name(v) { name = clean(v); write('br-name', name); },
    add(m, k, s, sec, partner, day) { // gibt den Platz zurueck (0 = nicht in den besten 10)
      if (s <= (k - 1) * 1000) return 0;
      const e = entry({ m, k, s, sec, n: name, p: partner, t: Date.now(), d: day }); L.push(e); const l = list(m, k), r = l.indexOf(e) + 1; const drop = new Set(l.slice(10)); L = L.filter((x) => !drop.has(x)); write(KEY, JSON.stringify(L)); return r <= 10 ? r : 0; },
    render(ol, m, k, fresh) { this.fill(ol, list(m, k), fresh); },
    fill(ol, l, fresh) { ol.textContent = '';
      for (let i = 0; i < Math.max(3, l.length); i++) { const e = l[i], li = document.createElement('li'); if (e && i === fresh - 1) li.className = 'neu';
        const c = (cl, t) => { const x = document.createElement('span'); x.className = cl; x.textContent = t; li.append(x); };
        c('pl', i + 1); c('nm', e ? e.n + (e.p ? ' + ' + e.p : '') : '\u2013'); c('sc', e ? fmt(e.s) : ''); c('tm', e ? (e.sec ? e.sec + ' s' : '') : ''); c('dt', e && e.t ? new Date(e.t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' }) : ''); ol.append(li); } } };
})();
