// Effetti: particelle, scosse, bagliori. Un solo canvas sopra tutto, che non
// intercetta i tocchi. Con "riduci movimento" attivo, gli effetti si attenuano.
import type { CardKind } from './cards';

type Shape = 'spark' | 'coin' | 'smoke' | 'shard' | 'ember';

interface P {
  x: number; y: number; vx: number; vy: number;
  life: number; max: number; size: number;
  color: string; shape: Shape; rot: number; vr: number; g: number;
}

const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

let canvas: HTMLCanvasElement | null = null;
let ctx: CanvasRenderingContext2D | null = null;
const parts: P[] = [];
let running = false;

function ensure() {
  if (canvas) return;
  canvas = document.createElement('canvas');
  canvas.id = 'fx';
  document.body.append(canvas);
  ctx = canvas.getContext('2d');
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas!.width = innerWidth * dpr;
    canvas!.height = innerHeight * dpr;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  addEventListener('resize', resize);
}

function loop() {
  if (!ctx || !canvas) return;
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = parts.length - 1; i >= 0; i--) {
    const p = parts[i];
    p.life++;
    p.vy += p.g;
    p.vx *= 0.985;
    p.vy *= p.shape === 'smoke' ? 0.97 : 0.99;
    p.x += p.vx;
    p.y += p.vy;
    p.rot += p.vr;
    const a = Math.max(0, 1 - p.life / p.max);
    ctx.save();
    ctx.globalAlpha = p.shape === 'smoke' ? a * 0.35 : a;
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    ctx.fillStyle = p.color;
    switch (p.shape) {
      case 'coin': {
        const w = Math.abs(Math.cos(p.rot * 2)) * p.size;
        ctx.beginPath();
        ctx.ellipse(0, 0, Math.max(1, w), p.size, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(120,80,10,0.8)';
        ctx.lineWidth = 1;
        ctx.stroke();
        break;
      }
      case 'smoke': {
        const r = p.size * (1 + p.life / p.max * 1.6);
        const gr = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
        gr.addColorStop(0, p.color);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = gr;
        ctx.beginPath();
        ctx.arc(0, 0, r, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'shard':
        ctx.beginPath();
        ctx.moveTo(0, -p.size);
        ctx.lineTo(p.size * 0.5, p.size);
        ctx.lineTo(-p.size * 0.5, p.size * 0.6);
        ctx.closePath();
        ctx.fill();
        break;
      default:
        ctx.shadowColor = p.color;
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(0, 0, p.size, 0, Math.PI * 2);
        ctx.fill();
    }
    ctx.restore();
    if (p.life >= p.max || p.y > innerHeight + 40) parts.splice(i, 1);
  }
  if (parts.length) requestAnimationFrame(loop);
  else {
    running = false;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
  }
}

function start() {
  if (running) return;
  running = true;
  requestAnimationFrame(loop);
}

export interface BurstOpts {
  colors: string[];
  count?: number;
  speed?: number;
  gravity?: number;
  shape?: Shape;
  size?: number;
  life?: number;
  spread?: number;
}

export function burst(x: number, y: number, o: BurstOpts) {
  ensure();
  const n = Math.round((o.count ?? 40) * (reduced() ? 0.3 : 1));
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = (o.speed ?? 4) * (0.4 + Math.random() * 0.8);
    parts.push({
      x: x + (Math.random() - 0.5) * (o.spread ?? 20),
      y: y + (Math.random() - 0.5) * (o.spread ?? 20),
      vx: Math.cos(a) * sp,
      vy: Math.sin(a) * sp - (o.shape === 'smoke' ? 0.6 : 1.5),
      life: 0,
      max: (o.life ?? 60) * (0.7 + Math.random() * 0.6),
      size: (o.size ?? 3) * (0.6 + Math.random() * 0.8),
      color: o.colors[Math.floor(Math.random() * o.colors.length)],
      shape: o.shape ?? 'spark',
      rot: Math.random() * Math.PI,
      vr: (Math.random() - 0.5) * 0.3,
      g: o.gravity ?? 0.08,
    });
  }
  start();
}

export function burstAt(el: Element, o: BurstOpts) {
  const r = el.getBoundingClientRect();
  if (!r.width) return;
  burst(r.left + r.width / 2, r.top + r.height / 2, { spread: Math.min(r.width, 120), ...o });
}

/** Pioggia di monete dall'alto. */
export function coinRain(n = 40) {
  ensure();
  const k = Math.round(n * (reduced() ? 0.3 : 1));
  for (let i = 0; i < k; i++) {
    parts.push({
      x: Math.random() * innerWidth, y: -20 - Math.random() * innerHeight * 0.5,
      vx: (Math.random() - 0.5) * 1.2, vy: 2 + Math.random() * 3,
      life: 0, max: 200, size: 5 + Math.random() * 4,
      color: ['#f2d48a', '#e0b04a', '#c9952e'][i % 3], shape: 'coin',
      rot: Math.random() * 6, vr: 0.1 + Math.random() * 0.2, g: 0.06,
    });
  }
  start();
}

/** Scossa dello schermo. */
export function shake(strength: 'soft' | 'hard' = 'soft') {
  if (reduced()) return;
  const st = document.getElementById('stage');
  if (!st) return;
  st.classList.remove('shake-soft', 'shake-hard');
  void st.offsetWidth;
  st.classList.add(strength === 'hard' ? 'shake-hard' : 'shake-soft');
}

/** Lampo di colore su tutto lo schermo. */
export function flash(color: string, ms = 650) {
  const d = document.createElement('div');
  d.className = 'fx-flash';
  d.style.background = color;
  d.style.animationDuration = `${ms}ms`;
  document.body.append(d);
  setTimeout(() => d.remove(), ms + 50);
}

const FLIP_FX: Partial<Record<CardKind, BurstOpts>> = {
  traditore: { colors: ['rgba(180,20,20,0.9)', 'rgba(60,0,0,0.9)', '#ff4a3a'], count: 46, shape: 'ember', speed: 4.5, gravity: -0.02, life: 80 },
  fedele: { colors: ['#fff3c4', '#f0b54a', '#d4af6a'], count: 44, speed: 4.5, gravity: 0.03, life: 70 },
  oro: { colors: ['#f2d48a', '#e0b04a', '#fff1b8'], count: 22, shape: 'coin', speed: 3.5, gravity: 0.15, size: 4, life: 60 },
  sabotaggio: { colors: ['#a01818', '#3a1616', '#e05a5a'], count: 26, shape: 'shard', speed: 5, gravity: 0.18, size: 5, life: 50 },
  morte: { colors: ['rgba(200,200,210,0.6)', 'rgba(120,120,130,0.5)'], count: 26, shape: 'smoke', speed: 1.2, gravity: -0.04, size: 10, life: 110 },
  scudo: { colors: ['#e9eef2', '#9fb4c8', '#ffffff'], count: 34, speed: 4 },
  pugnale: { colors: ['#f2f4f6', '#d4af6a'], count: 30, speed: 5 },
  lanterna: { colors: ['#ffd678', '#fff3c4'], count: 40, shape: 'ember', speed: 3, gravity: -0.03, life: 90 },
  lettera: { colors: ['#c94040', '#8b1a1a', '#d4af6a'], count: 30, speed: 3.5 },
  evento: { colors: ['rgba(160,180,230,0.7)', 'rgba(255,244,214,0.8)'], count: 36, shape: 'ember', speed: 3, gravity: -0.02, life: 90 },
  voto: { colors: ['rgba(240,226,196,0.8)', 'rgba(184,154,106,0.8)'], count: 14, speed: 2.5, life: 40 },
};

/** Ogni carta che si gira fa la sua scena. */
export function installCardFx() {
  addEventListener('cardflip', (e) => {
    const { el, kind } = (e as CustomEvent<{ el: Element; kind: CardKind }>).detail;
    const o = FLIP_FX[kind];
    if (o) burstAt(el, o);
  });
}
