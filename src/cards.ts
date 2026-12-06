// Carte disegnate a mano su canvas, senza immagini esterne.

export type CardKind =
  | 'retro' | 'fedele' | 'traditore' | 'scudo' | 'pugnale' | 'oro'
  | 'sabotaggio' | 'missione' | 'voto' | 'lettera' | 'morte' | 'vuoto' | 'bot' | 'lanterna' | 'evento';

export interface CardOpts {
  title?: string;
  subtitle?: string;
  disabled?: boolean;
}

export const CARD_W = 200;
export const CARD_H = 300;

const SERIF = '"Cinzel", "Trajan Pro", Georgia, serif';
const GOLD = '#d4af6a';
const DARK = '#1a1410';

type Ctx = CanvasRenderingContext2D;

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

function parchment(c: Ctx, tint = '#efe2c4') {
  const g = c.createRadialGradient(CARD_W / 2, CARD_H / 2, 30, CARD_W / 2, CARD_H / 2, 200);
  g.addColorStop(0, tint);
  g.addColorStop(1, '#b89a6a');
  roundRect(c, 0, 0, CARD_W, CARD_H, 14);
  c.fillStyle = g;
  c.fill();
  // macchie della carta
  c.save();
  c.clip();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(90,60,20,${0.02 + rnd() * 0.04})`;
    c.beginPath();
    c.arc(rnd() * CARD_W, rnd() * CARD_H, 4 + rnd() * 22, 0, Math.PI * 2);
    c.fill();
  }
  c.restore();
}

function darkFace(c: Ctx, a: string, b: string) {
  const g = c.createLinearGradient(0, 0, 0, CARD_H);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  roundRect(c, 0, 0, CARD_W, CARD_H, 14);
  c.fillStyle = g;
  c.fill();
}

function border(c: Ctx, color: string) {
  c.strokeStyle = color;
  c.lineWidth = 2;
  roundRect(c, 8, 8, CARD_W - 16, CARD_H - 16, 10);
  c.stroke();
  c.lineWidth = 0.8;
  roundRect(c, 13, 13, CARD_W - 26, CARD_H - 26, 8);
  c.stroke();
  // fregi agli angoli
  const corners: [number, number, number][] = [
    [20, 20, 0], [CARD_W - 20, 20, Math.PI / 2], [CARD_W - 20, CARD_H - 20, Math.PI], [20, CARD_H - 20, -Math.PI / 2],
  ];
  for (const [x, y, r] of corners) {
    c.save();
    c.translate(x, y);
    c.rotate(r);
    c.beginPath();
    c.moveTo(0, 12);
    c.quadraticCurveTo(0, 0, 12, 0);
    c.moveTo(3, 6);
    c.arc(4, 4, 2, 0, Math.PI * 2);
    c.stroke();
    c.restore();
  }
}

function title(c: Ctx, text: string, color: string, y = CARD_H - 44, size = 17) {
  c.fillStyle = color;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  let s = size;
  c.font = `700 ${s}px ${SERIF}`;
  while (c.measureText(text).width > CARD_W - 40 && s > 9) {
    s--;
    c.font = `700 ${s}px ${SERIF}`;
  }
  c.fillText(text, CARD_W / 2, y);
}

function subtitle(c: Ctx, text: string, color: string, y = CARD_H - 24) {
  c.fillStyle = color;
  c.font = `italic 11px Georgia, serif`;
  c.textAlign = 'center';
  c.fillText(text, CARD_W / 2, y, CARD_W - 40);
}

function wrapText(c: Ctx, text: string, x: number, y: number, maxW: number, lh: number) {
  const words = text.split(' ');
  let line = '';
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (c.measureText(test).width > maxW && line) {
      c.fillText(line, x, y);
      line = w;
      y += lh;
    } else line = test;
  }
  if (line) c.fillText(line, x, y);
}

// ---------- Emblemi ----------

function emblemTable(c: Ctx, cx: number, cy: number, r: number, color: string) {
  c.strokeStyle = color;
  c.lineWidth = 2;
  c.beginPath();
  c.arc(cx, cy, r, 0, Math.PI * 2);
  c.stroke();
  c.beginPath();
  c.arc(cx, cy, r * 0.55, 0, Math.PI * 2);
  c.stroke();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    c.beginPath();
    c.moveTo(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55);
    c.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    c.stroke();
    c.fillStyle = color;
    c.beginPath();
    c.arc(cx + Math.cos(a) * r * 1.18, cy + Math.sin(a) * r * 1.18, 3.2, 0, Math.PI * 2);
    c.fill();
  }
  c.beginPath();
  c.arc(cx, cy, 5, 0, Math.PI * 2);
  c.fill();
}

function shieldPath(c: Ctx, cx: number, cy: number, w: number, h: number) {
  c.beginPath();
  c.moveTo(cx - w / 2, cy - h / 2);
  c.lineTo(cx + w / 2, cy - h / 2);
  c.lineTo(cx + w / 2, cy);
  c.quadraticCurveTo(cx + w / 2, cy + h * 0.35, cx, cy + h / 2);
  c.quadraticCurveTo(cx - w / 2, cy + h * 0.35, cx - w / 2, cy);
  c.closePath();
}

function emblemShield(c: Ctx, cx: number, cy: number) {
  const g = c.createLinearGradient(cx - 50, cy - 60, cx + 50, cy + 60);
  g.addColorStop(0, '#e9eef2');
  g.addColorStop(0.5, '#8a97a3');
  g.addColorStop(1, '#4b5560');
  shieldPath(c, cx, cy, 100, 120);
  c.fillStyle = g;
  c.fill();
  c.strokeStyle = '#3a2f20';
  c.lineWidth = 3;
  c.stroke();
  shieldPath(c, cx, cy, 80, 98);
  c.strokeStyle = GOLD;
  c.lineWidth = 2;
  c.stroke();
  c.fillStyle = '#7a1c1c';
  c.fillRect(cx - 6, cy - 38, 12, 70);
  c.fillRect(cx - 30, cy - 14, 60, 12);
}

function emblemFaithful(c: Ctx, cx: number, cy: number) {
  // un cuore-fiamma dentro uno stemma
  shieldPath(c, cx, cy, 104, 124);
  c.fillStyle = '#23402f';
  c.fill();
  c.strokeStyle = GOLD;
  c.lineWidth = 3;
  c.stroke();
  const g = c.createRadialGradient(cx, cy + 10, 4, cx, cy, 44);
  g.addColorStop(0, '#fff3c4');
  g.addColorStop(0.5, '#f0b54a');
  g.addColorStop(1, 'rgba(200,80,20,0)');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(cx, cy - 40);
  c.bezierCurveTo(cx + 30, cy - 5, cx + 26, cy + 30, cx, cy + 34);
  c.bezierCurveTo(cx - 26, cy + 30, cx - 30, cy - 5, cx, cy - 40);
  c.fill();
}

function emblemTraitor(c: Ctx, cx: number, cy: number) {
  // cappuccio nero con occhi rossi
  c.fillStyle = '#060404';
  c.beginPath();
  c.moveTo(cx - 62, cy + 70);
  c.quadraticCurveTo(cx - 58, cy - 20, cx - 30, cy - 52);
  c.quadraticCurveTo(cx, cy - 80, cx + 30, cy - 52);
  c.quadraticCurveTo(cx + 58, cy - 20, cx + 62, cy + 70);
  c.closePath();
  c.fill();
  c.fillStyle = '#000';
  c.beginPath();
  c.ellipse(cx, cy - 8, 26, 34, 0, 0, Math.PI * 2);
  c.fill();
  c.shadowColor = '#ff2a2a';
  c.shadowBlur = 12;
  c.fillStyle = '#ff3b3b';
  c.beginPath();
  c.ellipse(cx - 10, cy - 10, 4.5, 2.2, 0.2, 0, Math.PI * 2);
  c.ellipse(cx + 10, cy - 10, 4.5, 2.2, -0.2, 0, Math.PI * 2);
  c.fill();
  c.shadowBlur = 0;
}

function emblemDagger(c: Ctx, cx: number, cy: number) {
  c.save();
  c.translate(cx, cy);
  c.rotate(-0.2);
  const g = c.createLinearGradient(-8, 0, 8, 0);
  g.addColorStop(0, '#f2f4f6');
  g.addColorStop(1, '#7d8792');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, -78);
  c.lineTo(10, 10);
  c.lineTo(-10, 10);
  c.closePath();
  c.fill();
  c.fillStyle = GOLD;
  c.fillRect(-28, 10, 56, 8);
  c.fillStyle = '#4a2a14';
  c.fillRect(-6, 18, 12, 36);
  c.fillStyle = GOLD;
  c.beginPath();
  c.arc(0, 60, 8, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

function coin(c: Ctx, x: number, y: number, r: number, cracked = false) {
  const g = c.createRadialGradient(x - r / 3, y - r / 3, 2, x, y, r);
  g.addColorStop(0, cracked ? '#b9b0a0' : '#fff1b8');
  g.addColorStop(0.6, cracked ? '#7a7062' : '#d9a93e');
  g.addColorStop(1, cracked ? '#4a4238' : '#8a6418');
  c.fillStyle = g;
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = cracked ? '#3a332a' : '#7a5410';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(x, y, r * 0.75, 0, Math.PI * 2);
  c.stroke();
}

function emblemGold(c: Ctx, cx: number, cy: number) {
  for (let i = 0; i < 5; i++) {
    c.fillStyle = '#8a6418';
    c.beginPath();
    c.ellipse(cx - 20, cy + 40 - i * 9, 30, 9, 0, 0, Math.PI * 2);
    c.fill();
    c.fillStyle = '#e0b04a';
    c.beginPath();
    c.ellipse(cx - 20, cy + 37 - i * 9, 30, 9, 0, 0, Math.PI * 2);
    c.fill();
  }
  coin(c, cx + 22, cy - 10, 32);
}

function emblemSabotage(c: Ctx, cx: number, cy: number) {
  coin(c, cx, cy, 52, true);
  c.strokeStyle = '#1a0a0a';
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(cx - 10, cy - 54);
  c.lineTo(cx + 6, cy - 18);
  c.lineTo(cx - 8, cy + 6);
  c.lineTo(cx + 12, cy + 30);
  c.lineTo(cx + 2, cy + 54);
  c.stroke();
  c.strokeStyle = '#a01818';
  c.lineWidth = 2;
  c.stroke();
}

function emblemLetter(c: Ctx, cx: number, cy: number) {
  c.fillStyle = '#efe2c4';
  c.strokeStyle = '#6a5330';
  c.lineWidth = 2;
  c.fillRect(cx - 62, cy - 40, 124, 80);
  c.strokeRect(cx - 62, cy - 40, 124, 80);
  c.beginPath();
  c.moveTo(cx - 62, cy - 40);
  c.lineTo(cx, cy + 8);
  c.lineTo(cx + 62, cy - 40);
  c.stroke();
  c.fillStyle = '#8b1a1a';
  c.beginPath();
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const r = i % 2 ? 15 : 18;
    c.lineTo(cx + Math.cos(a) * r, cy + 8 + Math.sin(a) * r);
  }
  c.closePath();
  c.fill();
  c.fillStyle = '#c94040';
  c.font = `700 14px ${SERIF}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('T', cx, cy + 9);
}

function emblemDeath(c: Ctx, cx: number, cy: number) {
  // candela spenta col fumo
  c.fillStyle = '#e8e0cc';
  c.fillRect(cx - 14, cy - 20, 28, 80);
  c.fillStyle = '#d7cdb4';
  c.fillRect(cx + 4, cy - 20, 10, 80);
  c.strokeStyle = '#222';
  c.lineWidth = 2;
  c.beginPath();
  c.moveTo(cx, cy - 20);
  c.lineTo(cx, cy - 30);
  c.stroke();
  c.strokeStyle = 'rgba(200,200,200,0.6)';
  c.lineWidth = 3;
  c.beginPath();
  c.moveTo(cx, cy - 32);
  c.bezierCurveTo(cx + 18, cy - 50, cx - 18, cy - 62, cx + 6, cy - 84);
  c.stroke();
  c.fillStyle = '#6b4a20';
  c.beginPath();
  c.ellipse(cx, cy + 62, 34, 9, 0, 0, Math.PI * 2);
  c.fill();
}

function emblemQuill(c: Ctx, cx: number, cy: number) {
  c.save();
  c.translate(cx, cy);
  c.rotate(0.5);
  c.fillStyle = '#f5f0e6';
  c.beginPath();
  c.moveTo(0, -50);
  c.quadraticCurveTo(20, -10, 2, 40);
  c.quadraticCurveTo(-14, -10, 0, -50);
  c.fill();
  c.strokeStyle = '#6a5330';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(0, -46);
  c.lineTo(2, 50);
  c.stroke();
  c.restore();
}

function emblemLantern(c: Ctx, cx: number, cy: number) {
  const glow = c.createRadialGradient(cx, cy + 6, 4, cx, cy + 6, 80);
  glow.addColorStop(0, 'rgba(255,214,120,0.85)');
  glow.addColorStop(1, 'rgba(255,170,60,0)');
  c.fillStyle = glow;
  c.beginPath();
  c.arc(cx, cy + 6, 80, 0, Math.PI * 2);
  c.fill();
  c.strokeStyle = GOLD;
  c.lineWidth = 3;
  c.beginPath();
  c.arc(cx, cy - 46, 12, Math.PI, 0);
  c.stroke();
  c.fillStyle = '#3a2a14';
  c.fillRect(cx - 26, cy - 40, 52, 8);
  c.fillRect(cx - 26, cy + 42, 52, 8);
  c.fillStyle = 'rgba(255,230,160,0.35)';
  c.fillRect(cx - 22, cy - 32, 44, 74);
  c.strokeStyle = '#3a2a14';
  c.lineWidth = 3;
  for (const x of [-22, 0, 22]) {
    c.beginPath();
    c.moveTo(cx + x, cy - 32);
    c.lineTo(cx + x, cy + 42);
    c.stroke();
  }
  c.fillStyle = '#fff3c4';
  c.beginPath();
  c.moveTo(cx, cy - 8);
  c.bezierCurveTo(cx + 10, cy + 8, cx + 8, cy + 24, cx, cy + 26);
  c.bezierCurveTo(cx - 8, cy + 24, cx - 10, cy + 8, cx, cy - 8);
  c.fill();
}

function emblemBot(c: Ctx, cx: number, cy: number) {
  // maschera veneziana: i bot recitano una parte
  c.fillStyle = '#e8dcc0';
  c.beginPath();
  c.moveTo(cx - 56, cy - 14);
  c.quadraticCurveTo(cx, cy - 46, cx + 56, cy - 14);
  c.quadraticCurveTo(cx + 46, cy + 30, cx, cy + 18);
  c.quadraticCurveTo(cx - 46, cy + 30, cx - 56, cy - 14);
  c.fill();
  c.strokeStyle = GOLD;
  c.lineWidth = 2;
  c.stroke();
  c.fillStyle = DARK;
  c.beginPath();
  c.ellipse(cx - 20, cy - 8, 12, 7, 0.15, 0, Math.PI * 2);
  c.ellipse(cx + 20, cy - 8, 12, 7, -0.15, 0, Math.PI * 2);
  c.fill();
}

// ---------- Rendering ----------

export function drawCard(canvas: HTMLCanvasElement, kind: CardKind, opts: CardOpts = {}) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = CARD_W * dpr;
  canvas.height = CARD_H * dpr;
  const c = canvas.getContext('2d')!;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, CARD_W, CARD_H);
  const cx = CARD_W / 2;
  const cy = CARD_H / 2 - 18;

  switch (kind) {
    case 'retro':
      darkFace(c, '#1f3328', '#0c1510');
      border(c, GOLD);
      emblemTable(c, cx, CARD_H / 2, 46, GOLD);
      title(c, 'IL TAVOLO', GOLD, 52, 15);
      title(c, 'ROTONDO', GOLD, CARD_H - 52, 15);
      break;
    case 'fedele':
      parchment(c);
      border(c, '#3a2f20');
      emblemFaithful(c, cx, cy);
      title(c, opts.title ?? 'FEDELE', '#23402f');
      subtitle(c, opts.subtitle ?? 'Smaschera i Traditori', '#4a3a24');
      break;
    case 'traditore':
      darkFace(c, '#3a0b0b', '#0d0303');
      border(c, '#a8323a');
      emblemTraitor(c, cx, cy);
      title(c, opts.title ?? 'TRADITORE', '#e8c8a0');
      subtitle(c, opts.subtitle ?? 'Uccidi. Menti. Sopravvivi.', '#c9a080');
      break;
    case 'scudo':
      parchment(c, '#e6e9ea');
      border(c, '#3a2f20');
      emblemShield(c, cx, cy);
      title(c, opts.title ?? 'SCUDO', '#2a2f36');
      subtitle(c, opts.subtitle ?? 'Ti salva da un omicidio', '#4a3a24');
      break;
    case 'pugnale':
      darkFace(c, '#2b2430', '#110d14');
      border(c, GOLD);
      emblemDagger(c, cx, cy);
      title(c, opts.title ?? 'PUGNALE', GOLD);
      subtitle(c, opts.subtitle ?? 'Il tuo voto vale doppio', '#cbb8a0');
      break;
    case 'oro':
      parchment(c, '#f6e7b8');
      border(c, '#6a4a10');
      emblemGold(c, cx, cy);
      title(c, opts.title ?? 'ORO', '#6a4a10');
      subtitle(c, opts.subtitle ?? 'Aggiungi al montepremi', '#4a3a24');
      break;
    case 'sabotaggio':
      darkFace(c, '#3a1616', '#140606');
      border(c, '#a8323a');
      emblemSabotage(c, cx, cy);
      title(c, opts.title ?? 'SABOTAGGIO', '#e8c8a0');
      subtitle(c, opts.subtitle ?? 'Solo i Traditori', '#c9a080');
      break;
    case 'missione': {
      parchment(c, '#eadbb6');
      border(c, '#3a2f20');
      emblemTable(c, cx, 92, 34, 'rgba(58,47,32,0.35)');
      title(c, opts.title ?? 'MISSIONE', '#3a2f20', 160, 15);
      c.fillStyle = '#4a3a24';
      c.font = 'italic 12px Georgia, serif';
      c.textAlign = 'center';
      wrapText(c, opts.subtitle ?? '', cx, 190, CARD_W - 44, 16);
      break;
    }
    case 'evento': {
      darkFace(c, '#1c2430', '#0a0d12');
      border(c, GOLD);
      // luna e torre stilizzate
      const mg = c.createRadialGradient(cx + 30, 70, 4, cx + 30, 70, 46);
      mg.addColorStop(0, 'rgba(255,244,214,0.95)');
      mg.addColorStop(0.45, 'rgba(240,220,170,0.6)');
      mg.addColorStop(1, 'rgba(240,220,170,0)');
      c.fillStyle = mg;
      c.beginPath();
      c.arc(cx + 30, 70, 46, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#05070b';
      c.fillRect(cx - 52, 70, 34, 110);
      c.beginPath();
      c.moveTo(cx - 58, 72);
      c.lineTo(cx - 35, 40);
      c.lineTo(cx - 12, 72);
      c.fill();
      c.fillRect(cx - 18, 120, 70, 60);
      c.fillStyle = '#e8c070';
      c.fillRect(cx - 40, 100, 8, 12);
      title(c, opts.title ?? 'EVENTO', GOLD, 200, 15);
      c.fillStyle = '#cbb8a0';
      c.font = 'italic 11px Georgia, serif';
      c.textAlign = 'center';
      wrapText(c, opts.subtitle ?? '', cx, 224, CARD_W - 44, 14);
      break;
    }
    case 'voto':
      parchment(c);
      border(c, '#3a2f20');
      emblemQuill(c, cx, cy - 10);
      title(c, opts.title ?? '', '#7a1c1c', CARD_H - 70, 20);
      subtitle(c, opts.subtitle ?? '', '#4a3a24', CARD_H - 40);
      break;
    case 'lettera':
      darkFace(c, '#2a1f14', '#0f0a06');
      border(c, GOLD);
      emblemLetter(c, cx, cy);
      title(c, opts.title ?? 'LETTERA', GOLD);
      subtitle(c, opts.subtitle ?? '', '#cbb8a0');
      break;
    case 'morte':
      darkFace(c, '#1c1c22', '#08080a');
      border(c, '#77777f');
      emblemDeath(c, cx, cy + 10);
      title(c, opts.title ?? '', '#d8d8de');
      subtitle(c, opts.subtitle ?? 'assassinato nella notte', '#9a9aa4');
      break;
    case 'vuoto':
      parchment(c);
      border(c, '#3a2f20');
      emblemTable(c, cx, cy, 40, 'rgba(58,47,32,0.25)');
      title(c, opts.title ?? '', '#3a2f20');
      subtitle(c, opts.subtitle ?? '', '#4a3a24');
      break;
    case 'lanterna':
      darkFace(c, '#2a2214', '#0e0b06');
      border(c, GOLD);
      emblemLantern(c, cx, cy);
      title(c, opts.title ?? 'LANTERNA', GOLD);
      subtitle(c, opts.subtitle ?? 'Illumina due persone', '#cbb8a0');
      break;
    case 'bot':
      darkFace(c, '#22303a', '#0c1218');
      border(c, GOLD);
      emblemBot(c, cx, cy);
      title(c, opts.title ?? '', GOLD);
      subtitle(c, opts.subtitle ?? 'giocatore automatico', '#cbb8a0');
      break;
  }

  if (opts.disabled) {
    roundRect(c, 0, 0, CARD_W, CARD_H, 14);
    c.fillStyle = 'rgba(10,8,6,0.6)';
    c.fill();
    c.strokeStyle = 'rgba(200,60,60,0.8)';
    c.lineWidth = 5;
    c.beginPath();
    c.moveTo(30, 30);
    c.lineTo(CARD_W - 30, CARD_H - 30);
    c.stroke();
  }
}

/** Una carta che si gira: retro e fronte su due canvas. */
export function makeFlipCard(front: CardKind, opts: CardOpts = {}, back: CardKind = 'retro', backOpts: CardOpts = {}) {
  const el = document.createElement('div');
  el.className = 'card';
  const inner = document.createElement('div');
  inner.className = 'card-inner';
  const b = document.createElement('canvas');
  b.className = 'card-face card-back';
  const f = document.createElement('canvas');
  f.className = 'card-face card-front';
  drawCard(b, back, backOpts);
  drawCard(f, front, opts);
  inner.append(b, f);
  el.append(inner);
  return {
    el,
    flip: () => {
      if (el.classList.contains('flipped')) return;
      el.classList.add('flipped');
      // a metà rotazione la carta "esplode" nel suo effetto
      setTimeout(() => window.dispatchEvent(new CustomEvent('cardflip', { detail: { el, kind: front } })), 330);
    },
    isFlipped: () => el.classList.contains('flipped'),
  };
}

export function makeCard(kind: CardKind, opts: CardOpts = {}) {
  const el = document.createElement('div');
  el.className = 'card static';
  const cv = document.createElement('canvas');
  cv.className = 'card-face';
  drawCard(cv, kind, opts);
  el.append(cv);
  return el;
}
