// Il carattere dei bot e la memoria di ciò che ognuno ha dichiarato al tavolo.
// Le dichiarazioni si possono confrontare con il taccuino: chi mente rischia
// di contraddirsi, e una contraddizione è l'indizio più forte del gioco.
import { Game, Player, Rng, MissionPlay, byId, pick, shuffle, record } from './game';

export type PersonaId = 'sospettoso' | 'chiacchierone' | 'freddo' | 'permaloso' | 'diplomatico' | 'teatrale';

export interface Persona {
  emoji: string;
  label: string;
  /** quanto spesso prende la parola */
  talk: number;
  /** quanto sbaglia nel giudicare (rumore nei sospetti) */
  noise: number;
  /** quanto si lega al dito le accuse */
  retaliate: number;
  openers: string[];
  closers: string[];
}

export const PERSONAS: Record<PersonaId, Persona> = {
  sospettoso: {
    emoji: '🦊', label: 'sospettoso', talk: 1.2, noise: 1.4, retaliate: 1.2,
    openers: ['Non mi fido di nessuno, ma…', 'Ve lo dico da giorni:', 'Guardatevi le spalle.'],
    closers: ['E tenete d\'occhio anche me, se volete.', 'Io dormo con un occhio aperto.'],
  },
  chiacchierone: {
    emoji: '🦜', label: 'chiacchierone', talk: 2, noise: 1.2, retaliate: 1,
    openers: ['Allora, ascoltate:', 'Posso dire una cosa? Anzi due.', 'Scusate, devo parlare io adesso.'],
    closers: ['…e comunque il vino ieri era annacquato.', 'Ma questo è solo il mio parere, eh.'],
  },
  freddo: {
    emoji: '🧊', label: 'freddo', talk: 0.6, noise: 0.6, retaliate: 0.8,
    openers: ['Fatti.', 'Taccuino alla mano:'],
    closers: [],
  },
  permaloso: {
    emoji: '🦔', label: 'permaloso', talk: 1, noise: 1, retaliate: 2.5,
    openers: ['Sapete cosa?', 'Me la sono legata al dito.'],
    closers: ['E non lo dimentico.', 'Ve la farò pagare al voto.'],
  },
  diplomatico: {
    emoji: '🕊', label: 'diplomatico', talk: 1, noise: 0.9, retaliate: 0.6,
    openers: ['Calma, ragioniamo.', 'Non facciamo errori stavolta.'],
    closers: ['Votiamo con la testa, non con la pancia.'],
  },
  teatrale: {
    emoji: '🎭', label: 'teatrale', talk: 1.4, noise: 1.3, retaliate: 1.3,
    openers: ['Per tutti i fantasmi del castello!', 'Ah, il tradimento!', 'Che dramma, che dramma.'],
    closers: ['Ricordatevi queste parole quando calerà la notte!', 'Il sipario sta per cadere.'],
  },
};

export function assignPersonas(g: Game, rng: Rng) {
  const ids = Object.keys(PERSONAS) as PersonaId[];
  let pool: PersonaId[] = [];
  for (const p of g.players) {
    if (!p.isBot) continue;
    if (!pool.length) pool = shuffle(ids, rng);
    p.persona = pool.pop();
  }
}

export const personaOf = (p: Player): Persona | null => (p.persona ? PERSONAS[p.persona] : null);

/** Nome con l'emoji del carattere: "🦊 Ginevra". */
export function tagName(p: Player): string {
  const per = personaOf(p);
  return per ? `${per.emoji} ${p.name}` : p.name;
}

/** Ogni carattere parla a modo suo. */
export function voice(p: Player, text: string, rng: Rng): string {
  const per = personaOf(p);
  if (!per) return text;
  let t = text;
  if (per.openers.length && rng() < (per.talk > 1.3 ? 0.55 : 0.35)) t = `${pick(per.openers, rng)} ${t}`;
  if (per.closers.length && rng() < 0.22) t = `${t} ${pick(per.closers, rng)}`;
  return t;
}

// ---------- dichiarazioni e contraddizioni ----------

export type Claim =
  | { kind: 'witness'; round: number; by: number; target: number; value: MissionPlay }
  | { kind: 'vote'; round: number; by: number; target: number; about: number }
  | { kind: 'trust'; round: number; by: number; target: number }
  | { kind: 'accuse'; round: number; by: number; target: number }
  | { kind: 'defend'; round: number; by: number; target: number }
  /** «stasera voto X» */
  | { kind: 'promise'; round: number; by: number; target: number }
  /** «io non voto te, tu non voti me» */
  | { kind: 'pact'; round: number; by: number; target: number };

export interface Contradiction {
  by: number;
  text: string;
  /** quanto pesa: 1 = bugia provata, 0.5 = cambio di idea */
  weight: number;
}

const playName = (v: MissionPlay) => (v === 'sabotaggio' ? 'SABOTAGGIO' : 'oro');

/**
 * Registra una dichiarazione pubblica e la confronta con quelle precedenti e
 * con il taccuino. Ritorna la contraddizione, se c'è.
 */
export function recordClaim(g: Game, c: Claim): Contradiction | null {
  const claims = (g.claims ??= []);
  const n = (id: number) => byId(g, id).name;
  let found: Contradiction | null = null;

  if (c.kind === 'witness') {
    const prev = claims.find((x) => x.kind === 'witness' && x.by === c.by && x.target === c.target && x.round >= c.round - 1) as Extract<Claim, { kind: 'witness' }> | undefined;
    if (prev && prev.value !== c.value) {
      found = { by: c.by, weight: 1, text: `${n(c.by)} aveva detto che la carta di ${n(c.target)} era ${playName(prev.value)}, ora dice ${playName(c.value)}` };
    }
  } else if (c.kind === 'vote') {
    // si confronta con i voti scritti nel taccuino
    const r = g.history.find((h) => h.round === c.about);
    const real = r?.votes?.find((v) => v.voter === c.by);
    if (real && real.target !== c.target) {
      found = { by: c.by, weight: 1, text: `${n(c.by)} dice di aver votato ${n(c.target)} il giorno ${c.about}, ma il taccuino dice ${n(real.target)}` };
    }
  } else if (c.kind === 'accuse' || c.kind === 'defend') {
    const opposite = c.kind === 'accuse' ? 'defend' : 'accuse';
    const prev = claims.find((x) => x.kind === opposite && x.by === c.by && x.target === c.target && x.round < c.round);
    if (prev) {
      found = {
        by: c.by, weight: 0.5,
        text: c.kind === 'accuse' ? `${n(c.by)} aveva difeso ${n(c.target)} e ora lo accusa` : `${n(c.by)} aveva accusato ${n(c.target)} e ora lo difende`,
      };
    }
  }
  claims.push(c);
  if (found) addContradiction(g, found);
  return found;
}

/** Dopo il voto: chi aveva detto «mi fido» e poi ha votato quella persona. */
export function checkVotesAgainstTrust(g: Game, ballots: { voter: number; target: number }[]): Contradiction[] {
  const out: Contradiction[] = [];
  for (const b of ballots) {
    const said = (g.claims ?? []).find((x) => x.kind === 'trust' && x.by === b.voter && x.target === b.target && x.round >= g.round - 1);
    if (!said) continue;
    const c = { by: b.voter, weight: 0.7, text: `${byId(g, b.voter).name} aveva detto di fidarsi di ${byId(g, b.target).name}, poi l'ha votato` };
    addContradiction(g, c);
    out.push(c);
  }
  return out;
}

function addContradiction(g: Game, c: Contradiction) {
  const r = record(g);
  if ((r.contradictions ?? []).some((x) => x.text === c.text)) return;
  r.contradictions = [...(r.contradictions ?? []), c];
}

/** Contraddizioni di qualcuno, per il taccuino e la credibilità. */
export function contradictionsOf(g: Game, id: number): Contradiction[] {
  return g.history.flatMap((r) => r.contradictions ?? []).filter((c) => c.by === id);
}

/** L'ultima versione che un bot ha dato su una carta vista. */
export function lastWitnessClaim(g: Game, by: number): Extract<Claim, { kind: 'witness' }> | undefined {
  return [...(g.claims ?? [])].reverse().find((x) => x.kind === 'witness' && x.by === by) as Extract<Claim, { kind: 'witness' }> | undefined;
}

/** Dopo il voto: promesse non mantenute e patti traditi. */
export function checkPromises(g: Game, ballots: { voter: number; target: number }[]): Contradiction[] {
  const out: Contradiction[] = [];
  const n = (id: number) => byId(g, id).name;
  for (const c of g.claims ?? []) {
    if (c.round !== g.round) continue;
    const b = ballots.find((x) => x.voter === c.by);
    if (!b) continue;
    let found: Contradiction | null = null;
    if (c.kind === 'promise' && b.target !== c.target) {
      found = { by: c.by, weight: 0.8, text: `${n(c.by)} aveva detto che avrebbe votato ${n(c.target)}, poi ha votato ${n(b.target)}` };
    } else if (c.kind === 'pact' && b.target === c.target) {
      found = { by: c.by, weight: 1, text: `${n(c.by)} aveva fatto un patto con ${n(c.target)}, poi l'ha votato` };
    }
    if (found && !out.some((x) => x.text === found!.text)) {
      addContradiction(g, found);
      out.push(found);
    }
  }
  return out;
}

/** Il bot ha un patto con qualcuno per oggi? */
export function pactWith(g: Game, by: number): number[] {
  return (g.claims ?? []).filter((c) => c.kind === 'pact' && c.by === by && c.round === g.round).map((c) => c.target);
}

/** Due persone raccontano lo stesso sussurro in modo diverso. */
export function whisperMismatch(g: Game, a: number, b: number, aSaid: number, bSaid: number): Contradiction[] {
  if (aSaid === bSaid) return [];
  const n = (id: number) => byId(g, id).name;
  const text = `${n(a)} dice di aver sussurrato di ${n(aSaid)}, ${n(b)} dice che si parlava di ${n(bSaid)}`;
  const out = [{ by: a, weight: 0.6, text }, { by: b, weight: 0.6, text: `${text} ` }];
  for (const c of out) addContradiction(g, c);
  return out;
}

/** Movimenti: quante volte due persone hanno votato la stessa persona. */
export function voteAlliances(g: Game, ids: number[]): { a: number; b: number; same: number; both: number }[] {
  const out: { a: number; b: number; same: number; both: number }[] = [];
  for (let i = 0; i < ids.length; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      let same = 0;
      let both = 0;
      for (const r of g.history) {
        const va = r.votes?.find((v) => v.voter === ids[i]);
        const vb = r.votes?.find((v) => v.voter === ids[j]);
        if (!va || !vb) continue;
        both++;
        if (va.target === vb.target) same++;
      }
      if (both) out.push({ a: ids[i], b: ids[j], same, both });
    }
  }
  return out.sort((x, y) => y.same / y.both - x.same / x.both || y.same - x.same);
}
