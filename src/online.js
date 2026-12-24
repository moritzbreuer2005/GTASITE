'use strict';
// Oeffentliches Leaderboard (Supabase). Adresse und Schluessel sind fuer den Browser gedacht und duerfen oeffentlich sein; ohne sie bleibt die Liste auf dem Geraet.
const World = (() => {
  const URL_ = '/*DB_URL*/', KEY_ = '/*DB_KEY*/', on = URL_.startsWith('https://'); let show = on, ask = 0;
  const call = (path, body) => fetch(URL_ + '/rest/v1/' + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ apikey: KEY_ }, body ? { 'Content-Type': 'application/json' } : {}), body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => { if (!r.ok) throw new Error(r.status); return r; });
  return { on, get show() { return show; }, set show(v) { show = on && v; },
    async send(m, k, s, sec, partner, day) { if (!on || s <= (k - 1) * 1000 || sec < 1 || Board.name.length < 2) return; await call('rpc/submit_score', { p_mode: m, p_boss: k, p_day: m === 4 ? day : 0, p_name: Board.name, p_partner: Board.clean(partner), p_score: Math.floor(s), p_sec: sec }); },
    async render(ol, m, k) { const my = ++ask; $('boardMsg').textContent = 'L\u00e4dt \u2026';
      try { const l = await (await call('scores?select=name,partner,score,sec,created_at&mode=eq.' + m + '&boss=eq.' + k + '&day=eq.' + (m === 4 ? today() : 0) + '&order=score.desc,sec.asc&limit=10')).json(); if (my !== ask || !show) return;
        const rows = l.map((e) => ({ n: Board.clean(e.name), p: Board.clean(e.partner), s: +e.score || 0, sec: +e.sec || 0, t: Date.parse(e.created_at) || 0 }));
        Board.fill(ol, rows, rows.findIndex((e) => e.n.toLowerCase() === Board.name.toLowerCase()) + 1); $('boardMsg').textContent = 'Die besten 10 von allen. Z\u00e4hlt nur bei 100 % Tempo und ohne Unsterblich.';
      } catch (e) { if (my === ask && show) { Board.fill(ol, [], 0); $('boardMsg').textContent = 'Das \u00f6ffentliche Leaderboard ist gerade nicht erreichbar.'; } } },
    stop() { ask++; } };
})();
