// Suoni sintetizzati con Web Audio: nessun file da scaricare.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let droneGain: GainNode | null = null;
let muted = false;

function ac(): AudioContext | null {
  if (muted) return null;
  try {
    if (!ctx) {
      ctx = new AudioContext();
      master = ctx.createGain();
      master.gain.value = 0.6;
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

export function startDrone() {
  const a = ac();
  if (!a || droneGain) return;
  droneGain = a.createGain();
  droneGain.gain.value = 0;
  droneGain.gain.linearRampToValueAtTime(0.09, a.currentTime + 4);
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  filter.connect(droneGain);
  droneGain.connect(master!);
  // re minore, scuro: re, la, fa
  for (const [f, d] of [[73.4, -6], [110, 4], [87.3, 0], [146.8, 7]] as const) {
    const o = a.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = f;
    o.detune.value = d;
    const g = a.createGain();
    g.gain.value = 0.25;
    const lfo = a.createOscillator();
    lfo.frequency.value = 0.05 + Math.random() * 0.1;
    const lg = a.createGain();
    lg.gain.value = 0.15;
    lfo.connect(lg).connect(g.gain);
    o.connect(g).connect(filter);
    o.start();
    lfo.start();
  }
}

function env(a: AudioContext, node: AudioNode, gain: number, attack: number, decay: number, at = a.currentTime) {
  const g = a.createGain();
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(gain, at + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, at + attack + decay);
  node.connect(g).connect(master!);
  return g;
}

export function sfxFlip() {
  const a = ac();
  if (!a) return;
  const len = a.sampleRate * 0.12;
  const buf = a.createBuffer(1, len, a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = 2400;
  src.connect(f);
  env(a, f, 0.5, 0.005, 0.12);
  src.start();
}

export function sfxBell(low = false) {
  const a = ac();
  if (!a) return;
  const base = low ? 196 : 392;
  for (const [mult, gain] of [[1, 0.25], [2.76, 0.1], [5.4, 0.05]] as const) {
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.value = base * mult;
    env(a, o, gain, 0.005, low ? 3.5 : 2.2);
    o.start();
    o.stop(a.currentTime + 4);
  }
}

export function sfxHeart() {
  const a = ac();
  if (!a) return;
  for (const off of [0, 0.22]) {
    const o = a.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, a.currentTime + off);
    o.frequency.exponentialRampToValueAtTime(40, a.currentTime + off + 0.15);
    env(a, o, 0.5, 0.01, 0.18, a.currentTime + off);
    o.start(a.currentTime + off);
    o.stop(a.currentTime + off + 0.3);
  }
}

export function sfxCoin() {
  const a = ac();
  if (!a) return;
  for (const [f, off] of [[1320, 0], [1760, 0.07]] as const) {
    const o = a.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    env(a, o, 0.12, 0.003, 0.3, a.currentTime + off);
    o.start(a.currentTime + off);
    o.stop(a.currentTime + off + 0.5);
  }
}

export function setMuted(m: boolean) {
  muted = m;
  if (master && ctx) master.gain.setTargetAtTime(m ? 0 : 0.6, ctx.currentTime, 0.1);
}

export const isMuted = () => muted;
