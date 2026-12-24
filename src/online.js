'use strict';
// Oeffentliches Leaderboard (Supabase). Adresse und Schluessel sind fuer den Browser gedacht und duerfen oeffentlich sein; ohne sie bleibt die Liste auf dem Geraet.
const dayAdd = (d, n) => +new Date(Date.UTC(Math.floor(d / 1e4), Math.floor(d / 100) % 100 - 1, d % 100 + n)).toISOString().slice(0, 10).replace(/-/g, ''), dayBefore = (d) => dayAdd(d, -1);
const weekStart = (d) => dayAdd(d, -((new Date(Date.UTC(Math.floor(d / 1e4), Math.floor(d / 100) % 100 - 1, d % 100)).getUTCDay() + 6) % 7)); // Montag
// Der Code beweist, dass ein Name diesem Browser gehoert. Er bleibt hier gespeichert, in der Datenbank liegt nur sein Hash.
const Me = (() => { const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ', get = (k) => { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }, set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* gilt dann nur bis zum Schliessen */ } };
  let code = get('br-code'), mine = get('br-mine'); if (!/^[2-9A-HJ-NP-Z]{10}$/.test(code)) { code = Array.from(crypto.getRandomValues(new Uint8Array(10)), (x) => A[x & 31]).join(''); mine = ''; set('br-code', code); }
  return { get code() { return code; }, set code(v) { code = v; set('br-code', v); }, get mine() { return mine !== '' && mine === Board.name; }, set mine(v) { mine = v; set('br-mine', v); }, tidy: (s) => s.toUpperCase().replace(/[^0-9A-Z]/g, '') }; })();
const World = (() => {
  const URL_ = '/*DB_URL*/', KEY_ = '/*DB_KEY*/', on = URL_.startsWith('https://'); let show = on, ask = 0, wAsk = 0, back = 0; const FIRST_WEEK = 20261221, FIRST_DAY = 20261224; // back = wie viele Wochen (Tageslauf: Tage) zurueckgeblaettert ist
  const at = (m, b) => (m === 4 ? { week: 0, day: dayAdd(today(), -b) } : { week: dayAdd(weekStart(today()), -7 * b), day: 0 }), first = (m, b) => { const p = at(m, b); return m === 4 ? p.day <= FIRST_DAY : p.week <= FIRST_WEEK; };
  const list = async (m, k, p, n) => (await call('scores?select=name,partner,score,sec,created_at&mode=eq.' + m + '&boss=eq.' + k + '&week=eq.' + p.week + '&day=eq.' + p.day + '&order=score.desc,sec.asc,created_at.asc&limit=' + n)).json();
  const call = (path, body) => fetch(URL_ + '/rest/v1/' + path, { method: body ? 'POST' : 'GET', headers: Object.assign({ apikey: KEY_ }, body ? { 'Content-Type': 'application/json' } : {}), body: body && JSON.stringify(body), signal: AbortSignal.timeout(8000), credentials: 'omit', referrerPolicy: 'no-referrer' }).then((r) => { if (!r.ok) return r.json().catch(() => ({})).then((j) => { throw new Error(j.message || r.status); }); return r; });
  return { on, get show() { return show; }, set show(v) { show = on && v; },
    claim: async (name, code) => (await call('rpc/claim_name', { p_name: name, p_code: code })).json(),
    async send(m, k, s, sec, partner, day, ghost) { // 'ok', 'taken' (Name gehoert jemand anderem) oder 'wait' (Partner muss noch melden)
      if (!on || s <= (k - 1) * 1000 || sec < 1 || Board.name.length < 2) return ''; const st = await (await call('rpc/submit_run', { p_mode: m, p_boss: k, p_day: m === 4 ? day : 0, p_name: Board.name, p_code: Me.code, p_partner: Board.clean(partner), p_score: Math.floor(s), p_sec: sec, p_ghost: ghost || null })).json(); if (st === 'ok' || st === 'wait') Me.mine = Board.name; return st; },
    async ghost(day) { return (await (await call('ghosts?select=name,score,data&day=eq.' + day)).json())[0] || null; },
    get back() { return back; }, set back(v) { back = Math.max(0, v); }, first: (m) => first(m, back),
    span(m) { const p = at(m, back), y = Math.floor(today() / 1e4), t = (d) => dayText(d) + (Math.floor(d / 1e4) === y ? '' : Math.floor(d / 1e4)); return m === 4 ? (['Heute \u00b7 ', 'Gestern \u00b7 '][back] || '') + t(p.day) : (['Diese Woche \u00b7 ', 'Letzte Woche \u00b7 '][back] || '') + t(p.week) + '\u2013' + t(dayAdd(p.week, 6)); },
    async winner(el, m, k) { const my = ++wAsk, put = (s) => { if (my === wAsk) el.textContent = s; }; if (!on || !show || back > 0) { put(''); return; }
      try { if (m !== 4) { if (first(m, 0)) { put(''); return; } const w = (await list(m, k, at(m, 1), 1))[0]; put(w ? 'Sieger der letzten Woche: ' + Board.clean(w.name) + (w.partner ? ' + ' + Board.clean(w.partner) : '') + ' \u00b7 ' + fmt(+w.score || 0) : ''); return; }
        const d = today(), l = await (await call('daily_winners?select=day,name,score&day=lt.' + d + '&order=day.desc&limit=60')).json(), y = dayBefore(d), w = l[0];
        if (!w || w.day !== y) { put(first(4, 0) ? '' : 'Gestern hat niemand den Tageslauf gespielt.'); return; } let n = 1; for (let i = 1, x = dayBefore(y); i < l.length && l[i].day === x && l[i].name.toLowerCase() === w.name.toLowerCase(); i++, x = dayBefore(x)) n++;
        put('Sieger von gestern: ' + Board.clean(w.name) + ' \u00b7 ' + fmt(+w.score || 0) + (n > 1 ? ' \u00b7 ' + (n >= 60 ? '\u00fcber 60' : n) + ' Tage in Folge vorne' : '')); } catch (e) { put(''); } },
    async render(ol, m, k) { const my = ++ask; $('boardMsg').textContent = 'L\u00e4dt \u2026';
      try { const l = await list(m, k, at(m, back), 10); if (my !== ask || !show) return;
        const rows = l.map((e) => ({ n: Board.clean(e.name), p: Board.clean(e.partner), s: +e.score || 0, sec: +e.sec || 0, t: Date.parse(e.created_at) || 0 }));
        Board.fill(ol, rows, rows.findIndex((e) => e.n.toLowerCase() === Board.name.toLowerCase()) + 1); $('boardMsg').textContent = back ? (l.length ? 'Endstand. Hier \u00e4ndert sich nichts mehr.' : 'Hier hat niemand gespielt.') : (m === 4 ? 'Die besten 10 von heute. ' : 'Die besten 10 dieser Woche. Jeden Montag geht es neu los. ') + 'Z\u00e4hlt nur bei 100 % Tempo und ohne Unsterblich.';
      } catch (e) { if (my === ask && show) { Board.fill(ol, [], 0); $('boardMsg').textContent = 'Das \u00f6ffentliche Leaderboard ist gerade nicht erreichbar.'; } } },
    stop() { ask++; } };
})();
