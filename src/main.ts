import './style.css';
import {
  Game, Player, Seat, Ballot, MissionPlay, Mission, createGame, alive, aliveTraitors, byId,
  checkWinner, isFinal, resolveMission, tallyVotes, banish, nightMode, traitorsTarget,
  resolveMurder, resolveRecruit, topSuspects, finalOutcome, nextMission, defaultTraitors,
  shuffle, pick, MIN_PLAYERS, MAX_PLAYERS, Winner, MorningResult, squadSize, nextLeader, record, lanternCheck,
} from './game';
import {
  botMissionPlay, botSuspicionPick, botBallot, botMurderPick, botAcceptsRecruit, botEndVote,
  learnFromVote, learnFromWhispers, learnFromMurder, botIntuition, botSquad, learnFromMission,
  botLantern, botAnswer, evidence, Question,
} from './bots';
import { MISSIONS, MURDER_LINES, SHIELD_LINES, WHISPER_LINE, BOT_NAMES, BOT_TALK } from './data';
import { makeFlipCard, makeCard, CardKind } from './cards';
import { startBackground } from './bg';
import { startDrone, sfxFlip, sfxBell, sfxHeart, sfxCoin, setMuted, isMuted } from './audio';

const rng = Math.random;
const stage = document.getElementById('stage')!;
const bg = startBackground(document.getElementById('bg') as HTMLCanvasElement);

// ---------- piccoli helper DOM ----------

type Child = Node | string | null | undefined | false;

function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...children: Child[]): HTMLElementTagNameMap[K] {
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

/**
 * Ogni schermata occupa esattamente lo schermo: contenuto al centro (scorre solo
 * dentro se serve) e pulsanti principali fissi in basso, sotto il pollice.
 */
function render(...children: Child[]) {
  stage.replaceChildren();
  const list = children.filter(Boolean) as (Node | string)[];
  const actions: HTMLElement[] = [];
  while (list.length && isAction(list[list.length - 1] as Child)) actions.unshift(list.pop() as HTMLElement);
  const body = h('div', 'body', ...list);
  const bar = h('div', 'actions', ...actions);
  const wrap = h('div', 'screen', body, bar);
  stage.append(wrap);
  updateStatus();
  requestAnimationFrame(() => fitBody(body));
  return wrap;
}

/** Aggiunge pulsanti alla barra in basso della schermata corrente. */
function act(...btns: HTMLElement[]) {
  stage.querySelector('.actions')?.append(...btns);
  refit();
}

function refit() {
  const body = stage.querySelector<HTMLElement>('.body');
  if (body) requestAnimationFrame(() => fitBody(body));
}

/** Se il contenuto non entra, il corpo diventa scorrevole e allineato in alto. */
function fitBody(body: HTMLElement) {
  body.classList.toggle('overflow', body.scrollHeight > body.clientHeight + 2);
}

function updateStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  if (!game) {
    el.textContent = '';
    return;
  }
  el.replaceChildren(
    h('span', '', `Giorno ${game.round}`),
    h('span', 'dot', '·'),
    h('span', 'gold', `${game.pot.toLocaleString('it-IT')} €`),
    h('span', 'dot', '·'),
    h('span', '', `${alive(game).length} al tavolo`),
  );
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

function button(label: string, cls = 'btn'): HTMLButtonElement {
  const b = h('button', cls, label);
  b.type = 'button';
  return b;
}

function clicked(b: HTMLElement): Promise<void> {
  return new Promise((res) => b.addEventListener('click', () => res(), { once: true }));
}

function heading(text: string, sub?: string) {
  return h('header', 'heading', h('h1', '', text), sub ? h('p', 'sub', sub) : null);
}

function potBadge(_g: Game): null {
  updateStatus();
  return null;
}


/** Lista di nomi come pulsanti: ritorna l'id scelto. */
function choosePlayer(players: Player[], label: string): { el: HTMLElement; done: Promise<number> } {
  let resolve!: (n: number) => void;
  const done = new Promise<number>((r) => (resolve = r));
  const list = h('div', 'choices');
  for (const p of players) {
    const b = button(p.name, 'choice');
    b.addEventListener('click', () => resolve(p.id), { once: true });
    list.append(b);
  }
  return { el: h('div', 'choose', h('p', 'label', label), list), done };
}

/** Carte come scelta (es. Oro / Sabotaggio). */
function chooseCard<T extends string>(options: { value: T; kind: CardKind; disabled?: boolean }[]): { el: HTMLElement; done: Promise<T> } {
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

// ---------- stato della sessione ----------

let game: Game;
let humans: Player[] = [];
let discussionSeconds = 180;

const soloHuman = () => humans.filter((p) => p.alive).length <= 1 && humans.length <= 1;

/** Schermata "passa il telefono". Con un solo umano si salta. */
async function passTo(p: Player, why: string) {
  if (soloHuman()) return;
  const b = button(`Sono ${p.name}`);
  render(
    h('div', 'pass',
      h('div', 'pass-icon', '⟲'),
      h('p', 'pass-label', 'Passa il telefono a'),
      h('h1', 'pass-name', p.name),
      h('p', 'sub', why),
      h('p', 'hint', 'Gli altri distolgano lo sguardo.'),
    ),
    b,
  );
  await clicked(b);
  sfxFlip();
}

async function privateDone(text = 'Fatto, copri lo schermo') {
  const b = button(text, 'btn ghost');
  act(b);
  await clicked(b);
}

// ---------- SETUP ----------

interface SetupSeat extends Seat { el?: HTMLElement }

function loadSeats(): SetupSeat[] {
  try {
    const s = JSON.parse(localStorage.getItem('tavolo.seats') ?? 'null');
    if (Array.isArray(s) && s.length >= MIN_PLAYERS) return s;
  } catch { /* niente */ }
  return [
    { name: '', isBot: false },
    ...BOT_NAMES.slice(0, 6).map((name) => ({ name, isBot: true })),
  ];
}

function saveSeats(seats: Seat[]) {
  try {
    localStorage.setItem('tavolo.seats', JSON.stringify(seats));
  } catch { /* niente */ }
}

async function setup(): Promise<Game> {
  const seats = loadSeats();
  let traitorsChoice = 0; // 0 = automatico

  return new Promise((resolve) => {
    const list = h('div', 'seats');
    const counter = h('span', 'hint');
    const traitorSel = h('select', 'select');
    const timeSel = h('select', 'select');
    for (const [v, l] of [[60, '1 minuto'], [120, '2 minuti'], [180, '3 minuti'], [300, '5 minuti'], [0, 'Nessun timer']] as const) {
      const o = h('option', '', l);
      o.value = String(v);
      if (v === discussionSeconds) o.selected = true;
      timeSel.append(o);
    }
    const start = button('Siediti al tavolo');

    const refreshTraitors = () => {
      traitorSel.replaceChildren();
      const auto = h('option', '', `Automatico (${defaultTraitors(seats.length)})`);
      auto.value = '0';
      traitorSel.append(auto);
      const max = Math.max(1, Math.floor((seats.length - 1) / 2));
      for (let i = 1; i <= Math.min(4, max); i++) {
        const o = h('option', '', String(i));
        o.value = String(i);
        if (i === traitorsChoice) o.selected = true;
        traitorSel.append(o);
      }
    };

    const redraw = () => {
      list.replaceChildren();
      seats.forEach((s, i) => {
        const input = h('input', 'name-input');
        input.value = s.name;
        input.placeholder = s.isBot ? 'Nome del bot' : 'Nome giocatore';
        input.maxLength = 14;
        input.addEventListener('input', () => (s.name = input.value));
        const toggle = button(s.isBot ? '🎭 Bot' : '🙂 Amico', `tag ${s.isBot ? 'bot' : 'human'}`);
        toggle.addEventListener('click', () => {
          s.isBot = !s.isBot;
          if (s.isBot && !s.name) s.name = BOT_NAMES.find((n) => !seats.some((x) => x.name === n)) ?? 'Bot';
          redraw();
        });
        const del = button('✕', 'icon-btn');
        del.disabled = seats.length <= MIN_PLAYERS;
        del.addEventListener('click', () => {
          seats.splice(i, 1);
          redraw();
        });
        list.append(h('div', 'seat', toggle, input, del));
      });
      const nh = seats.filter((s) => !s.isBot).length;
      counter.textContent = `${seats.length} · ${nh} ${nh === 1 ? 'amico' : 'amici'}, ${seats.length - nh} bot`;
      addHuman.disabled = addBot.disabled = seats.length >= MAX_PLAYERS;
      refreshTraitors();
    };

    const addHuman = button('+ Amico', 'btn small');
    const addBot = button('+ Bot', 'btn small ghost');
    addHuman.addEventListener('click', () => {
      seats.push({ name: '', isBot: false });
      redraw();
    });
    addBot.addEventListener('click', () => {
      seats.push({ name: BOT_NAMES.find((n) => !seats.some((x) => x.name === n)) ?? 'Bot', isBot: true });
      redraw();
    });
    traitorSel.addEventListener('change', () => (traitorsChoice = Number(traitorSel.value)));
    timeSel.addEventListener('change', () => (discussionSeconds = Number(timeSel.value)));

    const err = h('p', 'error');
    start.addEventListener('click', () => {
      const clean = seats.map((s, i) => ({ name: s.name.trim() || (s.isBot ? `Bot ${i + 1}` : ''), isBot: s.isBot }));
      if (clean.some((s) => !s.name)) return void (err.textContent = 'Dai un nome a ogni amico.');
      const names = clean.map((s) => s.name.toLowerCase());
      if (new Set(names).size !== names.length) return void (err.textContent = 'Due giocatori hanno lo stesso nome.');
      if (!clean.some((s) => !s.isBot)) return void (err.textContent = 'Serve almeno un giocatore umano.');
      saveSeats(clean);
      startDrone();
      const t = traitorsChoice || defaultTraitors(clean.length);
      resolve(createGame(clean, t, rng));
    });

    const rules = button('Come si gioca', 'btn ghost small');
    rules.addEventListener('click', showRules);
    const scr = render(
      h('div', 'setup-head', makeCard('retro'), h('div', '',
        h('h1', 'setup-title', 'Il Tavolo Rotondo'),
        h('p', 'sub', 'Fedeli contro Traditori. Amici e bot, un solo telefono.'),
      )),
      h('div', 'panel seats-panel',
        h('div', 'panel-head', h('h2', '', 'Al tavolo'), counter),
        list,
        h('div', 'row tight', addHuman, addBot),
      ),
      h('div', 'panel settings',
        h('label', 'field', h('span', '', 'Traditori'), traitorSel),
        h('label', 'field', h('span', '', 'Discussione'), timeSel),
      ),
      err,
      h('div', 'row', rules, start),
    );
    scr.classList.add('setup');
    redraw();
  });
}

function showRules() {
  const close = button('Ho capito', 'btn small');
  const overlay = h('div', 'overlay',
    h('div', 'notebook',
      h('h2', '', 'Come si gioca'),
      h('ol', 'rules-list',
      h('li', '', 'Ognuno riceve in segreto una carta: Fedele o Traditore. I Traditori si conoscono tra loro.'),
      h('li', '', 'Missione: il capo missione (a turno) sceglie una squadra di circa metà tavolo. Solo la squadra gioca carte coperte: l\'Oro riempie il montepremi, il Sabotaggio (solo Traditori) lo svuota. Se c\'è un sabotaggio, il colpevole è per forza in squadra.'),
      h('li', '', 'Premi segreti a chi ha dato oro: Scudo (salva da un omicidio), Pugnale (voto doppio), Lanterna (di notte illumini due persone e scopri se tra loro c\'è un Traditore).'),
      h('li', '', 'Tavolo Rotondo: leggete "Cosa sappiamo" e il 📜 Taccuino (squadre, voti, ruoli rivelati), interrogate i bot (i Traditori a volte si tradiscono), poi votate in segreto. Il bandito rivela il suo ruolo.'),
      h('li', '', 'Notte: i Traditori uccidono un Fedele (lo Scudo lo salva). Se un Traditore è stato bandito, possono invece reclutare qualcuno con una lettera.'),
      h('li', '', 'Finale: quando restate in pochi, si vota se chiudere il gioco. Se tutti dicono basta e c\'è ancora un Traditore, il montepremi è suo.'),
      ),
      close,
    ),
  );
  close.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => e.target === overlay && overlay.remove());
  document.body.append(overlay);
}

// ---------- TACCUINO ----------

const nm = (id: number) => byId(game, id).name;

function openNotebook() {
  if (!game) return;
  const rounds = [...game.history].reverse().map((r) => {
    const items: HTMLElement[] = [];
    if (r.mission) {
      items.push(h('p', '', h('b', '', `Missione ${r.mission.name}`), ` · capo ${r.mission.leader >= 0 ? nm(r.mission.leader) : '—'}`));
      items.push(h('p', r.mission.sabotages ? 'red' : '', `Squadra: ${r.mission.squad.map(nm).join(', ')} → ${r.mission.golds} oro, ${r.mission.sabotages} ${r.mission.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'}`));
    }
    if (r.votes?.length) {
      const byTarget = new Map<number, string[]>();
      for (const v of r.votes) byTarget.set(v.target, [...(byTarget.get(v.target) ?? []), nm(v.voter) + (v.weight > 1 ? ' 🗡' : '')]);
      items.push(h('p', '', h('b', '', 'Voti')));
      for (const [t, voters] of byTarget) items.push(h('p', 'vote-line', `${nm(t)} ← ${voters.join(', ')}`));
    }
    if (r.banished) items.push(h('p', r.banished.role === 'traditore' ? 'red' : '', `Bandito ${nm(r.banished.id)}: ${r.banished.role === 'traditore' ? 'TRADITORE' : 'Fedele'}`));
    if (r.murdered !== undefined) items.push(h('p', '', `Assassinato nella notte: ${nm(r.murdered)}`));
    if (r.shielded) items.push(h('p', '', 'Notte: uno scudo ha salvato qualcuno'));
    if (r.recruited) items.push(h('p', 'red', 'Notte: una lettera è stata accettata'));
    if (r.whispers?.length) items.push(h('p', 'hint', `Sussurri: ${r.whispers.map(nm).join(', ')}`));
    return h('section', 'nb-round', h('h3', '', `Giorno ${r.round}`), ...items);
  });
  // riepilogo per persona: prove pubbliche
  const people = alive(game).map((p) => {
    const ev = evidence(game, p.id);
    return h('p', '', h('b', '', p.name), ev.length ? `: ${ev.join('; ')}` : ': nessuna prova');
  });
  const close = button('Chiudi', 'btn small');
  const overlay = h('div', 'overlay',
    h('div', 'notebook',
      h('h2', '', 'Il taccuino'),
      h('p', 'hint', 'Tutto quello che il tavolo ha visto. Niente segreti qui.'),
      h('section', 'nb-round', h('h3', '', 'Prove contro chi è ancora in gioco'), ...people),
      ...(rounds.length ? rounds : [h('p', 'hint', 'Ancora niente da annotare.')]),
      close,
    ),
  );
  close.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => e.target === overlay && overlay.remove());
  document.body.append(overlay);
}

// ---------- RUOLI ----------

async function revealRoles() {
  render(
    heading('Le carte sono state distribuite', `${game.players.length} ospiti, ${game.initialTraitors} ${game.initialTraitors === 1 ? 'Traditore' : 'Traditori'} tra voi.`),
    h('p', 'story', 'Il castello vi accoglie. Ognuno scoprirà ora, in segreto, da che parte sta.'),
  );
  const go = button('Distribuisci');
  act(go);
  await clicked(go);

  for (const p of humans) {
    await passTo(p, 'Scopri il tuo ruolo.');
    const card = makeFlipCard(p.role, {});
    const info = h('div', 'private-info');
    const tap = h('p', 'hint', 'Tocca la carta per girarla');
    render(heading(p.name, 'La tua carta'), card.el, tap, info);
    await clicked(card.el);
    card.flip();
    sfxFlip();
    tap.remove();
    if (p.role === 'traditore') {
      sfxBell(true);
      const mates = aliveTraitors(game).filter((t) => t.id !== p.id);
      info.append(
        h('p', 'story red', mates.length ? `I tuoi compagni nelle ombre: ${mates.map((m) => m.name).join(', ')}.` : 'Sei l\'unico Traditore. Nessuno deve saperlo.'),
        h('p', 'hint', 'Di notte sceglierete chi uccidere. In missione puoi sabotare.'),
      );
    } else {
      info.append(h('p', 'story', 'Sei Fedele. Trova i Traditori prima che trovino te.'));
    }
    await sleep(500);
    await privateDone();
  }
}

// ---------- MISSIONE ----------

/** Il capo missione umano sceglie la squadra (scelta pubblica). */
function pickSquad(leader: Player, size: number): Promise<number[]> {
  return new Promise((resolve) => {
    const chosen = new Set<number>([leader.id]);
    const confirm = button('Conferma la squadra');
    const count = h('p', 'hint');
    const list = h('div', 'choices');
    const upd = () => {
      count.textContent = `${chosen.size} di ${size} scelti`;
      confirm.disabled = chosen.size !== size;
    };
    for (const p of alive(game)) {
      const b = button(p.id === leader.id ? `${p.name} (capo)` : p.name, 'choice');
      if (chosen.has(p.id)) b.classList.add('selected');
      b.addEventListener('click', () => {
        if (p.id === leader.id) return;
        if (chosen.has(p.id)) chosen.delete(p.id);
        else if (chosen.size < size) chosen.add(p.id);
        b.classList.toggle('selected', chosen.has(p.id));
        upd();
      });
      list.append(b);
    }
    confirm.addEventListener('click', () => resolve([...chosen]));
    render(
      heading(leader.name, 'Scegli la squadra'),
      h('p', 'hint', 'Ascolta il tavolo, poi scegli. Il taccuino (📜) ti ricorda chi era nelle squadre sabotate.'),
      list,
      count,
      confirm,
    );
    upd();
  });
}

async function missionPhase() {
  const m: Mission = nextMission(game, MISSIONS, rng);
  const card = makeFlipCard('missione', { title: m.name, subtitle: m.flavor });
  const leader = nextLeader(game);
  const size = squadSize(game);
  const rewardName = { scudo: 'Scudo', pugnale: 'Pugnale', lanterna: 'Lanterna' }[m.reward];
  const go = button(leader.isBot ? `Vediamo chi sceglie ${leader.name}` : `${leader.name}, scegli la squadra`);
  render(
    heading(`Giorno ${game.round}`, 'La missione'),
    potBadge(game),
    card.el,
    h('div', 'facts',
      h('span', '', `Oro: +${m.gold} €`),
      h('span', '', `Sabotaggio: −${m.sabotage} €`),
      h('span', '', `Premio: ${rewardName}`),
      h('span', '', m.maxSabotage === 0 ? 'Fallisce con 1 sabotaggio' : `Fallisce con ${m.maxSabotage + 1} sabotaggi`),
    ),
    h('p', 'story', `Capo missione: ${leader.name}. Sceglie ${size} persone (sé compreso). Solo loro giocheranno le carte: se c'è un sabotaggio, il colpevole è tra loro.`),
    go,
  );
  await sleep(300);
  card.flip();
  sfxFlip();
  await clicked(go);

  // scelta della squadra: è pubblica, si discute ad alta voce
  let squad: number[];
  if (leader.isBot) {
    squad = botSquad(game, leader, size, rng);
  } else {
    squad = await pickSquad(leader, size);
  }
  const ok = button('Si parte');
  render(
    heading('La squadra', `scelta da ${leader.name}`),
    h('div', 'alive-list', ...squad.map((id) => h('span', 'chip squad', byId(game, id).name))),
    leader.isBot ? h('p', 'bubble', `${leader.name}: «${pick(['Di loro mi fido. Per ora.', 'Squadra piccola, occhi aperti.', 'Se qualcuno sabota, lo sapremo.'], rng)}»`) : null,
    h('p', 'hint', 'Gli altri restano al castello e guardano.'),
    ok,
  );
  await clicked(ok);

  const plays: Record<number, MissionPlay> = {};
  for (const id of squad) {
    const p = byId(game, id);
    if (p.isBot) {
      plays[p.id] = botMissionPlay(game, p, rng, squad);
      continue;
    }
    await passTo(p, 'Gioca la tua carta missione.');
    const choice = chooseCard<MissionPlay>([
      { value: 'oro', kind: 'oro' },
      { value: 'sabotaggio', kind: 'sabotaggio', disabled: p.role !== 'traditore' },
    ]);
    render(heading(p.name, m.name), h('p', 'hint', 'Scegli una carta. Nessuno saprà cosa hai giocato.'), choice.el);
    plays[p.id] = await choice.done;
  }

  const res = resolveMission(game, m, plays, rng);
  record(game).mission!.leader = leader.id;
  learnFromMission(game, squad, res.sabotages);
  // rivelazione delle carte, mescolate
  const deck: MissionPlay[] = shuffle([
    ...Array(res.golds).fill('oro'),
    ...Array(res.sabotages).fill('sabotaggio'),
  ], rng);
  const row = h('div', 'card-row reveal-row');
  const flips = deck.map((k) => makeFlipCard(k as CardKind));
  flips.forEach((f) => row.append(f.el));
  const result = h('div', 'result');
  render(heading('Le carte della missione', 'Mescolate, poi girate una a una.'), row, result);
  await sleep(600);
  for (let i = 0; i < flips.length; i++) {
    flips[i].flip();
    if (deck[i] === 'oro') sfxCoin();
    else sfxHeart();
    await sleep(deck.length > 8 ? 380 : 550);
  }
  await sleep(400);
  const delta = res.delta >= 0 ? `+${res.delta.toLocaleString('it-IT')}` : res.delta.toLocaleString('it-IT');
  result.append(
    h('p', `big ${res.sabotages ? 'red' : 'gold'}`, `${delta} €`),
    h('p', 'story', res.sabotages
      ? `${res.sabotages} ${res.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'}. Il colpevole è tra: ${squad.map((id) => byId(game, id).name).join(', ')}.`
      : `Nessun sabotaggio da ${squad.map((id) => byId(game, id).name).join(', ')}. Tutti puliti… o i Traditori aspettano.`),
    h('p', 'story', res.success && res.rewardTo !== null
      ? `Missione riuscita: ${{ scudo: 'uno Scudo', pugnale: 'un Pugnale', lanterna: 'una Lanterna' }[m.reward]} è stato consegnato in segreto a chi ha dato oro.`
      : res.success ? 'Missione riuscita, ma nessun premio da assegnare.' : 'Missione fallita: nessun premio stavolta.'),
  );
  updateStatus();
  const next = button('Al Tavolo Rotondo');
  act(next);
  await clicked(next);
}

// ---------- TAVOLO ROTONDO ----------

function botChatter(): string[] {
  const lines: string[] = [];
  for (const b of shuffle(alive(game).filter((p) => p.isBot), rng).slice(0, 4)) {
    const target = byId(game, botSuspicionPick(game, b, rng));
    const accused = Object.values(game.suspicion).reduce((s, m) => s + (m[b.id] ?? 0), 0);
    const ev = evidence(game, target.id);
    let line: string;
    if (accused > 2 && rng() < 0.5) line = pick(BOT_TALK.defend, rng);
    else if (ev.length && rng() < 0.75) line = `${target.name} ${pick(ev, rng)}. Io questo non lo dimentico.`;
    else line = pick(BOT_TALK.accuse, rng).replace('{t}', target.name);
    lines.push(`${b.name}: «${line}»`);
  }
  return lines;
}

/** Riassunto pubblico di ieri: le prove fresche da cui partire. */
function dayBrief(): HTMLElement | null {
  const facts: string[] = [];
  const today = game.history.find((r) => r.round === game.round);
  const yesterday = game.history.find((r) => r.round === game.round - 1);
  if (today?.mission) {
    const m = today.mission;
    facts.push(m.sabotages
      ? `Oggi ${m.sabotages} ${m.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'} nella squadra di ${nm(m.leader)}: ${m.squad.map(nm).join(', ')}.`
      : `La squadra di oggi (${m.squad.map(nm).join(', ')}) ha dato solo oro.`);
  }
  if (yesterday?.banished) facts.push(`Ieri è stato bandito ${nm(yesterday.banished.id)}: era ${yesterday.banished.role === 'traditore' ? 'un Traditore' : 'Fedele'}.`);
  if (yesterday?.murdered !== undefined) facts.push(`Stanotte è stato ucciso ${nm(yesterday.murdered)}. Chi lo infastidiva?`);
  if (!facts.length) return null;
  return h('div', 'panel brief', ...facts.map((f) => h('p', '', f)));
}

const QUESTIONS: { q: Question; label: string }[] = [
  { q: 'sospetto', label: 'Chi sospetti?' },
  { q: 'missione', label: 'Cosa hai giocato?' },
  { q: 'fiducia', label: 'Perché fidarci?' },
];

function say(chat: HTMLElement, el: HTMLElement) {
  chat.append(el);
  chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
}

/** Interrogatorio: il tavolo può fare domande ai bot (le risposte dei Traditori possono tradirli). */
function interrogation(chat: HTMLElement): HTMLElement | null {
  const bots = alive(game).filter((p) => p.isBot);
  if (!bots.length) return null;
  let left = Math.min(8, bots.length + 3);
  const counter = h('span', 'hint');
  const qs = h('div', 'q-row');
  const who = h('div', 'chip-scroll');
  let target: Player | null = null;
  const upd = () => (counter.textContent = left ? `${left} domande` : 'finite');
  for (const b of bots) {
    const chip = button(b.name, 'chip bot pick');
    chip.addEventListener('click', () => {
      target = b;
      who.querySelectorAll('.pick').forEach((c) => c.classList.toggle('selected', c === chip));
      qs.querySelectorAll('button').forEach((x) => ((x as HTMLButtonElement).disabled = left <= 0));
    });
    who.append(chip);
  }
  for (const { q, label } of QUESTIONS) {
    const qb = button(label, 'q-btn');
    qb.disabled = true;
    qb.addEventListener('click', () => {
      if (!target || left <= 0) return;
      left--;
      upd();
      say(chat, h('p', 'bubble ask', `→ ${target.name}: ${label}`));
      const t = target;
      setTimeout(() => {
        say(chat, h('p', 'bubble', `${t.name}: «${botAnswer(game, t, q, rng)}»`));
        sfxFlip();
      }, 700 + rng() * 600);
      if (left <= 0) qs.querySelectorAll('button').forEach((x) => ((x as HTMLButtonElement).disabled = true));
    });
    qs.append(qb);
  }
  upd();
  return h('div', 'panel interrog',
    h('div', 'panel-head', h('h2', '', 'Interroga un bot'), counter),
    who, qs);
}

async function discussion() {
  const timer = h('div', 'timer');
  const chat = h('div', 'chat');
  const go = button('Si vota');
  const scr = render(
    h('div', 'table-head', h('h1', '', 'Tavolo Rotondo'), discussionSeconds ? timer : null),
    dayBrief(),
    interrogation(chat),
    chat,
    go,
  );
  scr.classList.add('table');
  let left = discussionSeconds;
  let stop = false;
  const tick = async () => {
    while (!stop && left > 0) {
      timer.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      await sleep(1000);
      left--;
      if (left === 10) sfxHeart();
    }
    if (!stop && discussionSeconds) {
      timer.textContent = '0:00';
      sfxBell();
    }
  };
  void tick();
  void (async () => {
    for (const line of botChatter()) {
      await sleep(1800 + rng() * 1800);
      if (stop) return;
      say(chat, h('p', 'bubble', line));
    }
  })();
  await clicked(go);
  stop = true;
}

async function collectVotes(candidates: number[], voters: Player[], title: string): Promise<Ballot[]> {
  const ballots: Ballot[] = [];
  for (const v of voters) {
    if (v.isBot) {
      ballots.push(botBallot(game, v, candidates, rng));
      continue;
    }
    await passTo(v, 'Vota chi bandire.');
    let useDagger = false;
    const extras: HTMLElement[] = [];
    if (v.item === 'pugnale') {
      const t = button('Usa il Pugnale: voto doppio', 'btn small ghost');
      t.addEventListener('click', () => {
        useDagger = !useDagger;
        t.classList.toggle('active', useDagger);
        t.textContent = useDagger ? '🗡 Pugnale pronto: voto doppio' : 'Usa il Pugnale: voto doppio';
      });
      extras.push(h('div', 'dagger', makeCard('pugnale'), t));
    }
    const ch = choosePlayer(candidates.filter((id) => id !== v.id).map((id) => byId(game, id)), 'Scrivi un nome sulla lavagnetta:');
    render(heading(v.name, title), ...extras, ch.el);
    const target = await ch.done;
    ballots.push({ voter: v.id, target, useDagger });
    sfxFlip();
  }
  return ballots;
}

async function revealVotes(ballots: Ballot[]): Promise<number[]> {
  const res = tallyVotes(game, ballots, rng);
  // una sola carta grande che si gira per ogni voto, e sotto la classifica a barre
  const slot = h('div', 'vote-slot');
  const who = h('p', 'hint vote-who');
  const tallyEl = h('div', 'tally-bars');
  const skip = button('Salta animazione', 'btn small ghost');
  const next = button('Continua');
  next.disabled = true;
  render(heading('Lo spoglio', `${ballots.length} voti, uno alla volta`), slot, who, tallyEl, skip, next);
  let fast = false;
  skip.addEventListener('click', () => (fast = true), { once: true });
  const running = new Map<number, number>();
  const total = ballots.reduce((t, b) => t + (b.weight ?? 1), 0);
  const drawTally = (last?: number) => {
    const max = Math.max(1, ...running.values());
    tallyEl.replaceChildren(
      ...[...running.entries()].sort((a, b2) => b2[1] - a[1]).map(([id, n]) =>
        h('div', `bar-row ${id === last ? 'hit' : ''}`,
          h('span', 'bar-name', byId(game, id).name),
          (() => {
            const track = h('span', 'bar-track');
            const fill = h('span', 'bar-fill');
            fill.style.width = `${(n / max) * 100}%`;
            track.append(fill);
            return track;
          })(),
          h('span', 'bar-n', String(n)),
        )),
    );
  };
  let i = 0;
  for (const b of res.order) {
    i++;
    const weight = b.weight ?? 1;
    running.set(b.target, (running.get(b.target) ?? 0) + weight);
    if (fast) continue;
    const f = makeFlipCard('voto', {
      title: byId(game, b.target).name,
      subtitle: weight === 2 ? '🗡 voto doppio' : '',
    });
    slot.replaceChildren(f.el);
    who.textContent = `Voto ${i} di ${ballots.length}: ${byId(game, b.voter).name} mostra la lavagnetta…`;
    await sleep(550);
    f.flip();
    sfxHeart();
    drawTally(b.target);
    await sleep(1000);
  }
  drawTally();
  who.textContent = `${total} voti contati.`;
  skip.remove();
  next.disabled = false;
  await clicked(next);
  return res.leaders;
}

async function roundTable(): Promise<Player> {
  botIntuition(game, rng);
  await discussion();
  let voters = alive(game);
  let candidates = voters.map((p) => p.id);
  let ballots = await collectVotes(candidates, voters, 'Il tuo voto');
  let leaders = await revealVotes(ballots);
  let allBallots = ballots;

  if (leaders.length > 1) {
    const go = button('Nuovo voto');
    render(
      heading('Parità', leaders.map((id) => byId(game, id).name).join(' e ')),
      h('p', 'story', 'Si vota di nuovo, solo tra loro. Chi è in parità non vota.'),
      go,
    );
    await clicked(go);
    candidates = leaders;
    voters = alive(game).filter((p) => !leaders.includes(p.id));
    if (voters.length) {
      ballots = await collectVotes(candidates, voters, 'Spareggio');
      allBallots = [...allBallots, ...ballots];
      leaders = await revealVotes(ballots);
    }
    if (leaders.length > 1) {
      const chosen = pick(leaders, rng);
      const go2 = button('Accetta la sorte');
      render(heading('Ancora parità', 'Decide la sorte.'), h('p', 'story', `La moneta del castello cade su ${byId(game, chosen).name}.`), go2);
      sfxBell(true);
      await clicked(go2);
      leaders = [chosen];
    }
  }

  const out = banish(game, leaders[0]);
  learnFromVote(game, allBallots, out);
  const card = makeFlipCard(out.role, { subtitle: out.role === 'traditore' ? 'Bandito dal castello' : 'Bandito per errore' });
  const tap = h('p', 'hint', out.isBot ? '' : `${out.name}, tocca la carta e rivela chi sei.`);
  const msg = h('div', 'result');
  render(heading(`${out.name} è bandito`, 'Il tavolo ha deciso.'), card.el, tap, msg);
  if (out.isBot) await sleep(1200);
  else await clicked(card.el);
  card.flip();
  sfxBell(out.role === 'traditore');
  tap.remove();
  await sleep(700);
  msg.append(h('p', `big ${out.role === 'traditore' ? 'red' : ''}`,
    out.role === 'traditore' ? 'Era un Traditore!' : 'Era un Fedele.'));
  const next = button('Continua');
  act(next);
  await clicked(next);
  return out;
}

// ---------- NOTTE ----------

async function nightPhase(): Promise<{ morning: MorningResult; suspicions: Record<number, number> }> {
  bg.setNight(true);
  const mode = nightMode(game);
  const go = button('Buonanotte');
  render(
    heading('Cala la notte', mode === 'reclutamento' ? 'Stanotte le ombre cercano un nuovo alleato.' : 'Ognuno torna nella propria stanza.'),
    h('p', 'story', 'Tutti, uno alla volta, prenderanno il telefono: così nessuno capisce chi è un Traditore.'),
    go,
  );
  await clicked(go);

  const suspicions: Record<number, number> = {};
  const picks: Record<number, number> = {};
  for (const p of alive(game)) {
    if (p.isBot) {
      suspicions[p.id] = botSuspicionPick(game, p, rng);
      if (p.item === 'lanterna') {
        botLantern(game, p, rng);
        p.item = null;
      }
      if (p.role === 'traditore') picks[p.id] = botMurderPick(game, p, rng);
      continue;
    }
    await passTo(p, 'È notte. Prendi il telefono.');
    const others = alive(game).filter((x) => x.id !== p.id);
    const s = choosePlayer(others, 'Di chi sospetti? (anonimo, domattina si saprà il più sussurrato)');
    const info = h('div', 'private-info');
    if (p.item === 'scudo') info.append(h('div', 'dagger', makeCard('scudo'), h('p', 'story', 'Hai uno Scudo: se stanotte ti colpiscono, sopravvivi.')));
    if (p.item === 'lanterna') info.append(h('div', 'dagger', makeCard('lanterna'), h('p', 'story', 'Hai una Lanterna: tra poco potrai illuminare due persone.')));
    if (p.item === 'pugnale') info.append(h('div', 'dagger', makeCard('pugnale'), h('p', 'story', 'Hai un Pugnale: al prossimo Tavolo il tuo voto può valere doppio.')));
    render(heading(p.name, 'Notte'), info, s.el);
    suspicions[p.id] = await s.done;
    sfxFlip();

    if (p.item === 'lanterna') await useLantern(p);

    if (p.role === 'traditore') {
      const mates = aliveTraitors(game).filter((t) => t.id !== p.id);
      const faithful = alive(game).filter((x) => x.role === 'fedele');
      const verb = mode === 'reclutamento' ? 'Chi vuoi reclutare con la lettera?' : 'Chi uccidete stanotte?';
      const ch = choosePlayer(faithful, verb);
      render(
        heading(p.name, 'Il covo dei Traditori'),
        h('div', 'card-row', makeCard('traditore', { subtitle: mates.length ? `con ${mates.map((m) => m.name).join(', ')}` : 'da solo' })),
        mates.some((m) => m.isBot) ? h('p', 'hint', 'I compagni bot sceglieranno da soli: decide la maggioranza, poi la sorte.') : null,
        ch.el,
      );
      picks[p.id] = await ch.done;
      sfxHeart();
    }
  }

  const target = traitorsTarget(picks, rng);
  let morning;
  if (mode === 'reclutamento' && target !== null) {
    morning = await letterPhase(target);
  } else {
    morning = resolveMurder(game, target);
  }
  return { morning, suspicions };
}

/** Lanterna: scegli due persone, scopri se tra loro c'è almeno un Traditore. */
async function useLantern(p: Player) {
  const others = alive(game).filter((x) => x.id !== p.id);
  if (others.length < 2) return;
  const first = choosePlayer(others, 'Illumina la prima persona:');
  render(heading(p.name, 'La Lanterna'), makeCard('lanterna'), first.el);
  const a = await first.done;
  const second = choosePlayer(others.filter((x) => x.id !== a), `Prima: ${nm(a)}. Ora la seconda:`);
  render(heading(p.name, 'La Lanterna'), makeCard('lanterna'), second.el);
  const b = await second.done;
  p.item = null;
  const hit = lanternCheck(game, a, b);
  sfxBell(hit);
  render(
    heading(p.name, 'La luce rivela…'),
    makeCard(hit ? 'traditore' : 'fedele', { title: hit ? 'OMBRA' : 'LUCE', subtitle: `${nm(a)} e ${nm(b)}` }),
    h('p', `story ${hit ? 'red' : ''}`, hit
      ? `Tra ${nm(a)} e ${nm(b)} c'è almeno un Traditore. Non sai chi dei due.`
      : `${nm(a)} e ${nm(b)} sono entrambi Fedeli.`),
    h('p', 'hint', 'Questa informazione è solo tua. Usala bene, oppure bluffa.'),
  );
  await privateDone();
}

async function letterPhase(target: number) {
  const t = byId(game, target);
  let accepted: boolean;
  if (t.isBot) {
    accepted = botAcceptsRecruit(rng);
  } else {
    accepted = false;
    // tutti gli umani "controllano la posta", così non si capisce chi ha ricevuto la lettera
    for (const p of alive(game).filter((x) => !x.isBot)) {
      await passTo(p, 'Controlla sotto la porta.');
      if (p.id === target) {
        const yes = button('Accetto il mantello', 'btn red');
        const no = button('Rifiuto', 'btn ghost');
        const card = makeFlipCard('lettera', { subtitle: 'per te' });
        render(
          heading(p.name, 'Una lettera sigillata'),
          card.el,
          h('p', 'story', '«Unisciti a noi e diventa un Traditore. Se rifiuti, stanotte non vedrai l\'alba.»'),
          h('div', 'row', yes, no),
        );
        await sleep(300);
        card.flip();
        sfxFlip();
        accepted = await Promise.race([clicked(yes).then(() => true), clicked(no).then(() => false)]);
        if (accepted) {
          const mates = aliveTraitors(game).map((m) => m.name).join(', ');
          render(heading(p.name, 'Benvenuto nelle ombre'), makeCard('traditore'), h('p', 'story red', `I tuoi compagni: ${mates}.`));
          await privateDone();
        }
      } else {
        render(heading(p.name, 'Sotto la porta'), makeCard('vuoto', { title: 'NIENTE', subtitle: 'nessuna lettera per te' }));
        await privateDone();
      }
    }
  }
  return resolveRecruit(game, target, accepted);
}

async function morningPhase(m: MorningResult, suspicions: Record<number, number>) {
  bg.setNight(false);
  const whispers = topSuspects(suspicions);
  if (whispers.ids.length === 1) record(game).whispers = whispers.ids;
  learnFromWhispers(game, whispers.ids);
  if (m.murdered !== null) learnFromMurder(game, m.murdered);

  const go = button('A colazione');
  render(heading('L\'alba', 'Tutti scendono a colazione... quasi tutti.'), go);
  await clicked(go);

  const cardSlot = h('div', 'card-row');
  const text = h('div', 'result');
  render(heading('Colazione', `Giorno ${game.round + 1}`), cardSlot, text);
  await sleep(600);
  if (m.murdered !== null) {
    const v = byId(game, m.murdered);
    const c = makeFlipCard('morte', { title: v.name, subtitle: m.refused ? 'ha rifiutato la lettera' : 'assassinato nella notte' });
    cardSlot.append(c.el);
    await sleep(400);
    c.flip();
    sfxBell(true);
    text.append(h('p', 'story', m.refused ? 'Una lettera è stata rifiutata. Il prezzo è stato pagato.' : pick(MURDER_LINES, rng)));
  } else if (m.shielded) {
    cardSlot.append(makeCard('scudo'));
    sfxBell();
    text.append(h('p', 'story', pick(SHIELD_LINES, rng)));
  } else if (m.recruited !== null) {
    cardSlot.append(makeCard('lettera', { subtitle: 'accettata' }));
    sfxBell(true);
    text.append(h('p', 'story', 'Nessuno è morto stanotte. Ma una lettera è stata accettata: i Traditori sono di nuovo di più.'));
  } else {
    text.append(h('p', 'story', 'Nessuno manca a colazione. Strano.'));
  }
  if (whispers.ids.length === 1) {
    text.append(h('p', 'hint', WHISPER_LINE), h('p', 'big', byId(game, whispers.ids[0]).name));
  }
  const next = button('Continua');
  act(next);
  await clicked(next);
  game.round++;
}

// ---------- FINALE ----------

async function fireVote(): Promise<boolean> {
  const go = button('Al fuoco');
  render(
    heading('Il Fuoco Finale', `Restate in ${alive(game).length}.`),
    h('p', 'story', 'Ognuno decide in segreto: chiudere qui o bandire ancora? Se tutti dicono basta, si rivelano i ruoli.'),
    potBadge(game),
    go,
  );
  await clicked(go);
  const votes: boolean[] = [];
  for (const p of alive(game)) {
    if (p.isBot) {
      votes.push(botEndVote(game, p, rng));
      continue;
    }
    await passTo(p, 'Il fuoco finale.');
    const end = button('Basta: chiudiamo qui', 'btn');
    const more = button('Bandiamo ancora', 'btn ghost');
    render(heading(p.name, 'Il fuoco finale'), h('p', 'story', 'Credi che tra voi non ci siano più Traditori?'), h('div', 'row', end, more));
    votes.push(await Promise.race([clicked(end).then(() => true), clicked(more).then(() => false)]));
  }
  const ends = votes.filter(Boolean).length;
  const unanimous = ends === votes.length;
  const next = button(unanimous ? 'Rivelate i ruoli' : 'Di nuovo al tavolo');
  render(
    heading(unanimous ? 'Tutti d\'accordo' : 'Non tutti sono convinti', `${ends} su ${votes.length} vogliono chiudere.`),
    next,
  );
  sfxBell(!unanimous);
  await clicked(next);
  return unanimous;
}

async function endScreen(winner: Exclude<Winner, null>) {
  const out = finalOutcome(game);
  const win = winner === 'traditori' ? 'I Traditori vincono' : 'I Fedeli vincono';
  const cards = h('div', 'card-row finale');
  const again = button('Nuova partita');
  render(
    heading(win, winner === 'traditori'
      ? `${out.winners.map((p) => p.name).join(', ')} ${out.winners.length === 1 ? 'si porta' : 'si portano'} via il montepremi.`
      : 'Il castello è salvo.'),
    h('p', 'big gold', `${game.pot.toLocaleString('it-IT')} €`),
    out.winners.length > 1 ? h('p', 'sub', `${out.share.toLocaleString('it-IT')} € a testa`) : null,
    cards,
    h('details', 'panel', h('summary', '', 'Cronaca della partita'), h('ol', '', ...game.log.map((l) => h('li', '', l)))),
    again,
  );
  sfxBell(winner === 'traditori');
  for (const p of game.players) {
    const f = makeFlipCard(p.role, {
      title: p.name.toUpperCase(),
      subtitle: p.alive ? (p.wasRecruited ? 'reclutato · in gioco' : 'in gioco') : p.fate === 'bandito' ? 'bandito' : 'assassinato',
    });
    const fate = p.alive ? (p.wasRecruited ? 'reclutato' : 'in gioco') : p.fate === 'bandito' ? 'bandito' : 'ucciso';
    const item = h('div', `final-item ${p.alive ? '' : 'out'}`, f.el,
      h('span', `final-name ${p.role === 'traditore' ? 'red' : ''}`, p.name),
      h('span', 'final-fate', fate));
    cards.append(item);
    await sleep(250);
    f.flip();
    sfxFlip();
  }
  await clicked(again);
}

// ---------- SALVATAGGIO ----------
// La partita si salva all'inizio di ogni fase: se chiudi e riapri, riparti da lì.

type Phase =
  | { k: 'roles' }
  | { k: 'mission' }
  | { k: 'table' }
  | { k: 'fire' }
  | { k: 'night' }
  | { k: 'morning'; morning: MorningResult; suspicions: Record<number, number> }
  | { k: 'end'; winner: 'fedeli' | 'traditori' };

interface Save {
  v: 1;
  game: Game;
  phase: Phase;
  discussionSeconds: number;
  savedAt: number;
}

const SAVE_KEY = 'tavolo.save';

function saveGame(phase: Phase) {
  try {
    const data: Save = { v: 1, game, phase, discussionSeconds, savedAt: Date.now() };
    localStorage.setItem(SAVE_KEY, JSON.stringify(data));
  } catch { /* spazio pieno o storage bloccato: si gioca lo stesso */ }
}

function loadGame(): Save | null {
  try {
    const s = JSON.parse(localStorage.getItem(SAVE_KEY) ?? 'null') as Save | null;
    if (s && s.v === 1 && s.game?.players?.length && s.phase?.k && s.phase.k !== 'end') return s;
  } catch { /* salvataggio rotto: si ignora */ }
  return null;
}

function clearSave() {
  try {
    localStorage.removeItem(SAVE_KEY);
  } catch { /* niente */ }
}

const PHASE_LABEL: Record<Phase['k'], string> = {
  roles: 'distribuzione dei ruoli',
  mission: 'missione',
  table: 'Tavolo Rotondo',
  fire: 'fuoco finale',
  night: 'notte',
  morning: 'colazione',
  end: 'fine',
};

/** Schermata "partita in corso": riprendi o ricomincia. */
async function askResume(save: Save): Promise<boolean> {
  const g = save.game;
  const when = new Date(save.savedAt).toLocaleString('it-IT', { weekday: 'long', hour: '2-digit', minute: '2-digit' });
  const resume = button('Riprendi la partita');
  const fresh = button('Nuova partita', 'btn ghost');
  render(
    h('div', 'title-card', makeCard('retro')),
    heading('Partita in corso', `Salvata ${when}`),
    h('div', 'panel',
      h('p', '', `Giorno ${g.round} · ${PHASE_LABEL[save.phase.k]}`),
      h('p', '', `Montepremi: ${g.pot.toLocaleString('it-IT')} €`),
      h('div', 'alive-list', ...g.players.map((p) => h('span', `chip ${p.isBot ? 'bot' : ''} ${p.alive ? '' : 'gone'}`, p.name))),
      h('p', 'hint', 'Si riparte dall\'inizio della fase in cui eravate. Le scelte segrete di quella fase vanno rifatte.'),
    ),
    resume,
    fresh,
  );
  const yes = await Promise.race([clicked(resume).then(() => true), clicked(fresh).then(() => false)]);
  if (yes) return true;
  // conferma prima di buttare via la partita
  const sure = button('Sì, cancella e ricomincia', 'btn red');
  const back = button('No, riprendi', 'btn ghost');
  render(heading('Sicuro?', 'La partita salvata verrà persa.'), sure, back);
  return Promise.race([clicked(sure).then(() => false), clicked(back).then(() => true)]);
}

// ---------- CICLO DI GIOCO ----------

async function playOnce() {
  bg.setNight(false);
  const nbBtn = document.getElementById('notebook')!;
  nbBtn.hidden = true;

  let phase: Phase = { k: 'roles' };
  const saved = loadGame();
  if (saved && (await askResume(saved))) {
    game = saved.game;
    discussionSeconds = saved.discussionSeconds;
    phase = saved.phase;
    startDrone();
  } else {
    clearSave();
    game = await setup();
  }
  nbBtn.hidden = false;
  humans = game.players.filter((p) => !p.isBot);

  for (;;) {
    if (phase.k === 'end') {
      clearSave();
      nbBtn.hidden = true;
      return endScreen(phase.winner);
    }
    saveGame(phase);
    bg.setNight(phase.k === 'night');

    switch (phase.k) {
      case 'roles':
        await revealRoles();
        phase = { k: 'mission' };
        break;
      case 'mission': {
        const w = checkWinner(game);
        if (w) {
          phase = { k: 'end', winner: w };
          break;
        }
        if (!isFinal(game)) await missionPhase();
        phase = { k: 'table' };
        break;
      }
      case 'table': {
        await roundTable();
        const w = checkWinner(game);
        if (w) phase = { k: 'end', winner: w };
        else phase = isFinal(game) ? { k: 'fire' } : { k: 'night' };
        break;
      }
      case 'fire':
        if (alive(game).length <= 2 || (await fireVote())) phase = { k: 'end', winner: finalOutcome(game).winner };
        else phase = { k: 'table' }; // nel finale niente notti: si torna al tavolo
        break;
      case 'night': {
        const { morning, suspicions } = await nightPhase();
        phase = { k: 'morning', morning, suspicions };
        break;
      }
      case 'morning': {
        await morningPhase(phase.morning, phase.suspicions);
        const w = checkWinner(game);
        phase = w ? { k: 'end', winner: w } : { k: 'mission' };
        break;
      }
    }
  }
}

// ---------- avvio ----------

function setupChrome() {
  const mute = document.getElementById('mute') as HTMLButtonElement;
  const upd = () => (mute.textContent = isMuted() ? '🔇' : '🔊');
  mute.addEventListener('click', () => {
    setMuted(!isMuted());
    if (!isMuted()) startDrone();
    upd();
  });
  upd();
  document.getElementById('notebook')!.addEventListener('click', openNotebook);
  // tieni lo schermo acceso mentre si passa il telefono
  const lock = async () => {
    try {
      await (navigator as Navigator & { wakeLock?: { request: (t: string) => Promise<unknown> } }).wakeLock?.request('screen');
    } catch { /* niente */ }
  };
  document.addEventListener('click', () => void lock(), { once: true });
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void lock());
}

setupChrome();
(async () => {
  for (;;) await playOnce();
})();

