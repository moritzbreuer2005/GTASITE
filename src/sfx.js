'use strict';
// Alle Toene werden live erzeugt (WebAudio), es gibt keine Sounddateien.
const Sfx = (() => {
  let ac = null, out = null, noiseBuf = null, on = true, vol = 0.4; const last = {};
  try { const s = JSON.parse(localStorage.getItem('br-ton') || 'null'); if (s) { on = s.on !== false; vol = Math.max(0, Math.min(1, +s.vol || 0)); } } catch (e) { /* Standard */ }
  const keep = () => { try { localStorage.setItem('br-ton', JSON.stringify({ on, vol })); } catch (e) { /* egal */ } if (out) out.gain.setTargetAtTime(on ? vol * vol : 0, ac.currentTime, 0.02); };
  function wake() { // Browser erlauben Ton erst nach einem Klick oder Tastendruck
    if (!on) return;
    if (!ac) { const C = window.AudioContext || window.webkitAudioContext; if (!C) return; ac = new C(); out = ac.createGain(); out.gain.value = vol * vol; const lim = ac.createDynamicsCompressor(); out.connect(lim); lim.connect(ac.destination);
      noiseBuf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
    if (ac.state === 'suspended') ac.resume();
  }
  function env(g, dur, at) { const e = ac.createGain(), t = ac.currentTime + at; e.gain.setValueAtTime(0.0001, t); e.gain.exponentialRampToValueAtTime(g, t + 0.008); e.gain.exponentialRampToValueAtTime(0.0001, t + dur); e.connect(out); return e; }
  function tone(type, f0, f1, dur, g, at = 0) { const o = ac.createOscillator(), t = ac.currentTime + at; o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); o.connect(env(g, dur, at)); o.start(t); o.stop(t + dur + 0.02); }
  function noise(f0, f1, dur, g, at = 0) { const n = ac.createBufferSource(), f = ac.createBiquadFilter(), t = ac.currentTime + at; n.buffer = noiseBuf; f.type = 'lowpass'; f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(f1, t + dur); n.connect(f); f.connect(env(g, dur, at)); n.start(t); n.stop(t + dur + 0.02); }
  const S = {
    start: () => { tone('triangle', 330, 660, 0.12, 0.4); }, perfect: () => { tone('sine', 988, 1480, 0.1, 0.45); tone('sine', 1480, 1976, 0.09, 0.2, 0.05); },
    crit: () => { tone('square', 180, 90, 0.12, 0.2); noise(2600, 500, 0.1, 0.3); },
    ring: () => tone('triangle', 240, 130, 0.14, 0.32), volley: () => tone('square', 420, 210, 0.07, 0.1), laser: () => { tone('sawtooth', 170, 85, 0.45, 0.16); tone('sine', 700, 180, 0.25, 0.14); },
    warn: () => tone('sine', 520, 620, 0.09, 0.2), zone: () => tone('sine', 440, 780, 0.17, 0.28), mark: () => { tone('square', 700, 700, 0.05, 0.1); tone('square', 700, 700, 0.05, 0.1, 0.1); },
    bossIn: () => { tone('sawtooth', 62, 124, 0.7, 0.3); tone('triangle', 124, 248, 0.6, 0.25, 0.08); }, bossDown: () => { noise(3200, 90, 0.8, 0.8); tone('sine', 150, 36, 0.7, 0.8); [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.22, 0.32, 0.16 + i * 0.09)); },
    die: () => { tone('sawtooth', 330, 48, 0.55, 0.4); noise(2200, 120, 0.4, 0.6); }, respawn: () => [392, 523, 784].forEach((f, i) => tone('sine', f, f, 0.14, 0.32, i * 0.07)), hit: () => noise(1600, 200, 0.14, 0.5),
    enrage: () => [0, 0.2, 0.4].forEach((t) => tone('sawtooth', 300, 520, 0.16, 0.22, t)), record: () => [659, 784, 988, 1319].forEach((f, i) => tone('triangle', f, f, 0.24, 0.36, 0.35 + i * 0.1)),
  };
  return { wake, play(n) { if (!on || !ac || ac.state !== 'running' || !S[n]) return; const t = ac.currentTime; if (t - (last[n] ?? -9) < 0.06) return; last[n] = t; S[n](); },
    get on() { return on; }, set on(v) { on = !!v; keep(); if (on) wake(); }, get vol() { return vol; }, set vol(v) { vol = Math.max(0, Math.min(1, v)); keep(); }, get ready() { return !!ac && ac.state === 'running'; } };
})();
