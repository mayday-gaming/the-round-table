// Icone disegnate a tratto (SVG), nello stile delle carte. Niente emoji.

const P: Record<string, string> = {
  scroll: '<path d="M7 4h10a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H8"/><path d="M8 20a2 2 0 0 1-2-2V6a2 2 0 0 0-2-2h3"/><path d="M10 9h6M10 13h6M10 17h4"/>',
  sound: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a8 8 0 0 1 0 11"/>',
  mute: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M17 9l5 6M22 9l-5 6"/>',
  search: '<circle cx="10.5" cy="10.5" r="6"/><path d="M15 15l5 5"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/>',
  shield: '<path d="M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z"/>',
  hand: '<path d="M8 13V5.5a1.5 1.5 0 0 1 3 0V12M11 11V4.5a1.5 1.5 0 0 1 3 0V12M14 11.5V6a1.5 1.5 0 0 1 3 0v8c0 4-2.5 7-6.5 7S5 18.5 4.5 16l-1-3.5a1.5 1.5 0 0 1 2.8-1L8 14"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18h2"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4.5-6 8-6s7 2 8 6"/>',
  mask: '<path d="M4 5h16v5a8 8 0 0 1-16 0z"/><path d="M8.5 10h2M13.5 10h2"/><path d="M9 14.5c1.8 1.3 4.2 1.3 6 0"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  pact: '<path d="M3 12l4-4 4 2 3-3 7 5-6 6-3-2-2 2-3-2z"/><path d="M11 10l3 3"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.3-1 .9-1 1.7v.5"/><path d="M12 17.5v.01"/>',
  swords: '<path d="M4 4l10 10M4 4h4M4 4v4"/><path d="M20 4L10 14M20 4h-4M20 4v4"/><path d="M7 17l3-3M17 17l-3-3M5 19l2-2M19 19l-2-2"/>',
  warning: '<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.01"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.8 3h10.4A2 2 0 0 0 19 18l-5-9V3"/><path d="M7.5 14h9"/>',
  key: '<circle cx="7.5" cy="15.5" r="4"/><path d="M10.5 12.5L20 3M16 7l3 3M14 9l2 2"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/>',
  dagger: '<path d="M12 2l2 3v9h-4V5z"/><path d="M8 14h8M12 14v5M10.5 21h3"/>',
  candle: '<path d="M9 10h6v11H9z"/><path d="M12 10V8"/><path d="M12 3c1.5 2 2 3 0 5-2-2-1.5-3 0-5z"/>',
  sleep: '<path d="M20 14.5A8.5 8.5 0 1 1 9.5 4a7 7 0 0 0 10.5 10.5z"/><path d="M15 3h3l-3 3h3"/>',
  boat: '<path d="M3 15h18l-3 5H6z"/><path d="M12 3v12M12 3l6 9h-6"/>',
  check: '<path d="M4 12.5l5 5L20 6"/>',
  cross: '<path d="M6 6l12 12M18 6L6 18"/>',
  rotate: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v5h-5"/>',
  table: '<circle cx="12" cy="12" r="5"/><circle cx="12" cy="3.5" r="1.3"/><circle cx="12" cy="20.5" r="1.3"/><circle cx="3.5" cy="12" r="1.3"/><circle cx="20.5" cy="12" r="1.3"/><circle cx="6" cy="6" r="1.3"/><circle cx="18" cy="18" r="1.3"/><circle cx="18" cy="6" r="1.3"/><circle cx="6" cy="18" r="1.3"/>',
  // simboli della prova di memoria
  sword: '<path d="M20 4l-9 9M20 4h-4M20 4v4"/><path d="M8 12l4 4M6.5 14.5l3 3M4 20l3.5-3.5"/>',
  crown: '<path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 11H5z"/>',
  paw: '<circle cx="7" cy="9" r="2"/><circle cx="12" cy="6.5" r="2"/><circle cx="17" cy="9" r="2"/><path d="M8 17c0-3 2-5 4-5s4 2 4 5c0 2-2 3-4 3s-4-1-4-3z"/>',
};

export type IconName = keyof typeof P;

/** Un'icona come elemento inline (eredita il colore del testo). */
export function icon(name: string, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = `ico ${cls}`;
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${P[name] ?? P.question}</svg>`;
  return s;
}

/** Icona + testo, per righe e pulsanti. */
export function withIcon(name: string, text: string, cls = ''): HTMLSpanElement {
  const s = document.createElement('span');
  s.className = `with-ico ${cls}`;
  s.append(icon(name), document.createTextNode(text));
  return s;
}
