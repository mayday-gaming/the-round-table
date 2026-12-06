// Helper DOM condivisi tra schermo del tavolo (host) e telefoni (client).
import { makeCard, CardKind } from './cards';
import { sfxFlip } from './audio';

export type Child = Node | string | null | undefined | false;

export const stage = (): HTMLElement => document.getElementById('stage')!;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const c of children) if (c) e.append(c);
  return e;
}

/** È un pulsante (o una riga di soli pulsanti) da mettere nella barra azioni in basso? */
function isAction(n: Child): n is HTMLElement {
  if (!(n instanceof HTMLElement)) return false;
  if (n instanceof HTMLButtonElement) return n.classList.contains('btn');
  return n.classList.contains('row') && [...n.children].every((c) => c instanceof HTMLButtonElement);
}

let statusHook: () => void = () => undefined;
/** Chi aggiorna la barra in alto (host: stato della partita; telefono: stato del giocatore). */
export function setStatusHook(fn: () => void) {
  statusHook = fn;
}

/**
 * Ogni schermata occupa esattamente lo schermo: contenuto al centro (scorre solo
 * dentro se serve) e pulsanti principali fissi in basso, sotto il pollice.
 */
export function render(...children: Child[]) {
  const st = stage();
  st.replaceChildren();
  const list = children.filter(Boolean) as (Node | string)[];
  const actions: HTMLElement[] = [];
  while (list.length && isAction(list[list.length - 1] as Child)) actions.unshift(list.pop() as HTMLElement);
  const body = h('div', 'body', ...list);
  // ingresso a cascata degli elementi della schermata
  [...body.children].forEach((c, i) => (c as HTMLElement).style.setProperty('--i', String(Math.min(i, 8))));
  const bar = h('div', 'actions', ...actions);
  const wrap = h('div', 'screen', body, bar);
  st.append(wrap);
  statusHook();
  requestAnimationFrame(() => fitBody(body));
  return wrap;
}

/** Aggiunge pulsanti alla barra in basso della schermata corrente. */
export function act(...btns: HTMLElement[]) {
  stage().querySelector('.actions')?.append(...btns);
  refit();
}

export function refit() {
  const body = stage().querySelector<HTMLElement>('.body');
  if (body) requestAnimationFrame(() => fitBody(body));
}

/** Se il contenuto non entra, il corpo diventa scorrevole e allineato in alto. */
function fitBody(body: HTMLElement) {
  body.classList.toggle('overflow', body.scrollHeight > body.clientHeight + 2);
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export function button(label: string, cls = 'btn'): HTMLButtonElement {
  const b = h('button', cls, label);
  b.type = 'button';
  return b;
}

export function clicked(b: HTMLElement): Promise<void> {
  return new Promise((res) => b.addEventListener('click', () => res(), { once: true }));
}

export function heading(text: string, sub?: string) {
  return h('header', 'heading', h('h1', '', text), sub ? h('p', 'sub', sub) : null);
}

export interface Opt {
  id: number;
  name: string;
}

/** Lista di nomi come pulsanti: ritorna l'id scelto. */
export function chooseOpt(options: Opt[], label: string): { el: HTMLElement; done: Promise<number> } {
  let resolve!: (n: number) => void;
  const done = new Promise<number>((r) => (resolve = r));
  const list = h('div', 'choices');
  for (const o of options) {
    const b = button(o.name, 'choice');
    b.addEventListener('click', () => resolve(o.id), { once: true });
    list.append(b);
  }
  return { el: h('div', 'choose', h('p', 'label', label), list), done };
}

/** Carte come scelta (es. Oro / Sabotaggio). */
export function chooseCard<T extends string>(options: { value: T; kind: CardKind; disabled?: boolean }[]): { el: HTMLElement; done: Promise<T> } {
  let resolve!: (v: T) => void;
  const done = new Promise<T>((r) => (resolve = r));
  const row = h('div', 'card-row');
  for (const o of options) {
    const c = makeCard(o.kind, { disabled: o.disabled });
    if (!o.disabled) {
      c.classList.add('pickable');
      c.addEventListener('click', () => {
        sfxFlip();
        resolve(o.value);
      }, { once: true });
    }
    row.append(c);
  }
  return { el: row, done };
}

export async function privateDone(text = 'Fatto, copri lo schermo') {
  const b = button(text, 'btn ghost');
  act(b);
  await clicked(b);
}
