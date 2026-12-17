// Receipt printer sounds, made in the browser with Web Audio (no audio files).
// Browsers only allow sound after a tap or click, so the first call must come from one.

let ctx = null, noiseBuf = null, live = [];

function ac() {
  if (!ctx) {
    const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    // one second of white noise, reused for paper and tearing
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

const track = (node, end) => { live.push(node); node.onended = () => { live = live.filter((x) => x !== node); }; node.stop(end); };

function noise(c, t, dur, { type = 'bandpass', f = 3000, q = 1, gain = 0.2, f2 } = {}) {
  const src = c.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
  const flt = c.createBiquadFilter(); flt.type = type; flt.frequency.setValueAtTime(f, t); flt.Q.value = q;
  if (f2) flt.frequency.exponentialRampToValueAtTime(f2, t + dur);
  const g = c.createGain(); g.gain.setValueAtTime(0, t);
  src.connect(flt).connect(g).connect(c.destination);
  src.start(t, Math.random() * 0.5); track(src, t + dur + 0.05);
  return g.gain;
}

// The print head: a buzzy stepper motor plus paper hiss for `ms`, and a click for every line.
export function printRun(ms, ticks = []) {
  const c = ac(); if (!c) return;
  stop();
  const t0 = c.currentTime + 0.02, dur = ms / 1000;

  // stepper motor: a square wave chopped at ~38 steps a second
  const osc = c.createOscillator(); osc.type = 'square'; osc.frequency.value = 165;
  const lfo = c.createOscillator(); lfo.type = 'square'; lfo.frequency.value = 38;
  const depth = c.createGain(); depth.gain.value = 0.018;
  const g = c.createGain(); g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(0.022, t0 + 0.06);
  g.gain.setValueAtTime(0.022, t0 + dur - 0.08);
  g.gain.linearRampToValueAtTime(0, t0 + dur);
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 1400;
  lfo.connect(depth).connect(g.gain);
  osc.connect(lp).connect(g).connect(c.destination);
  osc.start(t0); lfo.start(t0); track(osc, t0 + dur + 0.05); track(lfo, t0 + dur + 0.05);

  // paper rubbing past the head
  const hiss = noise(c, t0, dur, { f: 5200, q: 0.7 });
  hiss.linearRampToValueAtTime(0.035, t0 + 0.08);
  hiss.setValueAtTime(0.035, t0 + dur - 0.1);
  hiss.linearRampToValueAtTime(0, t0 + dur);

  // a short click as each piece of the receipt feeds out
  for (const at of ticks) {
    const t = t0 + at / 1000;
    const k = noise(c, t, 0.05, { type: 'highpass', f: 2500, q: 0.5 });
    k.linearRampToValueAtTime(0.16, t + 0.004);
    k.exponentialRampToValueAtTime(0.001, t + 0.045);
  }
}

// Tearing paper: a rough burst of noise whose pitch climbs, chopped into fibres.
export function tear() {
  const c = ac(); if (!c) return;
  const t0 = c.currentTime + 0.01, dur = 0.34;
  const gain = noise(c, t0, dur, { f: 900, f2: 3800, q: 1.4 });
  gain.setValueAtTime(0, t0);
  let t = t0;
  while (t < t0 + dur) {                       // crackle: many tiny bursts
    const a = 0.12 + Math.random() * 0.22;
    gain.linearRampToValueAtTime(a, t + 0.004);
    gain.linearRampToValueAtTime(a * 0.25, t + 0.012);
    t += 0.012 + Math.random() * 0.018;
  }
  gain.linearRampToValueAtTime(0, t0 + dur + 0.02);
}

// Paper settling back: a soft low swish.
export function swish() {
  const c = ac(); if (!c) return;
  const t0 = c.currentTime + 0.01;
  const g = noise(c, t0, 0.25, { type: 'lowpass', f: 1800, f2: 500, q: 0.6 });
  g.linearRampToValueAtTime(0.09, t0 + 0.05);
  g.linearRampToValueAtTime(0, t0 + 0.25);
}

// Call from a tap so later sounds (after a file finishes loading) are allowed.
export function prime() { ac(); }

export function stop() {
  for (const n of live) { try { n.stop(); } catch {} }
  live = [];
}
