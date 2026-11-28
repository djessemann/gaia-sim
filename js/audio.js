// GAIA v2 — tiny synth audio: a soft ambient pad and gentle cues. No files.
let ac = null, master = null, padGain = null, on = true;
try { on = localStorage.getItem('gaia2-sound') !== 'off'; } catch (e) {}

export const soundOn = () => on;
export function setSound(v) {
  on = v; try { localStorage.setItem('gaia2-sound', v ? 'on' : 'off'); } catch (e) {}
  if (master) master.gain.setTargetAtTime(v ? 0.6 : 0, ac.currentTime, 0.2);
}

// call from a user gesture
export function unlock() {
  if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
  const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
  ac = new AC();
  master = ac.createGain(); master.gain.value = on ? 0.6 : 0; master.connect(ac.destination);
  // ambient pad: two detuned tones through a slow-moving filter
  padGain = ac.createGain(); padGain.gain.value = 0;
  const filt = ac.createBiquadFilter(); filt.type = 'lowpass'; filt.frequency.value = 520; filt.Q.value = 0.4;
  filt.connect(padGain); padGain.connect(master);
  for (const [f, d] of [[110, -4], [164.8, 3], [220, 6]]) {
    const o = ac.createOscillator(); o.type = 'sine'; o.frequency.value = f; o.detune.value = d;
    const g = ac.createGain(); g.gain.value = f === 220 ? 0.25 : 0.5; o.connect(g); g.connect(filt); o.start();
  }
  const lfo = ac.createOscillator(), lg = ac.createGain(); lfo.frequency.value = 0.05; lg.gain.value = 180;
  lfo.connect(lg); lg.connect(filt.frequency); lfo.start();
  padGain.gain.setTargetAtTime(0.05, ac.currentTime, 3);
}
export function suspend(v) { if (!ac) return; if (v) ac.suspend(); else ac.resume(); }

function tone(freq, t0, dur, type = 'triangle', vol = 0.12) {
  if (!ac || !on) return;
  const o = ac.createOscillator(), g = ac.createGain();
  o.type = type; o.frequency.value = freq; g.gain.value = 0;
  g.gain.setValueAtTime(0, t0); g.gain.linearRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g); g.connect(master); o.start(t0); o.stop(t0 + dur + 0.05);
}
function noise(t0, dur, freq, vol) {
  if (!ac || !on) return;
  const n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
  for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
  const src = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain();
  src.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  src.connect(f); f.connect(g); g.connect(master); src.start(t0);
}

export const sfx = {
  tap() { if (ac) tone(660, ac.currentTime, 0.07, 'triangle', 0.05); },
  paint() { if (ac) tone(330 + Math.random() * 60, ac.currentTime, 0.06, 'sine', 0.04); },
  seed() { if (!ac) return; const t = ac.currentTime; tone(523, t, 0.18, 'sine', 0.08); tone(784, t + 0.08, 0.25, 'sine', 0.06); },
  climate(dir) { if (!ac) return; const t = ac.currentTime; tone(dir > 0 ? 392 : 523, t, 0.2, 'sine', 0.07); tone(dir > 0 ? 523 : 392, t + 0.1, 0.25, 'sine', 0.06); },
  rumble() { if (ac) noise(ac.currentTime, 0.9, 260, 0.35); },
  boom() { if (!ac) return; noise(ac.currentTime, 1.6, 180, 0.5); tone(55, ac.currentTime, 1.2, 'sine', 0.15); },
  age() { if (!ac) return; const t = ac.currentTime; [523, 659, 784, 1047].forEach((f, i) => tone(f, t + i * 0.11, 0.6, 'sine', 0.07)); },
  goal() { if (!ac) return; const t = ac.currentTime; tone(659, t, 0.2, 'sine', 0.06); tone(988, t + 0.09, 0.35, 'sine', 0.06); },
  sad() { if (!ac) return; const t = ac.currentTime; tone(392, t, 0.5, 'sine', 0.06); tone(311, t + 0.2, 0.7, 'sine', 0.06); },
  nope() { if (ac) tone(180, ac.currentTime, 0.12, 'square', 0.025); },
};
