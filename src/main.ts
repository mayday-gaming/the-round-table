import './style.css';
import {
  Game, Player, Seat, Ballot, MissionPlay, Mission, createGame, alive, aliveTraitors, byId,
  checkWinner, isFinal, resolveMission, tallyVotes, banish, nightMode, traitorsTarget,
  resolveMurder, resolveRecruit, topSuspects, finalOutcome, nextMission, defaultTraitors,
  shuffle, pick, MIN_PLAYERS, MAX_PLAYERS, Winner,
} from './game';
import {
  botMissionPlay, botSuspicionPick, botBallot, botMurderPick, botAcceptsRecruit, botEndVote,
  learnFromVote, learnFromWhispers, learnFromMurder, botIntuition,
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

function render(...children: Child[]) {
  stage.replaceChildren();
  const wrap = h('div', 'screen', ...children);
  stage.append(wrap);
  window.scrollTo(0, 0);
  return wrap;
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

function potBadge(g: Game) {
  return h('div', 'pot', `Montepremi: ${g.pot.toLocaleString('it-IT')} €`);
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
      b,
    ),
  );
  await clicked(b);
  sfxFlip();
}

async function privateDone(text = 'Fatto, copri lo schermo') {
  const b = button(text, 'btn ghost');
  stage.querySelector('.screen')!.append(b);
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
    const counter = h('p', 'sub');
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
      counter.textContent = `${seats.length} al tavolo · ${nh} ${nh === 1 ? 'amico' : 'amici'} · ${seats.length - nh} bot`;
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

    render(
      h('div', 'title-card', makeCard('retro')),
      heading('Il Tavolo Rotondo', 'Fedeli contro Traditori, attorno allo stesso tavolo.'),
      h('div', 'panel',
        h('h2', '', 'Chi siede al tavolo'),
        h('p', 'hint', 'Amici e bot insieme: passatevi il telefono per le scelte segrete. Da solo? Tu e i bot.'),
        list,
        h('div', 'row', addHuman, addBot),
        counter,
      ),
      h('div', 'panel',
        h('h2', '', 'Regole della casa'),
        h('label', 'field', h('span', '', 'Traditori'), traitorSel),
        h('label', 'field', h('span', '', 'Discussione al tavolo'), timeSel),
      ),
      rulesPanel(),
      err,
      start,
    );
    redraw();
  });
}

function rulesPanel() {
  const d = h('details', 'panel rules');
  d.append(
    h('summary', '', 'Come si gioca'),
    h('ol', '',
      h('li', '', 'Ognuno riceve in segreto una carta: Fedele o Traditore. I Traditori si conoscono tra loro.'),
      h('li', '', 'Missione: tutti giocano una carta coperta. L\'Oro riempie il montepremi, il Sabotaggio (solo Traditori) lo svuota. Se la missione riesce, uno Scudo o un Pugnale va in segreto a chi ha dato oro.'),
      h('li', '', 'Tavolo Rotondo: discutete a voce, poi votate in segreto chi bandire. Il bandito rivela il suo ruolo. Il Pugnale fa valere doppio un voto.'),
      h('li', '', 'Notte: i Traditori uccidono un Fedele (lo Scudo lo salva). Se un Traditore è stato bandito, possono invece reclutare qualcuno con una lettera.'),
      h('li', '', 'Finale: quando restate in pochi, si vota se chiudere il gioco. Se tutti dicono basta e c\'è ancora un Traditore, il montepremi è suo.'),
    ),
  );
  return d;
}

// ---------- RUOLI ----------

async function revealRoles() {
  render(
    heading('Le carte sono state distribuite', `${game.players.length} ospiti, ${game.initialTraitors} ${game.initialTraitors === 1 ? 'Traditore' : 'Traditori'} tra voi.`),
    h('p', 'story', 'Il castello vi accoglie. Ognuno scoprirà ora, in segreto, da che parte sta.'),
  );
  const go = button('Distribuisci');
  stage.querySelector('.screen')!.append(go);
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

async function missionPhase() {
  const m: Mission = nextMission(game, MISSIONS, rng);
  const card = makeFlipCard('missione', { title: m.name, subtitle: m.flavor });
  const go = button('Accetta la missione');
  render(
    heading(`Giorno ${game.round}`, 'La missione'),
    potBadge(game),
    card.el,
    h('div', 'facts',
      h('span', '', `Oro: +${m.gold} €`),
      h('span', '', `Sabotaggio: −${m.sabotage} €`),
      h('span', '', `Premio: ${m.reward === 'scudo' ? 'Scudo' : 'Pugnale'}`),
      h('span', '', m.maxSabotage === 0 ? 'Fallisce con 1 sabotaggio' : `Fallisce con ${m.maxSabotage + 1} sabotaggi`),
    ),
    go,
  );
  await sleep(300);
  card.flip();
  sfxFlip();
  await clicked(go);

  const plays: Record<number, MissionPlay> = {};
  for (const p of alive(game)) {
    if (p.isBot) {
      plays[p.id] = botMissionPlay(game, p, rng);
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
      ? `${res.sabotages} ${res.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'}. Qualcuno tra voi non vuole che vinciate.`
      : 'Nessun sabotaggio. O i Traditori si nascondono bene...'),
    h('p', 'story', res.success && res.rewardTo !== null
      ? `Missione riuscita: ${m.reward === 'scudo' ? 'uno Scudo' : 'un Pugnale'} è stato consegnato in segreto a chi ha dato oro.`
      : res.success ? 'Missione riuscita, ma nessun premio da assegnare.' : 'Missione fallita: nessun premio stavolta.'),
    potBadge(game),
  );
  const next = button('Al Tavolo Rotondo');
  result.append(next);
  await clicked(next);
}

// ---------- TAVOLO ROTONDO ----------

function botChatter(): string[] {
  const lines: string[] = [];
  for (const b of shuffle(alive(game).filter((p) => p.isBot), rng).slice(0, 5)) {
    const target = byId(game, botSuspicionPick(game, b, rng));
    const accused = Object.values(game.suspicion).reduce((s, m) => s + (m[b.id] ?? 0), 0);
    const tpl = accused > 2 && rng() < 0.5 ? pick(BOT_TALK.defend, rng) : pick(BOT_TALK.accuse, rng);
    lines.push(`${b.name}: «${tpl.replace('{t}', target.name)}»`);
  }
  return lines;
}

async function discussion() {
  const timer = h('div', 'timer');
  const chat = h('div', 'chat');
  const go = button('Si vota');
  render(
    heading('Il Tavolo Rotondo', `${alive(game).length} ospiti al tavolo`),
    potBadge(game),
    h('p', 'story', 'Parlate. Accusate. Difendetevi. Poi ognuno voterà in segreto chi bandire.'),
    discussionSeconds ? timer : null,
    chat,
    h('div', 'alive-list', ...alive(game).map((p) => h('span', `chip ${p.isBot ? 'bot' : ''}`, p.name))),
    go,
  );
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
      chat.append(h('p', 'bubble', line));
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
  const row = h('div', 'card-row votes');
  const tallyEl = h('div', 'tally');
  const next = button('Continua');
  next.hidden = true;
  render(heading('Lo spoglio', 'Uno alla volta, mostrate il nome.'), row, tallyEl, next);
  const running = new Map<number, number>();
  for (const b of res.order) {
    const weight = b.weight ?? 1;
    const f = makeFlipCard('voto', {
      title: byId(game, b.target).name,
      subtitle: `voto di ${byId(game, b.voter).name}${weight === 2 ? ' · 🗡×2' : ''}`,
    });
    row.append(f.el);
    await sleep(500);
    f.flip();
    sfxHeart();
    running.set(b.target, (running.get(b.target) ?? 0) + weight);
    tallyEl.replaceChildren(
      ...[...running.entries()].sort((a, b2) => b2[1] - a[1]).map(([id, n]) => h('span', 'chip', `${byId(game, id).name}: ${n}`)),
    );
    await sleep(900);
  }
  next.hidden = false;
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
  msg.append(next);
  await clicked(next);
  return out;
}

// ---------- NOTTE ----------

async function nightPhase() {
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
      if (p.role === 'traditore') picks[p.id] = botMurderPick(game, p, rng);
      continue;
    }
    await passTo(p, 'È notte. Prendi il telefono.');
    const others = alive(game).filter((x) => x.id !== p.id);
    const s = choosePlayer(others, 'Di chi sospetti? (anonimo, domattina si saprà il più sussurrato)');
    const info = h('div', 'private-info');
    if (p.item === 'scudo') info.append(h('div', 'dagger', makeCard('scudo'), h('p', 'story', 'Hai uno Scudo: se stanotte ti colpiscono, sopravvivi.')));
    if (p.item === 'pugnale') info.append(h('div', 'dagger', makeCard('pugnale'), h('p', 'story', 'Hai un Pugnale: al prossimo Tavolo il tuo voto può valere doppio.')));
    render(heading(p.name, 'Notte'), info, s.el);
    suspicions[p.id] = await s.done;
    sfxFlip();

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
  await morningPhase(morning, suspicions);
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

async function morningPhase(m: ReturnType<typeof resolveMurder>, suspicions: Record<number, number>) {
  bg.setNight(false);
  const whispers = topSuspects(suspicions);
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
  text.append(next);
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
    if (!p.alive) f.el.classList.add('out');
    cards.append(f.el);
    await sleep(250);
    f.flip();
    sfxFlip();
  }
  await clicked(again);
}

// ---------- CICLO DI GIOCO ----------

async function playOnce() {
  bg.setNight(false);
  game = await setup();
  humans = game.players.filter((p) => !p.isBot);
  await revealRoles();

  for (;;) {
    let w = checkWinner(game);
    if (w) return endScreen(w);

    if (!isFinal(game)) await missionPhase();
    await roundTable();

    w = checkWinner(game);
    if (w) return endScreen(w);

    if (isFinal(game)) {
      if (alive(game).length <= 2 || (await fireVote())) return endScreen(finalOutcome(game).winner);
      continue; // nel finale niente notti: si torna al tavolo
    }

    await nightPhase();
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

