// Le scelte segrete di un giocatore, descritte come dati.
// Lo stesso renderer le mostra sullo schermo del tavolo (passa e gioca)
// o sul telefono del giocatore (stanza online).
import { makeCard, makeFlipCard, CardKind } from './cards';
import { icon } from './icons';
import { sfxFlip, sfxBell, sfxCoin, sfxHeart } from './audio';
import {
  h, render, button, clicked, heading, chooseOpt, chooseCard, privateDone, refit, sleep, act, Opt,
} from './ui';

export interface Line {
  text: string;
  cls?: string;
  /** icona disegnata davanti al testo */
  icon?: string;
}

export interface CardSpec {
  kind: CardKind;
  title?: string;
  sub?: string;
  /** la carta si gira davanti al giocatore */
  flip?: boolean;
}

export type Req =
  /** il ruolo: la carta si gira al tocco */
  | { t: 'role'; role: 'fedele' | 'traditore'; mates: string[] }
  /** carta missione Oro/Sabotaggio */
  | { t: 'card'; title: string; note?: string; canSabotage: boolean }
  /** minigioco della lancetta: ritorna la precisione 0..1 */
  | { t: 'timing'; title: string; traitor: boolean }
  /** indovinello: ritorna la risposta scelta */
  | { t: 'riddle'; title: string; q: string; options: string[]; traitor: boolean }
  /** memoria: ritorna il punteggio 0..1 */
  | { t: 'memory'; title: string; seq: string[]; runes: string[]; traitor: boolean }
  /** informazione privata con una carta: si chiude con "Fatto" */
  | { t: 'reveal'; title: string; card?: CardSpec; lines: Line[]; done?: string }
  /** scegli una persona (eventualmente col pugnale) */
  | { t: 'pick'; title: string; sub?: string; label: string; options: Opt[]; lines?: Line[]; cards?: CardSpec[]; dagger?: boolean }
  /** scegli tra opzioni testuali */
  | { t: 'choice'; title: string; sub?: string; lines?: Line[]; card?: CardSpec; options: { value: string; label: string; cls?: string; icon?: string }[] };

export type PickRes = { id: number; dagger: boolean };

const lines = (ls?: Line[]) => (ls ?? []).map((l) => h('p', l.cls ?? 'story', l.icon ? icon(l.icon) : null, l.icon ? ' ' : null, l.text));

function cardEl(c: CardSpec) {
  if (c.flip) {
    const f = makeFlipCard(c.kind, { title: c.title, subtitle: c.sub });
    setTimeout(() => {
      f.flip();
      sfxFlip();
    }, 350);
    return f.el;
  }
  return makeCard(c.kind, { title: c.title, subtitle: c.sub });
}

/** Mostra la richiesta e aspetta la risposta del giocatore `name`. */
export async function renderRequest(name: string, req: Req): Promise<unknown> {
  switch (req.t) {
    case 'role': {
      const card = makeFlipCard(req.role, {});
      const info = h('div', 'private-info');
      const tap = h('p', 'hint', 'Tocca la carta per girarla');
      render(heading(name, 'La tua carta'), card.el, tap, info);
      await clicked(card.el);
      card.flip();
      sfxFlip();
      tap.remove();
      if (req.role === 'traditore') {
        sfxBell(true);
        info.append(
          h('p', 'story red', req.mates.length ? `I tuoi compagni nelle ombre: ${req.mates.join(', ')}.` : 'Sei l\'unico Traditore. Nessuno deve saperlo.'),
          h('p', 'hint', 'Di notte sceglierete chi uccidere. In missione puoi sabotare.'),
        );
      } else {
        info.append(h('p', 'story', 'Sei Fedele. Trova i Traditori prima che trovino te.'));
      }
      refit();
      await sleep(500);
      await privateDone();
      return null;
    }
    case 'card': {
      const choice = chooseCard<'oro' | 'sabotaggio'>([
        { value: 'oro', kind: 'oro' },
        { value: 'sabotaggio', kind: 'sabotaggio', disabled: !req.canSabotage },
      ]);
      render(heading(name, req.title), req.note ? h('p', 'story', req.note) : null,
        h('p', 'hint', 'Scegli una carta. Nessuno la vedrà direttamente.'), choice.el);
      return choice.done;
    }
    case 'timing':
      return timingGame(name, req.title, req.traitor);
    case 'riddle':
      return new Promise<string>((resolve) => {
        const list = h('div', 'opt-list');
        for (const o of req.options) {
          const b = button(o, 'opt');
          b.addEventListener('click', () => resolve(o), { once: true });
          list.append(b);
        }
        render(heading(name, req.title), h('p', 'riddle', `«${req.q}»`), list,
          req.traitor ? h('p', 'hint red', 'Puoi sbagliare apposta… ma la risposta sarà letta davanti a tutti.') : h('p', 'hint', 'La tua risposta sarà letta davanti a tutti.'));
      });
    case 'memory':
      return memoryGame(name, req.title, req.seq, req.runes, req.traitor);
    case 'reveal':
      render(heading(name, req.title), req.card ? cardEl(req.card) : null, ...lines(req.lines));
      await privateDone(req.done);
      return null;
    case 'pick': {
      let dagger = false;
      const extras: HTMLElement[] = [];
      if (req.dagger) {
        const t = button('Usa il Pugnale: voto doppio', 'btn small ghost');
        t.addEventListener('click', () => {
          dagger = !dagger;
          t.classList.toggle('active', dagger);
          t.textContent = dagger ? 'Pugnale pronto: voto doppio' : 'Usa il Pugnale: voto doppio';
          if (dagger) t.prepend(icon('dagger'), ' ');
        });
        extras.push(h('div', 'dagger', makeCard('pugnale'), t));
      }
      const ch = chooseOpt(req.options, req.label);
      const cards = req.cards?.length ? h('div', 'card-row', ...req.cards.map(cardEl)) : null;
      render(heading(name, req.title), cards, ...lines(req.lines), ...extras, ch.el);
      const id = await ch.done;
      sfxFlip();
      return { id, dagger } satisfies PickRes;
    }
    case 'choice':
      return new Promise<string>((resolve) => {
        const many = req.options.length > 2;
        const btns = req.options.map((o) => {
          const b = button(o.label, many ? `opt ${o.cls === 'ghost' ? 'opt-ghost' : ''}` : `btn ${o.cls ?? ''}`);
          if (o.icon) b.prepend(icon(o.icon), ' ');
          b.addEventListener('click', () => resolve(o.value), { once: true });
          return b;
        });
        render(heading(name, req.sub ?? req.title), req.card ? cardEl(req.card) : null, ...lines(req.lines),
          btns.length <= 2 ? h('div', 'row', ...btns) : h('div', 'opt-list', ...btns));
      });
  }
}

/**
 * Minigioco della missione: ferma la lancetta nella zona d'oro.
 * Più sei preciso, più oro porti. Un Traditore può sbagliare apposta.
 */
export function timingGame(name: string, title: string, traitor: boolean): Promise<number> {
  return new Promise((resolve) => {
    const track = h('div', 'tg-track');
    const needle = h('div', 'tg-needle');
    track.append(h('div', 'tg-zone'), h('div', 'tg-sweet'), needle);
    const verdict = h('p', 'big', '');
    const stop = button('FERMA!');
    const roleHint = traitor
      ? h('p', 'hint red', 'Sei un Traditore: puoi anche sbagliare apposta. Nessuno vedrà chi.')
      : h('p', 'hint', 'Più vicino al centro, più oro porti al montepremi.');
    render(heading(name, title), h('p', 'story', 'Ferma la lancetta nella zona d\'oro.'), track, verdict, roleHint, stop);
    // velocità diversa ogni volta, accelera mentre aspetti
    let pos = Math.random();
    let dir = Math.random() < 0.5 ? 1 : -1;
    let speed = 0.55 + Math.random() * 0.35;
    let last = performance.now();
    let running = true;
    const frame = (now: number) => {
      if (!running) return;
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      speed += dt * 0.08;
      pos += dir * speed * dt;
      if (pos > 1) { pos = 2 - pos; dir = -1; }
      if (pos < 0) { pos = -pos; dir = 1; }
      needle.style.left = `${pos * 100}%`;
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    const finish = async () => {
      if (!running) return;
      running = false;
      const off = Math.abs(pos - 0.5);
      const q = off < 0.05 ? 1 : off < 0.15 ? 0.75 : off < 0.28 ? 0.45 : 0.15;
      const label = q === 1 ? 'Perfetto!' : q >= 0.75 ? 'Ottimo' : q >= 0.45 ? 'Così così' : 'Mancato…';
      verdict.textContent = `${label} ${Math.round(q * 100)}%`;
      verdict.className = `big ${q >= 0.75 ? 'gold' : q < 0.45 ? 'red' : ''}`;
      if (q >= 0.75) sfxCoin();
      else sfxHeart();
      stop.disabled = true;
      await sleep(1100);
      resolve(q);
    };
    stop.addEventListener('click', finish);
    track.addEventListener('pointerdown', finish);
  });
}

export function memoryGame(name: string, title: string, seq: string[], runes: string[], traitor: boolean): Promise<number> {
  return new Promise((resolve) => {
    const show = h('div', 'runes', ...seq.map((r) => h('span', 'rune', icon(r))));
    const info = h('p', 'story', 'Memorizza la sequenza…');
    render(heading(name, title), info, show,
      traitor ? h('p', 'hint red', 'Puoi sbagliare apposta… ma il punteggio sarà pubblico.') : h('p', 'hint', 'Il tuo punteggio sarà pubblico.'));
    setTimeout(() => {
      const typed: string[] = [];
      const slots = h('div', 'runes', ...seq.map(() => h('span', 'rune empty', '·')));
      const pad = h('div', 'rune-pad', ...runes.map((r) => {
        const b = button('', 'rune-btn');
        b.append(icon(r));
        b.setAttribute('aria-label', r);
        b.addEventListener('click', () => {
          if (typed.length >= seq.length) return;
          typed.push(r);
          const slot = slots.children[typed.length - 1] as HTMLElement;
          slot.replaceChildren(icon(r));
          slot.classList.remove('empty');
          sfxFlip();
          if (typed.length === seq.length) {
            const score = typed.filter((t, i) => t === seq[i]).length / seq.length;
            info.textContent = `Punteggio: ${Math.round(score * 5)}/5`;
            info.className = `big ${score >= 0.8 ? 'gold' : score < 0.5 ? 'red' : ''}`;
            setTimeout(() => resolve(score), 1100);
          }
        });
        return b;
      }));
      info.textContent = 'Ripeti la sequenza:';
      show.replaceWith(slots);
      slots.after(pad);
      refit();
    }, 2600);
  });
}

export { act };
