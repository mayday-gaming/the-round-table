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

export function botMissionPlay(g: Game, bot: Player, rng: Rng): MissionPlay {
  if (bot.role !== 'traditore') return 'oro';
  // vicino alla fine i traditori sabotano di più (il montepremi sarà loro)
  const late = alive(g).length <= g.finalSize + 2;
  return rng() < (late ? 0.15 : 0.35) ? 'sabotaggio' : 'oro';
}

export function botSuspicionPick(g: Game, bot: Player, rng: Rng): number {
  const others = alive(g).filter((p) => p.id !== bot.id);
  if (bot.role === 'traditore') {
    const faithful = others.filter((p) => p.role === 'fedele');
    return mostSuspect(g, bot, faithful.length ? faithful : others, rng).id;
  }
  return mostSuspect(g, bot, others, rng).id;
}

export function botBallot(g: Game, bot: Player, candidates: number[], rng: Rng): Ballot {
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
export function botIntuition(g: Game, rng: Rng, strength = 0.42) {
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
