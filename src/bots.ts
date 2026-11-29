// Cervello dei bot: usano solo informazioni pubbliche (più il proprio ruolo e,
// se traditori, i compagni). Niente imbrogli.
import {
  Game, Player, Rng, MissionPlay, Ballot, alive, aliveFaithful, byId, pick, shuffle,
} from './game';


function sus(g: Game, bot: number): Record<number, number> {
  return (g.suspicion[bot] ??= {});
}

function bump(g: Game, bot: number, target: number, v: number) {
  if (bot === target) return;
  const s = sus(g, bot);
  s[target] = (s[target] ?? 0) + v;
}

const bots = (g: Game) => alive(g).filter((p) => p.isBot);

/** Il bot più "sospettato" dal punto di vista di `bot`, tra i candidati. */
function mostSuspect(g: Game, bot: Player, candidates: Player[], rng: Rng): Player {
  const s = sus(g, bot.id);
  let best = candidates[0];
  let bestScore = -Infinity;
  for (const c of shuffle(candidates, rng)) {
    const score = (s[c.id] ?? 0) + rng() * 1.2; // un po' di rumore: i bot sbagliano
    if (score > bestScore) {
      bestScore = score;
      best = c;
    }
  }
  return best;
}

export function botMissionPlay(g: Game, bot: Player, rng: Rng, squad?: number[]): MissionPlay {
  if (bot.role !== 'traditore') return 'oro';
  // vicino alla fine i traditori sabotano meno (il montepremi sarà loro)
  const late = alive(g).length <= g.finalSize + 2;
  // in squadra con altri traditori si dividono il rischio; in squadre piccole si espongono
  const mates = squad ? squad.filter((id) => byId(g, id).role === 'traditore').length : 1;
  const small = squad && squad.length <= 3 ? 0.7 : 1;
  const base = late ? 0.2 : 0.5;
  return rng() < (base * small) / Math.max(1, mates) ? 'sabotaggio' : 'oro';
}

/** Il capo missione bot sceglie la squadra. */
export function botSquad(g: Game, leader: Player, size: number, rng: Rng): number[] {
  const others = alive(g).filter((p) => p.id !== leader.id);
  const squad = [leader.id];
  if (leader.role === 'traditore') {
    const mates = shuffle(others.filter((p) => p.role === 'traditore'), rng);
    if (mates.length && rng() < 0.4) squad.push(mates[0].id);
    for (const p of shuffle(others.filter((x) => x.role === 'fedele'), rng)) {
      if (squad.length >= size) break;
      squad.push(p.id);
    }
  } else {
    const s = sus(g, leader.id);
    const ranked = shuffle(others, rng).sort((a, b) => (s[a.id] ?? 0) - (s[b.id] ?? 0));
    for (const p of ranked) {
      if (squad.length >= size) break;
      squad.push(p.id);
    }
  }
  for (const p of shuffle(others, rng)) if (squad.length < size && !squad.includes(p.id)) squad.push(p.id);
  return squad;
}

/** Dopo la missione: i sabotaggi pesano su chi era in squadra. */
export function learnFromMission(g: Game, squad: number[], sabotages: number) {
  for (const bot of bots(g)) {
    if (bot.role !== 'fedele') continue;
    const suspects = squad.filter((id) => id !== bot.id && byId(g, id).alive);
    if (!suspects.length) continue;
    for (const id of suspects) {
      bump(g, bot.id, id, sabotages ? (1.6 * sabotages) / suspects.length : -0.25);
    }
  }
}

/** Lanterna dei bot: controlla i due più sospetti. */
export function botLantern(g: Game, bot: Player, rng: Rng): [number, number] | null {
  const others = alive(g).filter((p) => p.id !== bot.id);
  if (others.length < 2 || bot.role !== 'fedele') return null;
  const s = sus(g, bot.id);
  const ranked = shuffle(others, rng).sort((a, b) => (s[b.id] ?? 0) - (s[a.id] ?? 0));
  const a = ranked[0].id;
  const b = ranked[1].id;
  const hit = byId(g, a).role === 'traditore' || byId(g, b).role === 'traditore';
  bump(g, bot.id, a, hit ? 1.3 : -2);
  bump(g, bot.id, b, hit ? 1.3 : -2);
  return [a, b];
}

// ---------- Interrogatorio ----------

export type Question = 'sospetto' | 'missione' | 'fiducia';

/** Prove pubbliche contro qualcuno, prese dal taccuino. */
export function evidence(g: Game, target: number): string[] {
  const out: string[] = [];
  for (const r of g.history) {
    if (r.mirror && r.mirror.id === target && r.mirror.play === 'sabotaggio') out.push('lo Specchio l\'ha mostrato mentre sabotava');
    for (const lw of r.lastWords ?? []) {
      const by = byId(g, lw.by);
      if (lw.target === target && by.role === 'fedele') {
        out.push(lw.kind === 'ucciso' ? `${by.name}, ucciso dai Traditori, sospettava di lui` : `${by.name}, Fedele bandito, l'ha accusato prima di uscire`);
      }
    }
    if (r.mission && r.mission.sabotages && r.mission.squad.includes(target)) {
      out.push(`era nella squadra di "${r.mission.name}", che è stata sabotata`);
    }
    if (r.banished && r.votes) {
      const votedBanished = r.votes.some((v) => v.voter === target && v.target === r.banished!.id);
      if (votedBanished && r.banished.role === 'fedele') out.push(`ha votato ${byId(g, r.banished.id).name}, che era Fedele`);
      if (!votedBanished && r.banished.role === 'traditore') out.push(`non ha votato ${byId(g, r.banished.id).name}, che era un Traditore`);
    }
  }
  return out;
}

export function botAnswer(g: Game, bot: Player, q: Question, rng: Rng): string {
  const others = alive(g).filter((p) => p.id !== bot.id);
  const mates = alive(g).filter((p) => p.role === 'traditore' && p.id !== bot.id);
  if (q === 'sospetto') {
    const t = byId(g, botSuspicionPick(g, bot, rng));
    const ev = evidence(g, t.id);
    let line = ev.length ? `Sospetto di ${t.name}: ${pick(ev, rng)}.` : `Sospetto di ${t.name}. Non ho prove, è una sensazione.`;
    // il "tell": i traditori proteggono i compagni più spesso dei fedeli
    if (bot.role === 'traditore' && mates.length && rng() < 0.35 * (g.event === 'banchetto' ? 1.8 : 1)) {
      line += ` Di ${pick(mates, rng).name}, invece, mi fido ciecamente.`;
    } else if (bot.role === 'fedele' && rng() < 0.15) {
      line += ` Di ${pick(others, rng).name}, invece, mi fido ciecamente.`;
    }
    return line;
  }
  if (q === 'missione') {
    const last = [...g.history].reverse().find((r) => r.mission);
    if (!last?.mission) return "Non c'è ancora stata nessuna missione.";
    if (!last.mission.squad.includes(bot.id)) return "Non ero nella squadra. Chiedete a chi c'era.";
    const sabotaged = g.lastPlays?.[bot.id] === 'sabotaggio';
    const wine = g.event === 'banchetto' ? 1.8 : 1;
    if (sabotaged && rng() < 0.4 * wine) return pick(['Oro... ovviamente oro. Perché me lo chiedi?', 'Ho giocato oro. Credo. Sì, oro.', 'Che domanda è? Oro, chiaro.'], rng);
    if (!sabotaged && rng() < 0.08) return 'Oro... perché mi guardate così?';
    return pick(['Ho giocato Oro.', 'Oro, senza esitare.', "Oro. E vorrei sapere chi non l'ha fatto."], rng);
  }
  // fiducia
  const last = [...g.history].reverse().find((r) => r.votes);
  const myVote = last?.votes?.find((v) => v.voter === bot.id);
  const vote = myVote ? ` L'ultima volta ho votato ${byId(g, myVote.target).name}.` : '';
  if (bot.role === 'traditore' && rng() < 0.3) return `Io? Ma se ho dato oro in ogni missione!${vote} Guardate gli altri.`;
  return pick(['Sono Fedele, lo giuro sul castello.', 'Controllate il taccuino: i fatti parlano per me.', 'Se mi bandite, domani mattina lo capirete.'], rng) + vote;
}


export function botSuspicionPick(g: Game, bot: Player, rng: Rng): number {
  const others = alive(g).filter((p) => p.id !== bot.id);
  if (bot.role === 'traditore') {
    const faithful = others.filter((p) => p.role === 'fedele');
    return mostSuspect(g, bot, faithful.length ? faithful : others, rng).id;
  }
  return mostSuspect(g, bot, others, rng).id;
}

export function botBallot(g: Game, bot: Player, candidates: number[], rng: Rng, sofar?: Map<number, number>): Ballot {
  // voto a catena: chi vota dopo tende a seguire la valanga
  if (sofar && sofar.size) {
    const s = sus(g, bot.id);
    for (const [t, n] of sofar) if (t !== bot.id) s[t] = (s[t] ?? 0) + 0.35 * n;
    const b = botBallotInner(g, bot, candidates, rng);
    for (const [t, n] of sofar) if (t !== bot.id) s[t] = (s[t] ?? 0) - 0.35 * n;
    return b;
  }
  return botBallotInner(g, bot, candidates, rng);
}

function botBallotInner(g: Game, bot: Player, candidates: number[], rng: Rng): Ballot {
  let pool = candidates.filter((id) => id !== bot.id).map((id) => byId(g, id));
  if (bot.role === 'traditore') {
    const faithful = pool.filter((p) => p.role === 'fedele');
    if (faithful.length) pool = faithful; // mai votare un compagno, se si può evitare
  }
  if (!pool.length) pool = alive(g).filter((p) => p.id !== bot.id);
  const target = mostSuspect(g, bot, pool, rng);
  return { voter: bot.id, target: target.id, useDagger: bot.item === 'pugnale' };
}

export function botMurderPick(g: Game, bot: Player, rng: Rng): number {
  const faithful = aliveFaithful(g);
  // uccide chi sospetta di più i traditori (chi li ha votati), altrimenti a caso
  const traitorIds = new Set(alive(g).filter((p) => p.role === 'traditore').map((p) => p.id));
  let best = pick(faithful, rng);
  let bestScore = -Infinity;
  for (const f of faithful) {
    const s = g.suspicion[f.id] ?? {};
    let score = rng();
    for (const [t, v] of Object.entries(s)) if (traitorIds.has(Number(t))) score += v;
    if (f.item === null && score > bestScore) {
      bestScore = score;
      best = f;
    }
  }
  void bot;
  return best.id;
}

export function botAcceptsRecruit(rng: Rng): boolean {
  return rng() < 0.55;
}

export function botEndVote(g: Game, bot: Player, rng: Rng): boolean {
  if (bot.role === 'traditore') return true;
  // un fedele vuole chiudere solo se nessuno gli sembra davvero sospetto
  const s = sus(g, bot.id);
  const maxSus = Math.max(0, ...alive(g).filter((p) => p.id !== bot.id).map((p) => s[p.id] ?? 0));
  return maxSus < 1.5 && rng() < 0.7;
}

// ---------- Aggiornamento sospetti da eventi pubblici ----------

/** Dopo un voto: chi ha votato un fedele bandito diventa sospetto, chi ha centrato un traditore meno. */
export function learnFromVote(g: Game, ballots: Ballot[], banished: Player | null) {
  for (const bot of bots(g)) {
    for (const b of ballots) {
      if (b.target === bot.id) bump(g, bot.id, b.voter, 0.8); // mi hai votato: ti tengo d'occhio
      if (!banished) continue;
      if (b.target === banished.id) {
        bump(g, bot.id, b.voter, banished.role === 'fedele' ? 0.9 : -1.2);
      } else if (banished.role === 'traditore') {
        // chi ha difeso il traditore votando altrove è un po' sospetto
        bump(g, bot.id, b.voter, 0.3);
      }
    }
  }
}

/** I sussurri della notte: il nome più sospettato pesa un po' per tutti. */
export function learnFromWhispers(g: Game, ids: number[]) {
  for (const bot of bots(g)) for (const id of ids) bump(g, bot.id, id, 0.5);
}

/** Chi viene assassinato non era sospettato dai traditori: chi lo accusava sembra innocente... o furbo. */
export function learnFromMurder(g: Game, victim: number) {
  for (const bot of bots(g)) {
    const victimSus = g.suspicion[victim] ?? {};
    for (const [t, v] of Object.entries(victimSus)) if (v > 0) bump(g, bot.id, Number(t), 0.4);
  }
}

/**
 * Istinto: al tavolo i bot "leggono" le facce. Ogni giorno un fedele ha una
 * piccola probabilità di sentire puzza di bruciato vicino a un vero traditore
 * (e ogni tanto si sbaglia). Senza questo, i bot sarebbero ciechi.
 */
export function botIntuition(g: Game, rng: Rng, strength = 0.2) {
  const traitors = alive(g).filter((p) => p.role === 'traditore');
  for (const bot of bots(g)) {
    if (bot.role !== 'fedele' || !traitors.length) continue;
    if (rng() < strength) bump(g, bot.id, pick(traitors, rng).id, 0.9);
    if (rng() < strength * 0.6) {
      const others = alive(g).filter((p) => p.id !== bot.id);
      bump(g, bot.id, pick(others, rng).id, 0.6);
    }
  }
}

// ---------- Minigioco, specchio, ultime parole ----------

/** Precisione del bot nel minigioco. I traditori a volte sbagliano apposta. */
export function botQuality(bot: Player, rng: Rng): number {
  if (bot.role === 'traditore' && rng() < 0.3) return 0.15 + rng() * 0.2;
  return 0.5 + rng() * 0.5;
}

export function learnFromMirror(g: Game, id: number, play: MissionPlay) {
  for (const bot of bots(g)) {
    if (bot.role !== 'fedele') continue;
    bump(g, bot.id, id, play === 'sabotaggio' ? 5 : -1);
  }
}

/** Chi parla per ultimo: un fedele bandito o ucciso dice il vero (per quel che sa). */
export function learnFromLastWords(g: Game, by: Player, target: number) {
  const w = by.role === 'fedele' ? 1.1 : -0.5;
  for (const bot of bots(g)) if (bot.role === 'fedele') bump(g, bot.id, target, w);
}

export function botLastWordsTarget(g: Game, bot: Player, rng: Rng): number | null {
  const others = alive(g).filter((p) => p.id !== bot.id);
  if (!others.length) return null;
  if (bot.role === 'traditore') {
    const f = others.filter((p) => p.role === 'fedele');
    return pick(f.length ? f : others, rng).id; // depista fino all'ultimo
  }
  return mostSuspect(g, bot, others, rng).id;
}

/** Diario della vittima: il bot ucciso sospettava di qualcuno. */
export function diaryTarget(g: Game, victim: Player, rng: Rng): number | null {
  const others = alive(g).filter((p) => p.id !== victim.id);
  if (!others.length) return null;
  return mostSuspect(g, victim, others, rng).id;
}
