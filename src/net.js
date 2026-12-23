'use strict';
// Direkte Verbindung zwischen zwei Browsern (WebRTC). Der Vermittler wird nur zum Finden benutzt, das Spiel selbst laeuft direkt.
const Net = (() => {
  const SIGNAL = globalThis.SIGNAL_URL || 'wss://0.peerjs.com/peerjs', ICE = [{ urls: 'stun:stun.l.google.com:19302' }], ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const rand = (n) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (v) => ABC[v % ABC.length]).join('');
  let ws = null, pc = null, ch = null, beat = 0, limit = 0, gen = 0;
  const api = { on: { status() {}, open() {}, msg() {}, close() {} }, host: false, code: '' };
  const closeWs = () => { clearInterval(beat); if (ws) { ws.onclose = ws.onmessage = ws.onerror = null; try { ws.close(); } catch (e) { /* schon zu */ } ws = null; } };
  api.leave = () => { gen++; clearTimeout(limit); closeWs(); if (ch) { ch.onclose = ch.onmessage = null; ch.close(); ch = null; } if (pc) { pc.onconnectionstatechange = null; pc.close(); pc = null; } api.code = ''; };
  const fail = (t) => { api.leave(); api.on.close(t); };
  function signal(id, ready, handle) {
    const g = gen; ws = new WebSocket(SIGNAL + '?key=peerjs&id=' + id + '&token=' + rand(12) + '&version=1.5.4');
    ws.onerror = () => { if (g === gen) fail('Vermittler nicht erreichbar. Pr\u00fcfe dein Internet.'); };
    ws.onclose = () => { if (g === gen) fail('Vermittler hat die Verbindung beendet.'); };
    ws.onmessage = (e) => { if (g !== gen) return; let m; try { m = JSON.parse(e.data); } catch (x) { return; }
      if (m.type === 'OPEN') { beat = setInterval(() => ws && ws.readyState === 1 && ws.send('{"type":"HEARTBEAT"}'), 5000); ready(); }
      else if (m.type === 'ID-TAKEN' || m.type === 'ERROR') fail('Raum konnte nicht erstellt werden. Versuch es nochmal.');
      else handle(m); };
  }
  const sdpOf = (m) => String((m.payload.sdp && m.payload.sdp.sdp) || ''); // Nachrichten im PeerJS-Format
  const gathered = (p) => new Promise((r) => { if (p.iceGatheringState === 'complete') return r(); const t = setTimeout(r, 2500); p.addEventListener('icegatheringstatechange', () => { if (p.iceGatheringState === 'complete') { clearTimeout(t); r(); } }); });
  function peer() {
    const p = pc = new RTCPeerConnection({ iceServers: ICE });
    p.onconnectionstatechange = () => { if (p === pc && (p.connectionState === 'failed' || p.connectionState === 'closed')) fail(ch && ch.readyState === 'open' ? 'Verbindung verloren.' : 'Direkte Verbindung nicht m\u00f6glich (Router oder Firewall).'); };
    clearTimeout(limit); limit = setTimeout(() => { if (p === pc) fail('Keine Verbindung zustande gekommen. Pr\u00fcfe den Code oder versuch es nochmal.'); }, 20000);
    return p;
  }
  function use(c) { ch = c; c.binaryType = 'arraybuffer'; c.onopen = () => { clearTimeout(limit); closeWs(); api.on.open(); }; c.onclose = () => { if (c === ch) fail('Dein Partner ist weg.'); };
    c.onmessage = (e) => { if (typeof e.data === 'string') { if (e.data.length > 2000) return; let m; try { m = JSON.parse(e.data); } catch (x) { return; } if (m && typeof m === 'object') api.on.msg(m, null); } else api.on.msg(null, new Int32Array(e.data, 0, e.data.byteLength >> 2)); }; }
  api.create = () => { api.leave(); api.host = true; api.code = rand(6); let busy = false; const g = gen;
    signal('brtrainer-' + api.code, () => api.on.status('wait'), async (m) => { if (m.type !== 'OFFER' || busy || !m.payload) return; busy = true;
      try { const p = peer(); p.ondatachannel = (e) => use(e.channel); await p.setRemoteDescription({ type: 'offer', sdp: sdpOf(m) }); await p.setLocalDescription(await p.createAnswer()); await gathered(p);
        if (g === gen) ws.send(JSON.stringify({ type: 'ANSWER', dst: m.src, payload: { sdp: { type: 'answer', sdp: p.localDescription.sdp }, type: 'data', connectionId: String(m.payload.connectionId) } })); } catch (e) { if (g === gen) fail('Verbindung fehlgeschlagen.'); } }); };
  api.join = (code) => { api.leave(); api.host = false; api.code = code; const g = gen; api.on.status('connect');
    signal('brtrainer-gast-' + rand(12), async () => { try { const p = peer(); use(p.createDataChannel('spiel')); await p.setLocalDescription(await p.createOffer()); await gathered(p);
        if (g === gen) ws.send(JSON.stringify({ type: 'OFFER', dst: 'brtrainer-' + code, payload: { sdp: { type: 'offer', sdp: p.localDescription.sdp }, type: 'data', connectionId: 'dc_' + rand(10), label: 'spiel', reliable: true, serialization: 'raw' } })); } catch (e) { if (g === gen) fail('Verbindung fehlgeschlagen.'); } },
      async (m) => { if (m.type === 'EXPIRE') fail('Raum nicht gefunden. Pr\u00fcfe den Code.'); else if (m.type === 'ANSWER' && pc && !pc.currentRemoteDescription && m.payload) { try { await pc.setRemoteDescription({ type: 'answer', sdp: sdpOf(m) }); } catch (e) { if (g === gen) fail('Verbindung fehlgeschlagen.'); } } }); };
  const out = (d) => { if (ch && ch.readyState === 'open') ch.send(d); };
  api.send = (o) => out(JSON.stringify(o)); api.raw = (a) => out(a.buffer);
  Object.defineProperty(api, 'up', { get: () => !!ch && ch.readyState === 'open' });
  return api;
})();
