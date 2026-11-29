import { describe, it, expect } from 'vitest';
import {
  createGame, alive, aliveTraitors, checkWinner, isFinal, resolveMission, tallyVotes, banish,
  nightMode, traitorsTarget, resolveMurder, resolveRecruit, finalOutcome, nextMission, MissionPlay,
} from './game';
import {
  botMissionPlay, botBallot, botMurderPick, botAcceptsRecruit, botEndVote, botSuspicionPick,
  learnFromVote, learnFromWhispers, botIntuition,
} from './bots';
import { MISSIONS } from './data';

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function simulate(n: number, seed: number) {
  const rng = seeded(seed);
  const seats = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isBot: true }));
  const g = createGame(seats, n <= 5 ? 1 : n <= 8 ? 2 : 3, rng);
  for (let guard = 0; guard < 50; guard++) {
    let w = checkWinner(g);
    if (w) return { g, w };
    if (!isFinal(g)) {
      const m = nextMission(g, MISSIONS, rng);
      const plays: Record<number, MissionPlay> = {};
      for (const p of alive(g)) plays[p.id] = botMissionPlay(g, p, rng);
      resolveMission(g, m, plays, rng);
    }
    botIntuition(g, rng);
    const cands = alive(g).map((p) => p.id);
    const ballots = alive(g).map((p) => botBallot(g, p, cands, rng));
    const res = tallyVotes(g, ballots, rng);
    const out = banish(g, res.leaders[0]);
    learnFromVote(g, ballots, out);
    w = checkWinner(g);
    if (w) return { g, w };
    if (isFinal(g)) {
      if (alive(g).length <= 2 || alive(g).every((p) => botEndVote(g, p, rng))) return { g, w: finalOutcome(g).winner };
      continue;
    }
    const mode = nightMode(g);
    const picks: Record<number, number> = {};
    const sus: Record<number, number> = {};
    for (const p of alive(g)) sus[p.id] = botSuspicionPick(g, p, rng);
    for (const t of aliveTraitors(g)) picks[t.id] = botMurderPick(g, t, rng);
    const target = traitorsTarget(picks, rng);
    if (mode === 'reclutamento' && target !== null) resolveRecruit(g, target, botAcceptsRecruit(rng));
    else resolveMurder(g, target);
    learnFromWhispers(g, []);
    g.round++;
  }
  throw new Error('partita infinita');
}

describe('Il Tavolo Rotondo', () => {
  it('assegna il numero giusto di traditori', () => {
    const g = createGame(Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, isBot: false })), 2, seeded(3));
    expect(g.players.filter((p) => p.role === 'traditore')).toHaveLength(2);
  });

  it('i fedeli non possono sabotare', () => {
    const g = createGame(Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, isBot: false })), 1, seeded(1));
    const plays: Record<number, MissionPlay> = {};
    for (const p of g.players) plays[p.id] = 'sabotaggio';
    const r = resolveMission(g, MISSIONS[0], plays, seeded(2));
    expect(r.sabotages).toBe(1);
    expect(r.golds).toBe(4);
  });

  it('lo scudo salva dall\'omicidio una volta', () => {
    const g = createGame(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, isBot: false })), 1, seeded(5));
    const f = g.players.find((p) => p.role === 'fedele')!;
    f.item = 'scudo';
    expect(resolveMurder(g, f.id).shielded).toBe(true);
    expect(f.alive).toBe(true);
    expect(resolveMurder(g, f.id).murdered).toBe(f.id);
  });

  it('il pugnale raddoppia il voto e si consuma', () => {
    const g = createGame(Array.from({ length: 5 }, (_, i) => ({ name: `P${i}`, isBot: false })), 1, seeded(9));
    g.players[0].item = 'pugnale';
    const r = tallyVotes(g, [
      { voter: 0, target: 1, useDagger: true },
      { voter: 2, target: 3, useDagger: false },
      { voter: 4, target: 3, useDagger: false },
    ], seeded(1));
    expect(r.leaders.sort()).toEqual([1, 3]);
    expect(g.players[0].item).toBeNull();
  });

  it('il reclutamento converte chi accetta', () => {
    const g = createGame(Array.from({ length: 9 }, (_, i) => ({ name: `P${i}`, isBot: false })), 2, seeded(4));
    const t = g.players.find((p) => p.role === 'traditore')!;
    banish(g, t.id);
    expect(nightMode(g)).toBe('reclutamento');
    const f = g.players.find((p) => p.role === 'fedele')!;
    resolveRecruit(g, f.id, true);
    expect(f.role).toBe('traditore');
    expect(nightMode(g)).toBe('omicidio');
  });

  it('centinaia di partite di soli bot finiscono sempre, con entrambi i vincitori possibili', () => {
    const wins = { fedeli: 0, traditori: 0 };
    for (let s = 1; s <= 600; s++) {
      const n = 4 + (s % 9);
      const { w, g } = simulate(n, s);
      wins[w]++;
      expect(g.pot).toBeGreaterThanOrEqual(0);
    }
    console.log('vittorie su 600 partite:', wins);
    expect(wins.fedeli).toBeGreaterThan(30);
    expect(wins.traditori).toBeGreaterThan(30);
  });
});
