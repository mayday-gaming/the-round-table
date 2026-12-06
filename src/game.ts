// Logica pura del gioco: nessun DOM qui dentro, così si può testare.
import type { PersonaId, Claim, Contradiction } from './persona';

export type Role = 'fedele' | 'traditore';
export type Item = 'scudo' | 'pugnale' | 'lanterna';
export type MissionPlay = 'oro' | 'sabotaggio';

export interface Player {
  id: number;
  name: string;
  role: Role;
  alive: boolean;
  fate: null | 'bandito' | 'assassinato';
  item: Item | null;
  wasRecruited: boolean;
  isBot: boolean;
  /** gioca dal proprio telefono (stanza online) */
  remote?: boolean;
  /** carattere del bot */
  persona?: PersonaId;
}

export interface Mission {
  id: string;
  name: string;
  flavor: string;
  gold: number; // valore di ogni carta oro
  sabotage: number; // perdita per ogni sabotaggio
  maxSabotage: number; // missione riuscita se sabotaggi <= maxSabotage
  reward: Item;
  /** il tipo di prova: ognuno rivela un indizio diverso */
  kind: MissionKind;
}

/**
 * - lancetta: minigioco di precisione, risultato anonimo
 * - catena: si gioca in ordine; il primo sabotaggio spezza la corda in un tratto noto
 * - coppie: squadra divisa in barche; si sa quale barca è stata sabotata
 * - enigma: ognuno risponde a un indovinello, le risposte sono pubbliche
 * - memoria: ognuno ripete una sequenza di simboli, i punteggi sono pubblici
 * - testimoni: carte anonime, ma ognuno vede in segreto la carta di un compagno
 */
export type MissionKind = 'lancetta' | 'catena' | 'coppie' | 'enigma' | 'memoria' | 'testimoni';

export interface MissionFlag {
  ids: number[];
  why: string;
  weight: number;
}

export type Rng = () => number;

export interface Game {
  players: Player[];
  pot: number;
  round: number;
  initialTraitors: number;
  finalSize: number;
  pendingRecruit: boolean;
  usedMissions: string[];
  log: string[];
  /** sospetti dei bot: bot -> bersaglio -> punteggio */
  suspicion: Record<number, Record<number, number>>;
  /** taccuino pubblico: tutto ciò che il tavolo ha visto */
  history: RoundRecord[];
  leaderCursor: number;
  /** giocate dell'ultima missione (segrete: solo i bot ricordano la propria) */
  lastPlays?: Record<number, MissionPlay>;
  /** evento del giorno corrente */
  event?: EventId;
  /** prova dei testimoni: chi ha visto la carta di chi (segreto, ognuno conosce solo la sua) */
  witness?: { round: number; by: number; target: number; seen: MissionPlay }[];
  /** tutto ciò che è stato dichiarato al tavolo */
  claims?: Claim[];
  /** veleno: chi morirà e quando */
  poison?: { target: number; dieRound: number } | null;
  /** segnale delle ombre per il voto */
  signal?: { round: number; target: number } | null;
}

export interface RoundRecord {
  round: number;
  mission?: {
    name: string; leader: number; squad: number[]; golds: number; sabotages: number;
    kind?: MissionKind;
    /** indizi pubblici della prova: chi era nel tratto/barca sabotata, chi ha sbagliato */
    flags?: MissionFlag[];
    details?: string[];
  };
  votes?: { voter: number; target: number; weight: number }[];
  banished?: { id: number; role: Role };
  murdered?: number;
  shielded?: boolean;
  recruited?: boolean;
  whispers?: number[];
  event?: EventId;
  mirror?: { id: number; play: MissionPlay };
  lastWords?: { by: number; target: number; kind: 'bandito' | 'ucciso' }[];
  accusations?: { by: number; target: number; reason: string }[];
  polls?: { target: number; yes: number[]; no: number[] }[];
  defenses?: { by: number; target: number }[];
  contradictions?: Contradiction[];
  clues?: Clue[];
  theft?: { victim: number; stolen: boolean };
  poisoned?: number;
  poisonDeath?: number;
}

export function record(g: Game): RoundRecord {
  let r = g.history.find((h) => h.round === g.round);
  if (!r) {
    r = { round: g.round };
    g.history.push(r);
  }
  return r;
}

/** Dimensione della squadra di missione: circa metà del tavolo, almeno 3. */
export function squadSize(g: Game): number {
  const n = alive(g).length;
  return Math.max(Math.min(3, n), Math.min(n - 1, Math.ceil(n / 2)));
}

/** Il capo missione ruota tra i vivi, in ordine di posto. */
export function nextLeader(g: Game): Player {
  const n = g.players.length;
  for (let i = 0; i < n; i++) {
    const p = g.players[(g.leaderCursor + i) % n];
    if (p.alive) {
      g.leaderCursor = (p.id + 1) % n;
      return p;
    }
  }
  return alive(g)[0];
}

export const MIN_PLAYERS = 4;
export const MAX_PLAYERS = 12;

export function defaultTraitors(n: number): number {
  if (n <= 5) return 1;
  if (n <= 8) return 2;
  return 3;
}

export function defaultFinalSize(n: number): number {
  return n <= 6 ? 3 : 4;
}

/** Lanterna: c'è almeno un traditore tra questi due? */
export function lanternCheck(g: Game, a: number, b: number): boolean {
  return byId(g, a).role === 'traditore' || byId(g, b).role === 'traditore';
}

export function shuffle<T>(arr: T[], rng: Rng): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pick<T>(arr: T[], rng: Rng): T {
  return arr[Math.floor(rng() * arr.length)];
}

export interface Seat {
  name: string;
  isBot: boolean;
  remote?: boolean;
}

export function createGame(seats: Seat[], traitors: number, rng: Rng, finalSize?: number): Game {
  const names = seats.map((s) => s.name);
  if (names.length < MIN_PLAYERS || names.length > MAX_PLAYERS) throw new Error('numero giocatori non valido');
  const t = Math.max(1, Math.min(traitors, Math.floor((names.length - 1) / 2)));
  const roles: Role[] = shuffle(
    names.map((_, i) => (i < t ? 'traditore' : 'fedele') as Role),
    rng,
  );
  return {
    players: names.map((name, id) => ({
      id,
      name,
      role: roles[id],
      alive: true,
      fate: null,
      item: null,
      wasRecruited: false,
      isBot: seats[id].isBot,
      remote: !!seats[id].remote,
    })),
    pot: 0,
    round: 1,
    initialTraitors: t,
    finalSize: finalSize ?? defaultFinalSize(names.length),
    pendingRecruit: false,
    usedMissions: [],
    log: [],
    suspicion: {},
    history: [],
    leaderCursor: Math.floor(rng() * names.length),
  };
}

export const alive = (g: Game) => g.players.filter((p) => p.alive);
export const aliveTraitors = (g: Game) => alive(g).filter((p) => p.role === 'traditore');
export const aliveFaithful = (g: Game) => alive(g).filter((p) => p.role === 'fedele');
export const byId = (g: Game, id: number) => g.players[id];

export type Winner = null | 'fedeli' | 'traditori';

/** Vittoria anticipata: tutti i traditori fuori, o traditori in parità numerica coi fedeli. */
export function checkWinner(g: Game): Winner {
  const t = aliveTraitors(g).length;
  const f = aliveFaithful(g).length;
  if (t === 0) return 'fedeli';
  if (t >= f) return 'traditori';
  return null;
}

export function isFinal(g: Game): boolean {
  return alive(g).length <= g.finalSize;
}

// ---------- Missione ----------

export interface MissionResult {
  golds: number;
  sabotages: number;
  delta: number;
  success: boolean;
  rewardTo: number | null;
}

/**
 * quality: precisione del minigioco (0..1) per chi gioca oro. Un traditore può
 * anche "sbagliare apposta": un sabotaggio silenzioso che nessuno vede.
 */
export function resolveMission(
  g: Game, m: Mission, plays: Record<number, MissionPlay>, rng: Rng, quality: Record<number, number> = {},
): MissionResult {
  let goldValue = 0;
  let golds = 0;
  let sabotages = 0;
  const contributors: number[] = [];
  for (const p of alive(g)) {
    if (!(p.id in plays)) continue;
    let play = plays[p.id];
    if (p.role === 'fedele') play = 'oro'; // i fedeli non possono sabotare
    if (play === 'oro') {
      golds++;
      goldValue += m.gold * Math.max(0, Math.min(1, quality[p.id] ?? 1));
      contributors.push(p.id);
    } else sabotages++;
  }
  const delta = Math.round(goldValue / 50) * 50 - sabotages * m.sabotage;
  g.pot = Math.max(0, g.pot + delta);
  const success = sabotages <= m.maxSabotage;
  let rewardTo: number | null = null;
  if (success && contributors.length) {
    // chi riceve il premio non lo sa nessun altro
    const eligible = contributors.filter((id) => byId(g, id).item === null);
    if (eligible.length) {
      rewardTo = pick(eligible, rng);
      byId(g, rewardTo).item = m.reward;
    }
  }
  g.usedMissions.push(m.id);
  g.lastPlays = { ...plays };
  record(g).mission = { name: m.name, leader: -1, squad: Object.keys(plays).map(Number), golds, sabotages };
  g.log.push(`Missione "${m.name}" (squadra di ${golds + sabotages}): ${golds} oro, ${sabotages} sabotaggi (${delta >= 0 ? '+' : ''}${delta})`);
  return { golds, sabotages, delta, success, rewardTo };
}

/**
 * Missione generica: ogni membro della squadra porta una frazione di oro (0..1)
 * oppure fallisce. I fallimenti contano come sabotaggi per l'esito, ma solo
 * `penalized` toglie soldi (i sabotaggi veri, non gli errori in buona fede).
 */
export function resolveMissionCustom(
  g: Game, m: Mission, squad: number[],
  contrib: Record<number, { value: number; fail: boolean; penalized?: boolean }>,
  rng: Rng, flags: MissionFlag[] = [], details: string[] = [],
): MissionResult {
  let goldValue = 0;
  let golds = 0;
  let sabotages = 0;
  let penalty = 0;
  const contributors: number[] = [];
  for (const id of squad) {
    const c = contrib[id] ?? { value: 1, fail: false };
    if (c.fail) {
      sabotages++;
      if (c.penalized) penalty += m.sabotage;
    } else {
      golds++;
      contributors.push(id);
    }
    goldValue += m.gold * Math.max(0, Math.min(1, c.value));
  }
  const delta = Math.round(goldValue / 50) * 50 - penalty;
  g.pot = Math.max(0, g.pot + delta);
  const success = sabotages <= m.maxSabotage;
  let rewardTo: number | null = null;
  if (success && contributors.length) {
    const eligible = contributors.filter((id) => byId(g, id).item === null);
    if (eligible.length) {
      rewardTo = pick(eligible, rng);
      byId(g, rewardTo).item = m.reward;
    }
  }
  g.usedMissions.push(m.id);
  record(g).mission = { name: m.name, leader: -1, squad: [...squad], golds, sabotages, kind: m.kind, flags, details };
  g.log.push(`Missione "${m.name}" (${m.kind}): ${golds} riusciti, ${sabotages} falliti (${delta >= 0 ? '+' : ''}${delta})`);
  return { golds, sabotages, delta, success, rewardTo };
}

/** Catena: il primo sabotaggio spezza la corda; si rivela un tratto di 3 posizioni attorno. */
export function ropeBreak(order: number[], plays: Record<number, MissionPlay>, rng: Rng = Math.random): { at: number; from: number; to: number } | null {
  const at = order.findIndex((id) => plays[id] === 'sabotaggio');
  if (at < 0) return null;
  // il sabotatore può essere in qualunque punto del tratto, a caso
  const from = Math.max(0, Math.min(at - Math.floor(rng() * 3), order.length - 3));
  return { at, from, to: Math.min(order.length - 1, from + 2) };
}

/** Coppie: divide la squadra in barche da 2 (l'ultima da 3 se dispari). */
export function makeBoats(squad: number[], rng: Rng): number[][] {
  const s = shuffle(squad, rng);
  const boats: number[][] = [];
  for (let i = 0; i + 1 < s.length; i += 2) boats.push([s[i], s[i + 1]]);
  if (s.length % 2) boats[boats.length - 1].push(s[s.length - 1]);
  return boats;
}

/** Testimoni: ognuno vede la carta di un altro (nessuno vede la propria). */
export function witnessPairs(squad: number[], rng: Rng): Record<number, number> {
  for (let tries = 0; tries < 50; tries++) {
    const t = shuffle(squad, rng);
    if (t.every((x, i) => x !== squad[i])) return Object.fromEntries(squad.map((id, i) => [id, t[i]]));
  }
  return Object.fromEntries(squad.map((id, i) => [id, squad[(i + 1) % squad.length]]));
}

// ---------- Eventi del castello ----------

export type EventId = 'calma' | 'tempesta' | 'banchetto' | 'catena' | 'luna' | 'testimone' | 'nebbia' | 'specchio';

export function drawEvent(g: Game, rng: Rng, ids: EventId[]): EventId {
  if (g.round === 1) return 'calma';
  const recent = g.history.slice(-2).map((r) => r.event);
  let pool = ids.filter((e) => !recent.includes(e));
  // lo specchio serve solo se c'è stata una missione con delle giocate da riflettere
  if (!g.lastPlays) pool = pool.filter((e) => e !== 'specchio');
  return pick(pool.length ? pool : ids, rng);
}

/** Specchio: rivela pubblicamente la carta giocata da un membro dell'ultima squadra. */
export function mirrorReveal(g: Game, rng: Rng): { id: number; play: MissionPlay } | null {
  if (!g.lastPlays) return null;
  const ids = Object.keys(g.lastPlays).map(Number).filter((id) => byId(g, id).alive);
  if (!ids.length) return null;
  const id = pick(ids, rng);
  const play = byId(g, id).role === 'fedele' ? 'oro' : g.lastPlays[id];
  record(g).mirror = { id, play };
  return { id, play };
}

/** Testimone: un fedele a caso senza oggetti riceve una Lanterna. */
export function giveWitness(g: Game, rng: Rng): number | null {
  const pool = aliveFaithful(g).filter((p) => p.item === null);
  if (!pool.length) return null;
  const p = pick(pool, rng);
  p.item = 'lanterna';
  return p.id;
}

export function addLastWords(g: Game, by: number, target: number, kind: 'bandito' | 'ucciso') {
  const r = record(g);
  r.lastWords = [...(r.lastWords ?? []), { by, target, kind }];
}

// ---------- Tavolo Rotondo ----------

export interface Ballot {
  voter: number;
  target: number;
  useDagger: boolean;
  /** peso effettivo, calcolato da tallyVotes */
  weight?: number;
}

export interface VoteResult {
  tally: Map<number, number>;
  leaders: number[];
  order: Ballot[]; // ordine di rivelazione
}

export function tallyVotes(g: Game, ballots: Ballot[], rng: Rng): VoteResult {
  const tally = new Map<number, number>();
  for (const b of ballots) {
    const voter = byId(g, b.voter);
    let weight = 1;
    if (b.useDagger && voter.item === 'pugnale') {
      weight = 2;
      voter.item = null; // il pugnale si consuma
    }
    b.weight = weight;
    tally.set(b.target, (tally.get(b.target) ?? 0) + weight);
  }
  const r = record(g);
  r.votes = [...(r.votes ?? []), ...ballots.map((b) => ({ voter: b.voter, target: b.target, weight: b.weight ?? 1 }))];
  const max = Math.max(0, ...tally.values());
  const leaders = [...tally.entries()].filter(([, v]) => v === max).map(([k]) => k);
  return { tally, leaders, order: shuffle(ballots, rng) };
}

export function banish(g: Game, id: number): Player {
  const p = byId(g, id);
  p.alive = false;
  p.fate = 'bandito';
  record(g).banished = { id, role: p.role };
  if (p.role === 'traditore' && aliveTraitors(g).length > 0 && !isFinal(g)) g.pendingRecruit = true;
  g.log.push(`${p.name} è stato bandito: era ${p.role === 'traditore' ? 'un Traditore' : 'un Fedele'}`);
  return p;
}

// ---------- Notte ----------

export type NightMode = 'omicidio' | 'reclutamento' | 'tregua';

export function nightMode(g: Game): NightMode {
  if (g.event === 'luna') return 'tregua';
  // si recluta solo se c'è stato un traditore bandito e resta un margine di fedeli
  if (g.pendingRecruit && aliveFaithful(g).length > aliveTraitors(g).length + 1) return 'reclutamento';
  return 'omicidio';
}

/** Bersaglio scelto a maggioranza dai traditori; parità decisa a sorte. */
export function traitorsTarget(picks: Record<number, number>, rng: Rng): number | null {
  const count = new Map<number, number>();
  for (const t of Object.values(picks)) count.set(t, (count.get(t) ?? 0) + 1);
  if (!count.size) return null;
  const max = Math.max(...count.values());
  return pick(
    [...count.entries()].filter(([, v]) => v === max).map(([k]) => k),
    rng,
  );
}

export interface MorningResult {
  murdered: number | null;
  shielded: boolean;
  recruited: number | null;
  refused: boolean;
  /** avvelenato stanotte: morirà la mattina dopo */
  poisoned?: number | null;
  /** morto per il veleno di ieri */
  poisonDeath?: number | null;
  /** indizi trovati al mattino (veri o piazzati dai Traditori: non si sa) */
  clues?: Clue[];
  /** furto notturno */
  theft?: { victim: number; item: Item | null } | null;
}

export interface Clue {
  target: number;
  text: string;
  /** segreto fino alla fine: piazzato dai Traditori o vero */
  planted: boolean;
}

export function resolveMurder(g: Game, target: number | null): MorningResult {
  const res: MorningResult = { murdered: null, shielded: false, recruited: null, refused: false };
  if (target === null) return res;
  const p = byId(g, target);
  if (!p.alive || p.role === 'traditore') return res;
  if (p.item === 'scudo') {
    p.item = null;
    res.shielded = true;
    record(g).shielded = true;
    g.log.push('Uno scudo ha salvato qualcuno durante la notte');
    return res;
  }
  p.alive = false;
  p.fate = 'assassinato';
  res.murdered = p.id;
  record(g).murdered = p.id;
  g.log.push(`${p.name} è stato assassinato nella notte`);
  return res;
}

// ---------- Azioni d'ombra ----------

export type Shadow = { kind: 'frame'; target: number } | { kind: 'steal'; target: number } | { kind: 'none' };

export const CLUE_TEXTS = [
  'Un mantello nero trovato sotto il letto di {t}.',
  'La governante giura di aver visto {t} nei corridoi alle tre di notte.',
  'Impronte di fango fino alla porta di {t}.',
  'Cera di candela rossa sulle maniche di {t}.',
  'Un biglietto bruciato nel camino di {t}: si legge solo «stanotte».',
  'Il cane del castello ha ringhiato tutta la notte davanti alla stanza di {t}.',
];

/** Veleno: la vittima muore la mattina dopo, e lo Scudo non basta. */
export function poisonPlayer(g: Game, target: number): number | null {
  const p = byId(g, target);
  if (!p.alive || p.role === 'traditore') return null;
  g.poison = { target, dieRound: g.round + 1 };
  record(g).poisoned = target;
  g.log.push(`${p.name} è stato avvelenato`);
  return target;
}

/** Al mattino: chi era stato avvelenato ieri muore. */
export function poisonTick(g: Game): number | null {
  const ps = g.poison;
  if (!ps || ps.dieRound > g.round) return null;
  g.poison = null;
  const p = byId(g, ps.target);
  if (!p.alive || p.role === 'traditore') return null; // reclutato nel frattempo: il veleno non uccide un compagno
  p.alive = false;
  p.fate = 'assassinato';
  record(g).poisonDeath = p.id;
  g.log.push(`${p.name} è morto per il veleno`);
  return p.id;
}

/**
 * L'azione d'ombra della notte. Incastrare lascia un indizio falso che al
 * mattino sembra identico a quelli veri; rubare porta via un oggetto (il
 * Pugnale passa al ladro, il resto si distrugge).
 */
export function applyShadow(g: Game, s: Shadow, thief: number | null, rng: Rng): { clue?: Clue; theft?: { victim: number; item: Item | null } } {
  if (s.kind === 'frame') {
    const t = byId(g, s.target);
    if (!t.alive) return {};
    const clue: Clue = { target: t.id, text: pick(CLUE_TEXTS, rng).replace('{t}', t.name), planted: true };
    const r = record(g);
    r.clues = [...(r.clues ?? []), clue];
    return { clue };
  }
  if (s.kind === 'steal') {
    const v = byId(g, s.target);
    const item = v.item;
    v.item = null;
    if (item === 'pugnale' && thief !== null && byId(g, thief).item === null) byId(g, thief).item = 'pugnale';
    record(g).theft = { victim: v.id, stolen: !!item };
    if (item) g.log.push(`A ${v.name} è stato rubato ${item === 'scudo' ? 'lo Scudo' : item === 'pugnale' ? 'il Pugnale' : 'la Lanterna'}`);
    return { theft: { victim: v.id, item } };
  }
  return {};
}

/**
 * Indizio vero del castello: a volte qualcuno ha visto qualcosa. Punta a un
 * Traditore più spesso che a un Fedele, ma non sempre: va pesato.
 */
export function castleClue(g: Game, rng: Rng): Clue | null {
  if (rng() > 0.45) return null;
  const traitors = aliveTraitors(g);
  const pool = traitors.length && rng() < 0.6 ? traitors : aliveFaithful(g);
  if (!pool.length) return null;
  const t = pick(pool, rng);
  const r = record(g);
  const used = new Set((r.clues ?? []).map((c) => c.text.split(' ').slice(0, 3).join(' ')));
  const texts = CLUE_TEXTS.filter((x) => !used.has(x.replace('{t}', t.name).split(' ').slice(0, 3).join(' ')));
  const clue: Clue = { target: t.id, text: pick(texts.length ? texts : CLUE_TEXTS, rng).replace('{t}', t.name), planted: false };
  r.clues = [...(r.clues ?? []), clue];
  return clue;
}

/** Reclutamento: chi accetta diventa traditore; chi rifiuta paga il prezzo (omicidio). */
export function resolveRecruit(g: Game, target: number, accepted: boolean): MorningResult {
  g.pendingRecruit = false;
  const p = byId(g, target);
  if (accepted) {
    p.role = 'traditore';
    p.wasRecruited = true;
    record(g).recruited = true;
    g.log.push('Un nuovo Traditore si è unito alle ombre');
    return { murdered: null, shielded: false, recruited: p.id, refused: false };
  }
  const r = resolveMurder(g, target);
  return { ...r, refused: true };
}

/** Sussurri: chi è il più sospettato nella notte (anonimo). */
export function topSuspects(suspicions: Record<number, number>): { ids: number[]; votes: number } {
  const count = new Map<number, number>();
  for (const s of Object.values(suspicions)) count.set(s, (count.get(s) ?? 0) + 1);
  if (!count.size) return { ids: [], votes: 0 };
  const max = Math.max(...count.values());
  return { ids: [...count.entries()].filter(([, v]) => v === max).map(([k]) => k), votes: max };
}

// ---------- Finale ----------

export interface FinalOutcome {
  winner: 'fedeli' | 'traditori';
  share: number;
  winners: Player[];
}

export function finalOutcome(g: Game): FinalOutcome {
  const t = aliveTraitors(g);
  const winners = t.length ? t : aliveFaithful(g);
  return {
    winner: t.length ? 'traditori' : 'fedeli',
    share: winners.length ? Math.floor(g.pot / winners.length) : 0,
    winners,
  };
}

export function nextMission(g: Game, all: Mission[], rng: Rng): Mission {
  let pool = all.filter((m) => !g.usedMissions.includes(m.id));
  if (!pool.length) {
    g.usedMissions = [];
    pool = all;
  }
  return pick(pool, rng);
}
