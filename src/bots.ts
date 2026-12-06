// Cervello dei bot: usano solo informazioni pubbliche (più il proprio ruolo e,
// se traditori, i compagni). Niente imbrogli.
import { personaOf, recordClaim, lastWitnessClaim, contradictionsOf, Contradiction, pactWith } from './persona';
import {
  Game, Player, Rng, MissionPlay, Ballot, Role, MissionFlag, Shadow, alive, aliveFaithful, byId, pick, shuffle,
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
    // la credibilità pubblica abbassa il sospetto: chi ha smascherato traditori è "pulito"... o furbo
    const noise = personaOf(bot)?.noise ?? 1;
    const score = (s[c.id] ?? 0) - 0.4 * reputation(g, c.id).score + rng() * 1.2 * noise;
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
export function learnFromMission(g: Game, squad: number[], sabotages: number, flags?: MissionFlag[]) {
  if (flags) {
    // indizi mirati: il tratto di corda, la barca, chi ha sbagliato
    for (const bot of bots(g)) {
      if (bot.role !== 'fedele') continue;
      for (const f of flags) for (const id of f.ids) if (id !== bot.id) bump(g, bot.id, id, f.weight);
      if (!sabotages) for (const id of squad) if (id !== bot.id) bump(g, bot.id, id, -0.25);
    }
    return;
  }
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
  for (const c of contradictionsOf(g, target)) out.push(`si è contraddetto (${c.text.replace(/^\S+ /, '')})`);
  // movimenti: votava sempre come un traditore smascherato
  for (const r of g.history) {
    if (!r.banished || r.banished.role !== 'traditore') continue;
    const t = r.banished.id;
    let same = 0;
    for (const h of g.history) {
      const vt = h.votes?.find((v) => v.voter === t);
      const vx = h.votes?.find((v) => v.voter === target);
      if (vt && vx && vt.target === vx.target && vx.target !== t) same++;
    }
    if (same >= 2 && target !== t) out.push(`votava come ${byId(g, t).name}, che era un Traditore (${same} volte)`);
  }
  for (const r of g.history) {
    for (const c of r.clues ?? []) if (c.target === target) out.push(`un indizio della notte punta su di lui («${c.text}»)`);
    if (r.mirror && r.mirror.id === target && r.mirror.play === 'sabotaggio') out.push('lo Specchio l\'ha mostrato mentre sabotava');
    for (const lw of r.lastWords ?? []) {
      const by = byId(g, lw.by);
      if (lw.target === target && by.role === 'fedele') {
        out.push(lw.kind === 'ucciso' ? `${by.name}, ucciso dai Traditori, sospettava di lui` : `${by.name}, Fedele bandito, l'ha accusato prima di uscire`);
      }
    }
    for (const d of r.defenses ?? []) {
      const t = byId(g, d.target);
      if (d.by === target && !t.alive && t.fate === 'bandito' && t.role === 'traditore') out.push(`aveva difeso ${t.name}, che era un Traditore`);
    }
    for (const poll of r.polls ?? []) {
      const t = byId(g, poll.target);
      const revealed = !t.alive && t.fate === 'bandito';
      if (revealed && t.role === 'traditore' && poll.no.includes(target)) out.push(`nel sondaggio ha difeso ${t.name}, che era un Traditore`);
    }
    if (r.mission?.flags) {
      for (const f of r.mission.flags) if (f.ids.includes(target)) out.push(f.why);
    } else if (r.mission && r.mission.sabotages && r.mission.squad.includes(target)) {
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
    const c = botWitnessClaim(g, bot, rng);
    if (c) {
      const contra = recordClaim(g, { kind: 'witness', round: g.round, by: bot.id, target: c.target, value: c.claim });
      if (contra) learnFromContradiction(g, contra);
      return `Nella prova ho visto la carta di ${byId(g, c.target).name}: era ${c.claim === 'sabotaggio' ? 'SABOTAGGIO' : 'oro'}.`;
    }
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
  // l'alibi del voto: chi ha votato un traditore smascherato lo rivendica; un traditore a volte se lo inventa
  for (const r of [...g.history].reverse()) {
    if (!r.banished || r.banished.role !== 'traditore' || !r.votes) continue;
    const real = r.votes.find((v) => v.voter === bot.id);
    const name = byId(g, r.banished.id).name;
    if (real?.target === r.banished.id) {
      recordClaim(g, { kind: 'vote', round: g.round, by: bot.id, target: r.banished.id, about: r.round });
      return `Il giorno ${r.round} ho votato ${name}, ed era un Traditore. Controllate pure il taccuino.`;
    }
    if (bot.role === 'traditore' && real && rng() < 0.35) {
      const contra = recordClaim(g, { kind: 'vote', round: g.round, by: bot.id, target: r.banished.id, about: r.round });
      if (contra) learnFromContradiction(g, contra);
      return `Il giorno ${r.round} ho votato ${name}, ed era un Traditore. Fidatevi di me.`;
    }
    break;
  }
  const rep = reputation(g, bot.id);
  if (rep.plus.length) return `Guardate i fatti: ${rep.plus[0]}. Chi altro può dire lo stesso?`;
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
  // i patti si rispettano… quasi sempre (un traditore li rompe più volentieri)
  const pacts = pactWith(g, bot.id);
  if (pacts.length && !(bot.role === 'traditore' && rng() < 0.35)) {
    const kept = candidates.filter((c) => !pacts.includes(c));
    if (kept.length) candidates = kept;
  }
  // i Traditori seguono il segnale delle ombre
  if (bot.role === 'traditore' && g.signal && g.signal.round === g.round && candidates.includes(g.signal.target)
    && g.signal.target !== bot.id && byId(g, g.signal.target).alive && rng() < 0.85) {
    return { voter: bot.id, target: g.signal.target, useDagger: bot.item === 'pugnale' };
  }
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
      if (b.target === bot.id) bump(g, bot.id, b.voter, 0.8 * (personaOf(bot)?.retaliate ?? 1)); // mi hai votato: ti tengo d'occhio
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
export function botIntuition(g: Game, rng: Rng, strength = 0) {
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

// ---------- Tavolo interattivo ----------

/** Cosa pensa un bot di qualcuno. I traditori difendono i compagni: è un indizio. */
export function botOpinion(g: Game, bot: Player, about: Player, rng: Rng): string {
  if (about.id === bot.id) return 'Di me? Sono la persona più onesta di questo castello.';
  const ev = evidence(g, about.id);
  if (bot.role === 'traditore') {
    if (about.role === 'traditore') {
      if (rng() < 0.7) {
        recordClaim(g, { kind: 'trust', round: g.round, by: bot.id, target: about.id });
        return pick([`${about.name}? Mi fido. Lasciatelo stare.`, `Su ${about.name} metterei la mano sul fuoco.`, `Accusare ${about.name} è una perdita di tempo.`], rng);
      }
      return `${about.name}… non saprei, onestamente.`;
    }
    return ev.length ? `${about.name} ${pick(ev, rng)}. Fate voi.` : `${about.name} non mi convince. Parla troppo poco.`;
  }
  const score = sus(g, bot.id)[about.id] ?? 0;
  if (score > 1.2) return ev.length ? `${about.name}? Non mi convince: ${pick(ev, rng)}.` : `${about.name} non mi convince, e non so spiegare perché.`;
  if (score < -0.3) {
    recordClaim(g, { kind: 'trust', round: g.round, by: bot.id, target: about.id });
    return `Di ${about.name} mi fido, per ora.`;
  }
  return `${about.name}? Non ho ancora capito da che parte sta.`;
}

/** Il tavolo reagisce a un'accusa: le prove pesano più delle sensazioni. */
export function reactToAccusation(g: Game, accuser: Player, target: Player, withEvidence: boolean) {
  for (const bot of bots(g)) {
    if (bot.id === target.id) {
      bump(g, bot.id, accuser.id, 0.6 * (personaOf(bot)?.retaliate ?? 1)); // chi mi accusa lo tengo d'occhio
      continue;
    }
    if (bot.role !== 'fedele') continue;
    const weight = credibilityWeight(g, accuser.id);
    bump(g, bot.id, target.id, (withEvidence ? 0.7 : 0.25) * weight);
    if (!withEvidence && weight <= 1) bump(g, bot.id, accuser.id, 0.1);
  }
}

/** Un bot accusato si difende, spesso contrattaccando. */
export function botDefense(g: Game, bot: Player, accuser: Player, rng: Rng): string {
  const ev = evidence(g, accuser.id);
  if (ev.length && rng() < 0.7) return `Parla proprio ${accuser.name}, che ${pick(ev, rng)}!`;
  if (bot.role === 'traditore' && rng() < 0.3) return pick(['Io? Io… no. Assolutamente no.', 'Stai sbagliando persona, e lo sai.'], rng);
  return pick([`${accuser.name}, accusi me per coprire qualcun altro.`, 'Guardate il taccuino: io sono pulito.', 'Votatemi pure. Domani vi pentirete.'], rng);
}

/** Alzata di mano: il bot è favorevole a bandire `target`? */
export function botPollVote(g: Game, bot: Player, target: Player, rng: Rng, proposer?: Player): boolean {
  if (bot.id === target.id) return false;
  const follow = proposer ? (credibilityWeight(g, proposer.id) - 1) * 0.8 : 0;
  if (bot.role === 'traditore') {
    if (target.role === 'traditore') return rng() < 0.25; // difendere un compagno in pubblico è rischioso, ma succede
    return rng() < 0.75;
  }
  const s = sus(g, bot.id);
  const others = alive(g).filter((p) => p.id !== bot.id);
  const avg = others.reduce((t, p) => t + (s[p.id] ?? 0), 0) / Math.max(1, others.length);
  return (s[target.id] ?? 0) + follow + (rng() - 0.5) * 1.2 > avg + 0.5;
}

export type HumanReply = 'prove' | 'sbagli' | 'ribalta';

/**
 * Un umano risponde a un bot che lo accusa. Ritorna la battuta del bot.
 * "Prove?" smaschera le accuse senza fondamento; "Ribalta" rimanda l'accusa.
 */
export function replyToBot(g: Game, human: Player, bot: Player, kind: HumanReply, rng: Rng): string {
  const ev = evidence(g, human.id);
  if (kind === 'prove') {
    if (ev.length) {
      for (const b of bots(g)) if (b.role === 'fedele' && b.id !== bot.id) bump(g, b.id, human.id, 0.3);
      return `Le prove? ${human.name} ${pick(ev, rng)}.`;
    }
    for (const b of bots(g)) if (b.role === 'fedele' && b.id !== bot.id) {
      bump(g, b.id, bot.id, 0.4);
      bump(g, b.id, human.id, -0.3);
    }
    return pick(['Prove… nessuna. È una sensazione.', 'Non ne ho. Ma non mi fido lo stesso.', 'Lo vedrete.'], rng);
  }
  if (kind === 'sbagli') {
    const rep = reputation(g, human.id);
    if (rep.score >= 3) {
      // l'alibi conta: chi ha già smascherato un traditore viene creduto
      for (const b of bots(g)) if (b.role === 'fedele') {
        bump(g, b.id, human.id, -0.7);
        if (b.id !== bot.id) bump(g, b.id, bot.id, 0.3);
      }
      return pick([`Hai ragione, ${human.name}: ${rep.plus[0]}. Ritiro tutto.`, `Va bene, il tuo passato parla per te. Per ora.`], rng);
    }
    for (const b of bots(g)) if (b.role === 'fedele') bump(g, b.id, human.id, -0.1);
    return pick(['Vedremo chi si sbaglia.', 'Lo dicono tutti.', 'Forse. Ma tienilo a mente: ti guardo.'], rng);
  }
  reactToAccusation(g, human, bot, evidence(g, bot.id).length > 0);
  return botDefense(g, bot, human, rng);
}

// ---------- Credibilità ----------

/** Ruolo noto a tutti: banditi (rivelati) e vittime (sempre Fedeli). */
export function revealedRole(g: Game, id: number): Role | null {
  for (const r of g.history) {
    if (r.banished?.id === id) return r.banished.role;
    if (r.murdered === id || r.poisonDeath === id || r.poisoned === id) return 'fedele';
  }
  return null;
}

export interface Reputation {
  score: number;
  plus: string[];
  minus: string[];
}

const repCache = new WeakMap<Game, { key: string; map: Map<number, Reputation> }>();

/**
 * Credibilità pubblica: chi ha votato, accusato o messo alla mano un Traditore
 * poi smascherato guadagna punti; chi se l'è presa con Fedeli ne perde.
 * Anche un Traditore può guadagnarla, sacrificando un compagno.
 */
export function reputation(g: Game, id: number): Reputation {
  const key = `${g.history.length}:${JSON.stringify(g.history[g.history.length - 1] ?? '')}`;
  let c = repCache.get(g);
  if (!c || c.key !== key) {
    c = { key, map: new Map() };
    repCache.set(g, c);
  }
  const hit = c.map.get(id);
  if (hit) return hit;
  const rep: Reputation = { score: 0, plus: [], minus: [] };
  const add = (v: number, why: string) => {
    rep.score += v;
    (v > 0 ? rep.plus : rep.minus).push(why);
  };
  for (const r of g.history) {
    if (r.banished && r.votes?.some((v) => v.voter === id && v.target === r.banished!.id)) {
      const n = byId(g, r.banished.id).name;
      if (r.banished.role === 'traditore') add(2, `ha votato ${n}, che era un Traditore`);
      else add(-1, `ha votato ${n}, che era Fedele`);
    }
    for (const a of r.accusations ?? []) {
      if (a.by !== id) continue;
      const role = revealedRole(g, a.target);
      const n = byId(g, a.target).name;
      if (role === 'traditore') add(a.reason ? 3 : 2.5, `aveva accusato ${n} prima che si scoprisse Traditore`);
      else if (role === 'fedele') add(-1.5, `aveva accusato ${n}, che era Fedele`);
    }
    for (const d of r.defenses ?? []) {
      if (d.by !== id) continue;
      const role = revealedRole(g, d.target);
      if (role === 'traditore') add(-2.5, `aveva difeso ${byId(g, d.target).name}, che era un Traditore`);
      else if (role === 'fedele') add(0.5, `aveva difeso ${byId(g, d.target).name}, che era Fedele`);
    }
    for (const p of r.polls ?? []) {
      const role = revealedRole(g, p.target);
      const n = byId(g, p.target).name;
      if (p.yes.includes(id)) {
        if (role === 'traditore') add(1, `ha alzato la mano contro ${n} (Traditore)`);
        else if (role === 'fedele') add(-0.5, `ha alzato la mano contro ${n} (Fedele)`);
      } else if (p.no.includes(id) && role === 'traditore') add(-2, `ha difeso ${n} (Traditore) nel sondaggio`);
    }
    if (r.mission?.squad.includes(id)) {
      const flagged = r.mission.flags?.filter((f) => f.ids.includes(id)) ?? [];
      if (r.mission.sabotages === 0) add(0.5, `era nella squadra pulita di "${r.mission.name}"`);
      else if (r.mission.flags) {
        for (const f of flagged) add(f.ids.length === 1 ? -1 : -0.5, f.why);
      } else add(-0.5, `era nella squadra sabotata di "${r.mission.name}"`);
    }
    if (r.mirror?.id === id && r.mirror.play === 'sabotaggio') add(-6, "lo Specchio l'ha visto sabotare");
    if (r.poisoned === id) add(4, 'i Traditori lo hanno avvelenato: è Fedele');
    for (const c of r.contradictions ?? []) if (c.by === id) add(-2.5 * c.weight, `si è contraddetto: ${c.text.replace(/^\S+ /, '')}`);
  }
  rep.plus.sort((a, b) => b.length - a.length);
  c.map.set(id, rep);
  return rep;
}

export function stars(g: Game, id: number): string {
  const s = reputation(g, id).score;
  return s >= 6 ? '★★' : s >= 3 ? '★' : '';
}

/** Quanto pesano le accuse di qualcuno, in base alla sua credibilità. */
export function credibilityWeight(g: Game, id: number): number {
  const s = reputation(g, id).score;
  return s >= 6 ? 2 : s >= 3 ? 1.6 : s <= -2 ? 0.6 : 1;
}

// ---------- Prove speciali ----------

/** Enigma: il bot risponde giusto? I traditori a volte sbagliano apposta. */
export function botRiddle(bot: Player, rng: Rng): boolean {
  if (bot.role === 'traditore' && rng() < 0.35) return false;
  return rng() < 0.85;
}

/** Testimoni: il bot ricorda cosa ha visto (solo lui). */
export function botWitness(g: Game, bot: Player, target: number, seen: MissionPlay) {
  g.witness = [...(g.witness ?? []), { round: g.round, by: bot.id, target, seen }];
  if (bot.role === 'fedele') bump(g, bot.id, target, seen === 'sabotaggio' ? 6 : -1.5);
}

/**
 * Cosa dichiara un bot su ciò che ha visto. I Fedeli dicono il vero; i
 * Traditori coprono i compagni e a volte incastrano un Fedele.
 */
export function botWitnessClaim(g: Game, bot: Player, rng: Rng): { target: number; claim: MissionPlay } | null {
  const w = [...(g.witness ?? [])].reverse().find((x) => x.by === bot.id && g.round - x.round <= 1);
  if (!w || !byId(g, w.target).alive) return null;
  if (bot.role === 'fedele') return { target: w.target, claim: w.seen };
  // chi mente deve ricordarsi la sua bugia… e a volte non ci riesce
  const prev = lastWitnessClaim(g, bot.id);
  if (prev && prev.target === w.target) {
    if (rng() < 0.78) return { target: w.target, claim: prev.value };
    return { target: w.target, claim: prev.value === 'oro' ? 'sabotaggio' : 'oro' };
  }
  const t = byId(g, w.target);
  if (t.role === 'traditore') return { target: w.target, claim: 'oro' };
  return { target: w.target, claim: rng() < 0.4 ? 'sabotaggio' : 'oro' };
}

/** Il tavolo ascolta una testimonianza: pesa per la credibilità di chi parla. */
export function learnFromClaim(g: Game, by: Player, target: number, claim: MissionPlay) {
  const w = credibilityWeight(g, by.id);
  for (const bot of bots(g)) {
    if (bot.role !== 'fedele' || bot.id === by.id) continue;
    if (claim === 'sabotaggio') bump(g, bot.id, target, 1.2 * w);
    else bump(g, bot.id, target, -0.3 * w);
  }
}

/** Una contraddizione scoperta: i Fedeli ne tengono conto. */
export function learnFromContradiction(g: Game, c: Contradiction) {
  for (const bot of bots(g)) if (bot.role === 'fedele' && bot.id !== c.by) bump(g, bot.id, c.by, 2.2 * c.weight);
}

// ---------- Traditori bot: le azioni d'ombra ----------

/** Quanto il tavolo (i bot) sospetta di qualcuno, in media. */
function tableSuspicion(g: Game, id: number): number {
  const maps = Object.values(g.suspicion);
  if (!maps.length) return 0;
  return maps.reduce((t, m) => t + (m[id] ?? 0), 0) / maps.length;
}

/** Il Fedele più sospettato: incastrarlo o farlo votare è credibile. */
export function likelyScapegoat(g: Game, rng: Rng): number | null {
  const f = aliveFaithful(g);
  if (!f.length) return null;
  return shuffle(f, rng).sort((a, b) => tableSuspicion(g, b.id) - tableSuspicion(g, a.id))[0].id;
}

export function botShadow(g: Game, rng: Rng): Shadow {
  const r = rng();
  if (r < 0.55) {
    const t = likelyScapegoat(g, rng);
    return t === null ? { kind: 'none' } : { kind: 'frame', target: t };
  }
  if (r < 0.8) {
    const f = aliveFaithful(g);
    return f.length ? { kind: 'steal', target: pick(f, rng).id } : { kind: 'none' };
  }
  return { kind: 'none' };
}

export function botWantsPoison(rng: Rng): boolean {
  return rng() < 0.2;
}

export function learnFromClue(g: Game, target: number) {
  for (const bot of bots(g)) if (bot.role === 'fedele' && bot.id !== target) bump(g, bot.id, target, 1.0);
}

export function learnFromPoison(g: Game, target: number) {
  for (const bot of bots(g)) if (bot.role === 'fedele') bump(g, bot.id, target, -4);
}

// ---------- Situazioni al tavolo ----------

/** Due bot che si sussurrano: i Traditori lo fanno più spesso tra loro. */
export function whisperPair(g: Game, rng: Rng): [Player, Player] | null {
  const bs = alive(g).filter((p) => p.isBot);
  if (bs.length < 2) return null;
  const tb = bs.filter((p) => p.role === 'traditore');
  if (tb.length >= 2 && rng() < 0.55) {
    const [a, b] = shuffle(tb, rng);
    return [a, b];
  }
  const [a, b] = shuffle(bs, rng);
  return [a, b];
}

/** Di chi si parlava nel sussurro, secondo chi lo racconta. */
export function whisperStory(g: Game, teller: Player, other: Player, truth: number, rng: Rng): number {
  // i fedeli raccontano il vero; due traditori devono inventarsi la stessa storia… e spesso sbagliano
  if (teller.role === 'fedele' && other.role === 'fedele') return truth;
  if (rng() < 0.5) return truth;
  const pool = alive(g).filter((p) => p.id !== teller.id && p.id !== other.id && p.id !== truth);
  return pool.length ? pick(pool, rng).id : truth;
}

/** Un gesto che tradisce: più frequente nei traditori. */
export function tell(g: Game, rng: Rng): { who: Player; text: string } | null {
  const bs = alive(g).filter((p) => p.isBot);
  if (!bs.length) return null;
  const tb = bs.filter((p) => p.role === 'traditore');
  const who = tb.length && rng() < 0.65 ? pick(tb, rng) : pick(bs, rng);
  const mates = alive(g).filter((p) => p.role === 'traditore' && p.id !== who.id);
  const other = who.role === 'traditore' && mates.length && rng() < 0.6 ? pick(mates, rng) : pick(alive(g).filter((p) => p.id !== who.id), rng);
  const t = pick([
    `${who.name} cerca con lo sguardo ${other.name} ogni volta che si parla di Traditori.`,
    `${who.name} si tormenta l'anello mentre ${other.name} parla.`,
    `${who.name} ride un po' troppo forte a una battuta di ${other.name}.`,
    `${who.name} si irrigidisce quando qualcuno nomina ${other.name}.`,
  ], rng);
  return { who, text: t };
}

/** Lite tra due bot: spesso un fedele contro un traditore. */
export function quarrelPair(g: Game, rng: Rng): [Player, Player] | null {
  const bs = alive(g).filter((p) => p.isBot);
  if (bs.length < 2) return null;
  const tb = bs.filter((p) => p.role === 'traditore');
  const fb = bs.filter((p) => p.role === 'fedele');
  if (tb.length && fb.length && rng() < 0.6) return shuffle([pick(tb, rng), pick(fb, rng)], rng) as [Player, Player];
  const [a, b] = shuffle(bs, rng);
  return [a, b];
}

/** Il bot accetta di non votare chi gli propone un patto? I traditori accettano volentieri (per poi tradire). */
export function botAcceptsPact(g: Game, bot: Player, other: Player, rng: Rng): boolean {
  if (bot.role === 'traditore') return rng() < 0.8;
  return (sus(g, bot.id)[other.id] ?? 0) < 1 && rng() < 0.7;
}
