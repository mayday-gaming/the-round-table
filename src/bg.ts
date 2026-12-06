// Sfondo animato su canvas: sala del castello a lume di candela, braci che salgono.

interface Ember { x: number; y: number; vx: number; vy: number; r: number; life: number; max: number }

export function startBackground(canvas: HTMLCanvasElement) {
  const c = canvas.getContext('2d')!;
  let w = 0;
  let h = 0;
  let night = false;
  // 0 = giorno, 1 = notte: si sfuma lentamente tra i due
  let nightMix = 0;
  const embers: Ember[] = [];

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  resize();
  window.addEventListener('resize', resize);

  const spawn = (): Ember => ({
    x: Math.random() * w,
    y: h + 10,
    vx: (Math.random() - 0.5) * 0.3,
    vy: -0.3 - Math.random() * 0.8,
    r: 0.6 + Math.random() * 1.8,
    life: 0,
    max: 300 + Math.random() * 400,
  });

  let t = 0;
  const mixHex = (a: string, b: string, k: number) => {
    const pa = [1, 3, 5].map((i) => parseInt(a.slice(i, i + 2), 16));
    const pb = [1, 3, 5].map((i) => parseInt(b.slice(i, i + 2), 16));
    return `rgb(${pa.map((v, i) => Math.round(v + (pb[i] - v) * k)).join(',')})`;
  };
  const frame = () => {
    t += 1;
    nightMix += ((night ? 1 : 0) - nightMix) * 0.03;
    // fondo
    const g = c.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, mixHex('#0e0a07', '#05070d', nightMix));
    g.addColorStop(1, mixHex('#1d140c', '#0c0d18', nightMix));
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);

    // archi della sala
    c.strokeStyle = night ? 'rgba(120,130,180,0.05)' : 'rgba(212,175,106,0.05)';
    c.lineWidth = 2;
    const arches = Math.max(3, Math.round(w / 260));
    for (let i = 0; i < arches; i++) {
      const ax = ((i + 0.5) / arches) * w;
      const aw = w / arches / 2.6;
      c.beginPath();
      c.moveTo(ax - aw, h);
      c.lineTo(ax - aw, h * 0.32);
      c.quadraticCurveTo(ax, h * 0.08, ax + aw, h * 0.32);
      c.lineTo(ax + aw, h);
      c.stroke();
    }

    // bagliori di candela che tremolano
    const flick = (k: number) => 0.8 + Math.sin(t * 0.07 + k) * 0.08 + Math.sin(t * 0.21 + k * 3) * 0.06;
    const lights: [number, number, number][] = [
      [w * 0.12, h * 0.75, 0],
      [w * 0.88, h * 0.75, 2],
      [w * 0.5, h * 1.05, 4],
    ];
    for (const [lx, ly, k] of lights) {
      const r = Math.max(w, h) * 0.45 * flick(k);
      const lg = c.createRadialGradient(lx, ly, 0, lx, ly, r);
      lg.addColorStop(0, night ? 'rgba(80,90,160,0.14)' : 'rgba(255,170,80,0.16)');
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = lg;
      c.fillRect(0, 0, w, h);
    }

    // braci
    if (embers.length < (night ? 25 : 60) && Math.random() < 0.4) embers.push(spawn());
    for (let i = embers.length - 1; i >= 0; i--) {
      const e = embers[i];
      e.life++;
      e.x += e.vx + Math.sin((e.life + i) * 0.03) * 0.25;
      e.y += e.vy;
      const a = Math.max(0, 1 - e.life / e.max);
      c.fillStyle = night ? `rgba(170,190,255,${a * 0.5})` : `rgba(255,${150 + Math.floor(a * 80)},60,${a * 0.8})`;
      c.beginPath();
      c.arc(e.x, e.y, e.r, 0, Math.PI * 2);
      c.fill();
      if (e.life > e.max || e.y < -10) embers.splice(i, 1);
    }

    // vignetta
    const v = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.7)');
    c.fillStyle = v;
    c.fillRect(0, 0, w, h);

    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  return { setNight: (n: boolean) => (night = n) };
}
