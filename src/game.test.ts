import { describe, it, expect } from 'vitest';
import {
  squadSize, nextLeader, createGame, alive, aliveTraitors, checkWinner, isFinal, resolveMission, tallyVotes, banish,
  nightMode, traitorsTarget, resolveMurder, resolveRecruit, finalOutcome, nextMission, MissionPlay,
  drawEvent, mirrorReveal, giveWitness, shuffle, byId, poisonTick, poisonPlayer, applyShadow, castleClue, resolveMissionCustom, ropeBreak, makeBoats, witnessPairs,
} from './game';
import {
  botMissionPlay, botBallot, botMurderPick, botAcceptsRecruit, botEndVote, botSuspicionPick,
  learnFromVote, learnFromWhispers, botIntuition, botSquad, learnFromMission, botLantern,
  botQuality, learnFromMirror, learnFromLastWords, botLastWordsTarget, diaryTarget, botRiddle, botWitness,
  botWitnessClaim, learnFromClaim, learnFromContradiction, botShadow, botWantsPoison, learnFromClue, learnFromPoison,
  likelyScapegoat,
} from './bots';
import { MISSIONS, EVENTS } from './data';
import { assignPersonas, recordClaim, checkVotesAgainstTrust, contradictionsOf, checkPromises, voteAlliances } from './persona';

function seeded(seed: number) {
  return () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
}

function simulate(n: number, seed: number) {
  const rng = seeded(seed);
  const seats = Array.from({ length: n }, (_, i) => ({ name: `P${i}`, isBot: true }));
  const g = createGame(seats, n <= 5 ? 1 : n <= 8 ? 2 : 3, rng);
  assignPersonas(g, rng);
  for (let guard = 0; guard < 50; guard++) {
    let w = checkWinner(g);
    if (w) return { g, w };
    g.event = drawEvent(g, rng, EVENTS.map((e) => e.id));
    if (g.event === 'testimone') giveWitness(g, rng);
    if (g.event === 'specchio') {
      const mr = mirrorReveal(g, rng);
      if (mr) learnFromMirror(g, mr.id, mr.play);
    }
    if (!isFinal(g) && g.event !== 'banchetto') {
      let m = nextMission(g, MISSIONS, rng);
      if (g.event === 'tempesta') m = { ...m, gold: m.gold * 2, sabotage: m.sabotage * 2 };
      const leader = nextLeader(g);
      const squad = g.event === 'nebbia'
        ? shuffle(alive(g).map((p) => p.id), rng).slice(0, squadSize(g))
        : botSquad(g, leader, squadSize(g), rng);
      const plays: Record<number, MissionPlay> = {};
      const q: Record<number, number> = {};
      for (const id of squad) {
        plays[id] = botMissionPlay(g, g.players[id], rng, squad);
        q[id] = botQuality(g.players[id], rng);
      }
      if (m.kind === 'lancetta' || m.kind === 'testimoni') {
        const r = resolveMission(g, m, plays, rng, m.kind === 'lancetta' ? q : {});
        learnFromMission(g, squad, r.sabotages);
        if (m.kind === 'testimoni') {
          const pairs = witnessPairs(squad, rng);
          for (const id of squad) botWitness(g, g.players[id], pairs[id], plays[pairs[id]] === 'sabotaggio' && g.players[pairs[id]].role === 'traditore' ? 'sabotaggio' : 'oro');
        }
      } else {
        const contrib: Record<number, { value: number; fail: boolean; penalized?: boolean }> = {};
        let flags: { ids: number[]; why: string; weight: number }[] = [];
        if (m.kind === 'catena') {
          const brk = ropeBreak(squad, plays, rng);
          squad.forEach((id, i) => (contrib[id] = { value: brk && i >= brk.at ? 0 : 1, fail: plays[id] === 'sabotaggio' && g.players[id].role === 'traditore', penalized: true }));
          if (brk) flags = [{ ids: squad.slice(brk.from, brk.to + 1), why: 'x', weight: 1.5 }];
        } else if (m.kind === 'coppie') {
          const boats = makeBoats(squad, rng);
          for (const id of squad) contrib[id] = { value: 1, fail: plays[id] === 'sabotaggio' && g.players[id].role === 'traditore', penalized: true };
          flags = boats.map((b) => ({ b, n: b.filter((id) => contrib[id].fail).length })).filter((x) => x.n).map(({ b, n }) => ({ ids: b, why: 'x', weight: (1.8 * n) / b.length }));
        } else if (m.kind === 'enigma') {
          for (const id of squad) {
            const ok = botRiddle(g.players[id], rng);
            contrib[id] = { value: ok ? 1 : 0, fail: !ok };
            if (!ok) flags.push({ ids: [id], why: 'x', weight: 0.9 });
          }
        } else {
          for (const id of squad) {
            const sc = Math.round(q[id] * 5) / 5;
            contrib[id] = { value: sc, fail: sc < 0.5 };
            if (sc < 0.5) flags.push({ ids: [id], why: 'x', weight: 0.8 });
          }
        }
        const r = resolveMissionCustom(g, m, squad, contrib, rng, flags);
        learnFromMission(g, squad, r.sabotages, flags);
      }
    }
    botIntuition(g, rng);
    for (const b of alive(g)) {
      const c = botWitnessClaim(g, b, rng);
      if (c) {
        learnFromClaim(g, b, c.target, c.claim);
        const contra = recordClaim(g, { kind: 'witness', round: g.round, by: b.id, target: c.target, value: c.claim });
        if (contra) learnFromContradiction(g, contra);
      }
    }
    const cands = alive(g).map((p) => p.id);
    const ballots = alive(g).map((p) => botBallot(g, p, cands, rng));
    const res = tallyVotes(g, ballots, rng);
    for (const c of checkVotesAgainstTrust(g, ballots)) learnFromContradiction(g, c);
    const out = banish(g, res.leaders[0]);
    learnFromVote(g, ballots, out);
    const lw = botLastWordsTarget(g, out, rng);
    if (lw !== null) learnFromLastWords(g, out, lw);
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
    for (const p of alive(g)) if (p.item === 'lanterna') { botLantern(g, p, rng); p.item = null; }
    const target = traitorsTarget(picks, rng);
    if (mode === 'reclutamento' && target !== null) resolveRecruit(g, target, botAcceptsRecruit(rng));
    else if (mode === 'omicidio') {
      const pd = poisonTick(g);
      if (pd !== null) {
        const d = diaryTarget(g, byId(g, pd), rng);
        if (d !== null) learnFromLastWords(g, byId(g, pd), d);
      }
      if (target !== null && botWantsPoison(rng)) {
        const pz = poisonPlayer(g, target);
        if (pz !== null) learnFromPoison(g, pz);
      } else {
        const mm = resolveMurder(g, target);
        if (mm.murdered !== null) {
          const d = diaryTarget(g, byId(g, mm.murdered), rng);
          if (d !== null) learnFromLastWords(g, byId(g, mm.murdered), d);
        }
      }
    }
    if (aliveTraitors(g).length) {
      const sh = applyShadow(g, botShadow(g, rng), aliveTraitors(g)[0].id, rng);
      if (sh.clue) learnFromClue(g, sh.clue.target);
      const real = castleClue(g, rng);
      if (real) learnFromClue(g, real.target);
      const sig = likelyScapegoat(g, rng);
      g.signal = sig === null ? null : { round: g.round + 1, target: sig };
    }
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
    expect(g.history[0].mission?.squad).toHaveLength(5);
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

  it('la squadra è circa metà del tavolo e il capo ruota', () => {
    const g = createGame(Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, isBot: true })), 2, seeded(7));
    expect(squadSize(g)).toBe(4);
    const a = nextLeader(g).id;
    const b = nextLeader(g).id;
    expect(b).toBe((a + 1) % 8);
  });

  it('chi accusa e vota un traditore smascherato guadagna credibilità', async () => {
    const { reputation, stars } = await import('./bots');
    const g = createGame(Array.from({ length: 8 }, (_, i) => ({ name: `P${i}`, isBot: true })), 2, seeded(11));
    const t = g.players.find((p) => p.role === 'traditore')!;
    const f = g.players.find((p) => p.role === 'fedele')!;
    const f2 = g.players.find((p) => p.role === 'fedele' && p.id !== f.id)!;
    g.history.push({ round: 1, accusations: [{ by: f.id, target: t.id, reason: 'x' }] });
    tallyVotes(g, [{ voter: f.id, target: t.id, useDagger: false }, { voter: f2.id, target: f.id, useDagger: false }], seeded(2));
    banish(g, t.id);
    expect(reputation(g, f.id).score).toBe(5);
    expect(stars(g, f.id)).toBe('★');
    expect(reputation(g, f2.id).score).toBe(0);
  });

  it('la corda si spezza nel tratto giusto e le barche sono complete', () => {
    const order = [5, 2, 7, 1, 3];
    const brk = ropeBreak(order, { 5: 'oro', 2: 'oro', 7: 'oro', 1: 'sabotaggio', 3: 'oro' })!;
    expect(brk.at).toBe(3);
    expect(order.slice(brk.from, brk.to + 1)).toContain(1);
    expect(brk.to - brk.from).toBe(2);
    const boats = makeBoats([1, 2, 3, 4, 5], seeded(3));
    expect(boats.flat().sort()).toEqual([1, 2, 3, 4, 5]);
    const w = witnessPairs([1, 2, 3, 4], seeded(5));
    for (const [k, v] of Object.entries(w)) expect(Number(k)).not.toBe(v);
  });

  it('le bugie si scoprono: voto inventato, testimonianza cambiata, fiducia tradita', () => {
    const g = createGame(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, isBot: true })), 1, seeded(21));
    assignPersonas(g, seeded(1));
    expect(g.players.every((p) => p.persona)).toBe(true);
    tallyVotes(g, [{ voter: 0, target: 3, useDagger: false }], seeded(1));
    expect(recordClaim(g, { kind: 'vote', round: 2, by: 0, target: 4, about: 1 })?.text).toContain('il taccuino dice P3');
    expect(recordClaim(g, { kind: 'witness', round: 1, by: 1, target: 2, value: 'oro' })).toBeNull();
    expect(recordClaim(g, { kind: 'witness', round: 1, by: 1, target: 2, value: 'sabotaggio' })?.weight).toBe(1);
    recordClaim(g, { kind: 'trust', round: 1, by: 5, target: 4 });
    expect(checkVotesAgainstTrust(g, [{ voter: 5, target: 4 }])).toHaveLength(1);
    expect(contradictionsOf(g, 1)).toHaveLength(1);
  });

  it('veleno, incastro e furto', () => {
    const g = createGame(Array.from({ length: 7 }, (_, i) => ({ name: `P${i}`, isBot: true })), 2, seeded(31));
    const f = g.players.filter((p) => p.role === 'fedele');
    const t = g.players.find((p) => p.role === 'traditore')!;
    f[0].item = 'scudo';
    expect(poisonPlayer(g, f[0].id)).toBe(f[0].id);
    expect(poisonTick(g)).toBeNull();
    g.round++;
    expect(poisonTick(g)).toBe(f[0].id); // lo Scudo non ferma il veleno
    expect(f[0].alive).toBe(false);
    f[1].item = 'pugnale';
    expect(applyShadow(g, { kind: 'steal', target: f[1].id }, t.id, seeded(2)).theft?.item).toBe('pugnale');
    expect(t.item).toBe('pugnale');
    const fr = applyShadow(g, { kind: 'frame', target: f[2].id }, t.id, seeded(3));
    expect(fr.clue?.planted).toBe(true);
    expect(fr.clue?.text).toContain(f[2].name);
  });

  it('promesse, patti e alleanze di voto', () => {
    const g = createGame(Array.from({ length: 6 }, (_, i) => ({ name: `P${i}`, isBot: true })), 1, seeded(41));
    recordClaim(g, { kind: 'promise', round: 1, by: 0, target: 3 });
    recordClaim(g, { kind: 'pact', round: 1, by: 1, target: 2 });
    const c = checkPromises(g, [{ voter: 0, target: 4 }, { voter: 1, target: 2 }]);
    expect(c.map((x) => x.by).sort()).toEqual([0, 1]);
    tallyVotes(g, [{ voter: 0, target: 5, useDagger: false }, { voter: 1, target: 5, useDagger: false }], seeded(1));
    g.round = 2;
    tallyVotes(g, [{ voter: 0, target: 4, useDagger: false }, { voter: 1, target: 4, useDagger: false }], seeded(1));
    expect(voteAlliances(g, [0, 1])[0]).toMatchObject({ same: 2, both: 2 });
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
