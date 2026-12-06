import './style.css';
import {
  Game, Player, Seat, Ballot, MissionPlay, Mission, createGame, alive, aliveTraitors, byId,
  checkWinner, isFinal, resolveMission, tallyVotes, banish, nightMode, traitorsTarget,
  resolveMurder, resolveRecruit, topSuspects, finalOutcome, nextMission, defaultTraitors,
  shuffle, pick, MIN_PLAYERS, MAX_PLAYERS, Winner, MorningResult, squadSize, nextLeader, record, lanternCheck, drawEvent, mirrorReveal, giveWitness, addLastWords,
  MissionResult, resolveMissionCustom, ropeBreak, makeBoats, witnessPairs,
  Shadow, poisonTick, poisonPlayer, applyShadow, castleClue,
} from './game';
import {
  botMissionPlay, botSuspicionPick, botBallot, botMurderPick, botAcceptsRecruit, botEndVote,
  learnFromVote, learnFromWhispers, learnFromMurder, botIntuition, botSquad, learnFromMission,
  botLantern, botAnswer, evidence, Question, botQuality, learnFromMirror, learnFromLastWords,
  botLastWordsTarget, diaryTarget, botOpinion, reactToAccusation, botDefense, botPollVote, replyToBot,
  HumanReply, reputation, stars, credibilityWeight, botRiddle, botWitness, botWitnessClaim, learnFromClaim,
  learnFromContradiction, botWantsPoison, botShadow, likelyScapegoat, learnFromClue, learnFromPoison,
  whisperPair, whisperStory, tell, quarrelPair,
} from './bots';
import {
  MISSIONS, MURDER_LINES, SHIELD_LINES, WHISPER_LINE, BOT_NAMES, BOT_TALK, EVENTS, LAST_WORDS_BOT,
  DIARY_LINES, BOT_REPLY, VOTE_REACTIONS, RIDDLES, RUNES, MISSION_KIND_LABEL,
} from './data';
import { makeFlipCard, makeCard, CardKind } from './cards';
import { startBackground } from './bg';
import { startDrone, sfxFlip, sfxBell, sfxHeart, sfxCoin, setMuted, isMuted } from './audio';
import {
  h, render, act, refit, sleep, button, clicked, heading, chooseOpt, setStatusHook,
} from './ui';
import { renderRequest, Req, PickRes, Line, CardSpec } from './requests';
import { Room, ClientState, NetKind, newRoomCode, netKindFromUrl } from './net';
import { runClient } from './client';
import {
  assignPersonas, tagName, voice, recordClaim, checkVotesAgainstTrust, PERSONAS, Contradiction, checkPromises,
  whisperMismatch, voteAlliances,
} from './persona';
import { installCardFx, shake, flash, coinRain, burstAt } from './fx';
import qrcode from 'qrcode-generator';
import { icon } from './icons';

const rng = Math.random;
const bg = startBackground(document.getElementById('bg') as HTMLCanvasElement);

function updateStatus() {
  const el = document.getElementById('status');
  if (!el) return;
  if (!game) {
    el.textContent = room ? `Stanza ${room.code}` : '';
    return;
  }
  el.replaceChildren(
    ...(room ? [h('span', 'room-code', room.code), h('span', 'dot', '·')] : []),
    h('span', '', `Giorno ${game.round}`),
    h('span', 'dot', '·'),
    h('span', 'gold', `${game.pot.toLocaleString('it-IT')} €`),
    h('span', 'dot', '·'),
    h('span', '', `${alive(game).length} al tavolo`),
  );
  scheduleSync();
}
setStatusHook(updateStatus);

function potBadge(_g: Game): null {
  updateStatus();
  return null;
}

/** Lista di nomi come pulsanti (con le stelle di credibilità): ritorna l'id scelto. */
function choosePlayer(players: Player[], label: string): { el: HTMLElement; done: Promise<number> } {
  return chooseOpt(players.map((p) => ({ id: p.id, name: withStars(p) })), label);
}

function withStars(p: Player): string {
  const st = game ? stars(game, p.id) : '';
  return st ? `${p.name} ${st}` : p.name;
}

// ---------- stato della sessione ----------

let game: Game;
let humans: Player[] = [];
let discussionSeconds = 180;
/** stanza online: null se si gioca passandosi il telefono */
let room: Room | null = null;
/** testo di fase mandato ai telefoni */
let phaseMsg = '';
let overMsg: string | null = null;

/** Partita in solitaria: un solo umano e nessun telefono collegato. */
const soloHuman = () => humans.length <= 1;
const isRemote = (p: Player) => !!room && !!p.remote;

/** Schermata "passa il telefono". Con un solo umano si salta. */
async function passTo(p: Player, why: string) {
  if (soloHuman()) return;
  const b = button(`Sono ${p.name}`);
  render(
    h('div', 'pass',
      h('div', 'pass-icon', icon('rotate')),
      h('p', 'pass-label', room ? 'Tocca a chi gioca da questo schermo:' : 'Passa il telefono a'),
      h('h1', 'pass-name', p.name),
      h('p', 'sub', why),
      h('p', 'hint', 'Gli altri distolgano lo sguardo.'),
    ),
    b,
  );
  await clicked(b);
  sfxFlip();
}

// ---------- scelte segrete: qui o sul telefono del giocatore ----------

interface IO {
  ask<T>(req: Req): Promise<T>;
}

/**
 * Esegue il turno segreto di ogni giocatore umano. Chi ha il telefono lo
 * gioca lì, tutti in contemporanea; chi gioca da questo schermo lo fa a
 * turno, passandosi il dispositivo. Se un telefono non risponde, l'host
 * può giocare quel turno da qui.
 */
async function runTurns<R>(players: Player[], why: string, turn: (p: Player, io: IO) => Promise<R>): Promise<Map<number, R>> {
  const out = new Map<number, R>();
  const remotes = players.filter(isRemote);
  const locals = players.filter((p) => !isRemote(p));
  const pending = new Map<number, { req: Req; resolve: (v: unknown) => void; cancel: () => void }>();
  const takenOver = new Set<number>();
  const finished = new Set<number>();
  let wake: () => void = () => undefined;

  const localIO = (p: Player): IO => ({ ask: <T>(req: Req) => renderRequest(p.name, req) as Promise<T> });
  const remoteIO = (p: Player): IO => ({
    ask: <T>(req: Req) => {
      if (takenOver.has(p.id)) return renderRequest(p.name, req) as Promise<T>;
      return new Promise<T>((resolve) => {
        const a = room!.ask<T>(p.id, req);
        pending.set(p.id, { req, resolve: resolve as (v: unknown) => void, cancel: a.cancel });
        wake();
        void a.promise.then((v) => {
          if (pending.get(p.id)?.req !== req) return;
          pending.delete(p.id);
          resolve(v);
          wake();
        });
      });
    },
  });

  // i telefoni partono subito, in parallelo
  const runs = new Map<number, Promise<void>>();
  for (const p of remotes) {
    runs.set(p.id, turn(p, remoteIO(p)).then((r) => {
      out.set(p.id, r);
      finished.add(p.id);
      wake();
    }));
  }
  // chi è qui gioca a turno
  for (const p of locals) {
    await passTo(p, why);
    out.set(p.id, await turn(p, localIO(p)));
  }
  // poi si aspettano i telefoni (con la possibilità di giocare al loro posto)
  while (remotes.some((p) => !finished.has(p.id))) {
    const takeover = await new Promise<number | null>((resolve) => {
      wake = () => resolve(null);
      const waiting = remotes.filter((p) => !finished.has(p.id));
      render(
        heading('In attesa dei telefoni', why),
        h('div', 'wait-list', ...waiting.map((p) => {
          const online = room!.online(p.id);
          const b = button('Gioca qui', 'btn small ghost');
          b.addEventListener('click', () => resolve(p.id), { once: true });
          return h('div', 'wait-row',
            h('span', `net-dot ${online ? 'online' : 'offline'}`, '●'),
            h('span', 'wait-name', p.name),
            h('span', 'hint', pending.has(p.id) ? (online ? 'sta scegliendo…' : 'telefono scollegato') : '…'),
            b);
        })),
        h('p', 'hint', 'Se un telefono si è spento, «Gioca qui» fa giocare quel turno da questo schermo.'),
      );
    });
    if (takeover === null) continue;
    const p = byId(game, takeover);
    const pend = pending.get(p.id);
    takenOver.add(p.id);
    if (!pend) continue;
    pend.cancel();
    pending.delete(p.id);
    await passTo(p, why);
    pend.resolve(await renderRequest(p.name, pend.req));
    // il resto del turno continua da qui (le richieste successive si mostrano su questo schermo)
    await runs.get(p.id);
  }
  await Promise.all(runs.values());
  return out;
}

/** Un solo turno segreto. */
async function askOne<T>(p: Player, why: string, req: Req): Promise<T> {
  const r = await runTurns([p], why, (_p, io) => io.ask<T>(req));
  return r.get(p.id) as T;
}

// ---------- sincronizzazione dei telefoni ----------

let syncTimer: number | undefined;
function scheduleSync() {
  if (!room) return;
  clearTimeout(syncTimer);
  syncTimer = window.setTimeout(() => room?.pushAll(), 150);
}

function clientState(seat: number): ClientState | null {
  if (!game) return null;
  const p = game.players[seat];
  if (!p) return null;
  const mates = p.role === 'traditore' ? aliveTraitors(game).filter((t) => t.id !== p.id).map((t) => t.name) : [];
  return {
    phase: phaseMsg,
    day: game.round,
    pot: game.pot,
    alive: alive(game).map((x) => x.name),
    name: p.name,
    role: p.role,
    mates,
    item: p.item,
    out: p.alive ? null : p.fate === 'bandito' ? 'Sei stato bandito: ora guardi e basta, ma puoi ancora parlare… se il tavolo te lo permette.' : 'Sei stato ucciso dai Traditori. Resta a guardare.',
    over: overMsg,
  };
}

function setPhase(msg: string) {
  phaseMsg = msg;
  scheduleSync();
}

// ---------- SETUP ----------

interface SetupSeat extends Seat {
  token?: string;
}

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
    localStorage.setItem('tavolo.seats', JSON.stringify(seats.filter((x) => !x.remote)));
  } catch { /* niente */ }
}

async function setup(): Promise<Game> {
  const seats: SetupSeat[] = loadSeats();
  if (room) {
    // con i telefoni, di solito nessuno gioca da questo schermo: si parte dai bot
    for (let i = seats.length - 1; i >= 0; i--) if (!seats[i].isBot && !seats[i].name.trim()) seats.splice(i, 1);
  }
  let traitorsChoice = 0; // 0 = automatico
  let unsub: () => void = () => undefined;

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

    /** i telefoni entrati nella stanza diventano posti al tavolo */
    const syncRoom = () => {
      if (!room) return;
      for (const m of room.members) {
        if (!seats.some((x) => x.token === m.token)) {
          // il telefono prende il posto di un bot, se il tavolo è pieno
          if (seats.length >= MAX_PLAYERS) {
            const bot = seats.findIndex((x) => x.isBot);
            if (bot >= 0) seats.splice(bot, 1);
          }
          if (seats.length < MAX_PLAYERS) seats.push({ name: m.name, isBot: false, remote: true, token: m.token });
        }
      }
      for (let i = seats.length - 1; i >= 0; i--) {
        const t = seats[i].token;
        if (seats[i].remote && !room.members.some((m) => m.token === t)) seats.splice(i, 1);
      }
      redraw();
    };

    const redraw = () => {
      list.replaceChildren();
      seats.forEach((s, i) => {
        if (s.remote && room) {
          const online = room.members.find((m) => m.token === s.token)?.link;
          const del = button('✕', 'icon-btn');
          del.title = 'Togli dalla stanza';
          del.addEventListener('click', () => room!.kick(s.token!));
          list.append(h('div', 'seat', h('span', 'tag phone', icon('phone'), ' Telefono'),
            h('span', 'name-fixed', h('span', `net-dot ${online ? 'online' : 'offline'}`, '●'), ` ${s.name}`), del));
          return;
        }
        const input = h('input', 'name-input');
        input.value = s.name;
        input.placeholder = s.isBot ? 'Nome del bot' : 'Nome giocatore';
        input.maxLength = 14;
        input.addEventListener('input', () => (s.name = input.value));
        const toggle = button(s.isBot ? ' Bot' : ' Amico', `tag ${s.isBot ? 'bot' : 'human'}`);
        toggle.prepend(icon(s.isBot ? 'mask' : 'person'));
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
      const np = seats.filter((s) => s.remote).length;
      counter.textContent = `${seats.length} · ${nh} ${nh === 1 ? 'amico' : 'amici'}${np ? ` (${np} col telefono)` : ''}, ${seats.length - nh} bot`;
      addHuman.disabled = addBot.disabled = seats.length >= MAX_PLAYERS;
      refreshTraitors();
    };

    const addHuman = button(room ? '+ Amico qui' : '+ Amico', 'btn small');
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
      const clean = seats.map((s, i) => ({ name: s.name.trim() || (s.isBot ? `Bot ${i + 1}` : ''), isBot: s.isBot, remote: !!s.remote, token: s.token }));
      if (clean.some((s) => !s.name)) return void (err.textContent = 'Dai un nome a ogni amico.');
      const names = clean.map((s) => s.name.toLowerCase());
      if (new Set(names).size !== names.length) return void (err.textContent = 'Due giocatori hanno lo stesso nome.');
      if (!clean.some((s) => !s.isBot)) return void (err.textContent = 'Serve almeno un giocatore umano.');
      if (clean.length < MIN_PLAYERS) return void (err.textContent = `Servono almeno ${MIN_PLAYERS} posti: aggiungi bot.`);
      saveSeats(clean);
      startDrone();
      const t = traitorsChoice || defaultTraitors(clean.length);
      const g = createGame(clean, t, rng);
      assignPersonas(g, rng);
      if (room) {
        for (const m of room.members) m.seat = clean.findIndex((x) => x.token === m.token);
        for (const m of room.members) if (m.seat !== null && m.seat < 0) m.seat = null;
        room.started = true;
      }
      unsub();
      resolve(g);
    });

    const rules = button('Come si gioca', 'btn ghost small');
    rules.addEventListener('click', showRules);
    const scr = render(
      h('div', 'setup-head', makeCard('retro'), h('div', '',
        h('h1', 'setup-title', 'Il Tavolo Rotondo'),
        h('p', 'sub', room ? 'Fedeli contro Traditori. Ognuno col suo telefono.' : 'Fedeli contro Traditori. Amici e bot, un solo telefono.'),
      )),
      room ? lobbyPanel(room) : null,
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
    if (room) {
      unsub = room.onChange(syncRoom);
      syncRoom();
    } else redraw();
  });
}

function joinUrl(r: Room): string {
  return `${location.origin}${location.pathname}?join=${r.code}${r.kind === 'local' ? '&net=local' : ''}`;
}

/** Codice e QR della stanza: i telefoni entrano da qui. */
function lobbyPanel(r: Room): HTMLElement {
  const qr = qrcode(0, 'M');
  qr.addData(joinUrl(r));
  qr.make();
  const img = h('div', 'qr');
  img.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  return h('div', 'panel lobby',
    img,
    h('div', 'lobby-info',
      h('p', 'hint', 'Inquadra il QR col telefono, oppure apri il gioco e scegli «Entra in una stanza» con il codice:'),
      h('p', 'room-big', r.code),
      h('p', 'hint', r.kind === 'local' ? 'Modalità test (stesso browser).' : 'I telefoni si collegano direttamente a questo schermo.'),
    ),
  );
}

function showRules() {
  const close = button('Ho capito', 'btn small');
  const overlay = h('div', 'overlay',
    h('div', 'notebook',
      h('h2', '', 'Come si gioca'),
      h('ol', 'rules-list',
      h('li', '', 'Ognuno col suo telefono: «Crea una stanza» su uno schermo da mettere al centro, gli altri inquadrano il QR (o «Entra in una stanza» col codice). Le scelte segrete arrivano sul telefono di ognuno; tutto il resto si guarda sullo schermo del tavolo.'),
      h('li', '', 'Un solo telefono: per le scelte segrete ve lo passate quando il gioco lo chiede; al Tavolo Rotondo lo mettete al centro e ogni azione chiede «chi parla?».'),
      h('li', '', 'Ognuno riceve in segreto una carta: Fedele o Traditore. I Traditori si conoscono tra loro.'),
      h('li', '', 'Missione: il capo missione (a turno) sceglie una squadra di circa metà tavolo. Solo la squadra gioca carte coperte: l\'Oro riempie il montepremi, il Sabotaggio (solo Traditori) lo svuota. Se c\'è un sabotaggio, il colpevole è per forza in squadra.'),
      h('li', '', 'Premi segreti a chi ha dato oro: Scudo (salva da un omicidio), Pugnale (voto doppio), Lanterna (di notte illumini due persone e scopri se tra loro c\'è un Traditore).'),
      h('li', '', 'Tavolo Rotondo: telefono al centro, tutto è pubblico. Parlate a voce e usate i pulsanti: Interroga un bot (anche «cosa pensi di…?»), Accusa qualcuno con una prova del taccuino o d\'istinto, Sondaggio per alzata di mano. Se un bot vi accusa, rispondete: «Che prove hai?» smaschera le accuse senza fondamento. Poi si vota in segreto e il bandito rivela il ruolo.'),
      h('li', '', 'Notte: i Traditori uccidono un Fedele (lo Scudo lo salva) oppure lo avvelenano (muore la mattina dopo, lo Scudo non basta, ma tutti capiscono che era Fedele). Se un Traditore è stato bandito, possono invece reclutare qualcuno con una lettera.'),
      h('li', '', 'Azione d\'ombra (una per notte): incastrare qualcuno con un indizio falso, che al mattino sembra identico agli indizi veri del castello, oppure rubargli un oggetto. I Traditori lasciano anche un segnale segreto: il nome da votare al Tavolo.'),
      h('li', '', 'I Fedeli di notte possono vegliare: a volte sentono passi o voci vicino alla stanza di qualcuno. Più spesso è un Traditore… ma non sempre.'),
      h('li', '', 'Credibilità: se voti, accusi o alzi la mano contro qualcuno che poi si rivela Traditore, la tua credibilità sale (★ da +3, ★★ da +6); se te la prendi con un Fedele, scende. Con le stelle le tue accuse pesano di più, i bot ti credono quando neghi e seguono i tuoi sondaggi. Attenzione: anche un Traditore può guadagnarsi le stelle sacrificando un compagno.'),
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
    if (r.event && r.event !== 'calma') items.push(h('p', 'hint', `Evento: ${EVENTS.find((e) => e.id === r.event)?.name ?? r.event}`));
    if (r.mirror) items.push(h('p', r.mirror.play === 'sabotaggio' ? 'red' : '', `Specchio: ${nm(r.mirror.id)} aveva giocato ${r.mirror.play === 'sabotaggio' ? 'SABOTAGGIO' : 'Oro'}`));
    if (r.mission) {
      items.push(h('p', '', h('b', '', `Missione ${r.mission.name}`), ` · capo ${r.mission.leader >= 0 ? nm(r.mission.leader) : '—'}`));
      items.push(h('p', r.mission.sabotages ? 'red' : '', `Squadra: ${r.mission.squad.map(nm).join(', ')} → ${r.mission.golds} oro, ${r.mission.sabotages} ${r.mission.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'}`));
    }
    if (r.votes?.length) {
      const byTarget = new Map<number, string[]>();
      for (const v of r.votes) byTarget.set(v.target, [...(byTarget.get(v.target) ?? []), nm(v.voter) + (v.weight > 1 ? ' (pugnale)' : '')]);
      items.push(h('p', '', h('b', '', 'Voti')));
      for (const [t, voters] of byTarget) items.push(h('p', 'vote-line', `${nm(t)} ← ${voters.join(', ')}`));
    }
    if (r.banished) items.push(h('p', r.banished.role === 'traditore' ? 'red' : '', `Bandito ${nm(r.banished.id)}: ${r.banished.role === 'traditore' ? 'TRADITORE' : 'Fedele'}`));
    if (r.murdered !== undefined) items.push(h('p', '', `Assassinato nella notte: ${nm(r.murdered)}`));
    if (r.shielded) items.push(h('p', '', 'Notte: uno scudo ha salvato qualcuno'));
    if (r.recruited) items.push(h('p', 'red', 'Notte: una lettera è stata accettata'));
    for (const c of r.contradictions ?? []) items.push(h('p', 'red', icon('warning'), ` ${c.text}`));
    if (r.poisoned !== undefined) items.push(h('p', '', icon('flask'), ` Avvelenato: ${nm(r.poisoned)} (Fedele)`));
    if (r.poisonDeath !== undefined) items.push(h('p', '', `Morto per il veleno: ${nm(r.poisonDeath)}`));
    if (r.theft) items.push(h('p', '', icon('key'), ` Furto nella stanza di ${nm(r.theft.victim)}${r.theft.stolen ? '' : ' (niente da rubare)'}`));
    for (const c of r.clues ?? []) items.push(h('p', '', icon('search'), ` ${c.text}`));
    for (const a of r.accusations ?? []) items.push(h('p', '', icon('target'), ` ${nm(a.by)} accusa ${nm(a.target)}${a.reason ? `: ${a.reason}` : ' (sensazione)'}`));
    for (const pl of r.polls ?? []) items.push(h('p', '', icon('hand'), ` Sondaggio su ${nm(pl.target)}: sì ${pl.yes.map(nm).join(', ') || '—'} · no ${pl.no.map(nm).join(', ') || '—'}`));
    for (const lw of r.lastWords ?? []) {
      const role = byId(game, lw.by).role;
      const known = lw.kind === 'ucciso' || !byId(game, lw.by).alive;
      items.push(h('p', '', `${lw.kind === 'ucciso' ? 'Diario di' : 'Ultime parole di'} ${nm(lw.by)}${known ? ` (${role === 'traditore' ? 'Traditore' : 'Fedele'})` : ''}: accusa ${nm(lw.target)}`));
    }
    if (r.whispers?.length) items.push(h('p', 'hint', `Sussurri: ${r.whispers.map(nm).join(', ')}`));
    return h('section', 'nb-round', h('h3', '', `Giorno ${r.round}`), ...items);
  });
  // riepilogo per persona: prove pubbliche
  const withEv = alive(game).map((p) => ({ p, ev: evidence(game, p.id) })).sort((a, b) => b.ev.length - a.ev.length);
  const clean = withEv.filter((x) => !x.ev.length).map((x) => x.p.name);
  const people: HTMLElement[] = [
    ...withEv.filter((x) => x.ev.length).map(({ p, ev }) => h('p', '', h('b', '', p.name), `: ${ev.join('; ')}`)),
    ...(clean.length ? [h('p', 'hint', `Nessuna prova: ${clean.join(', ')}`)] : []),
  ];
  const close = button('Chiudi', 'btn small');
  const overlay = h('div', 'overlay',
    h('div', 'notebook',
      h('h2', '', 'Il taccuino'),
      h('p', 'hint', 'Tutto quello che il tavolo ha visto. Niente segreti qui.'),
      credibilitySection(),
      alliancesSection(),
      h('section', 'nb-round', h('h3', '', 'Prove contro chi è ancora in gioco'), ...people),
      ...(rounds.length ? rounds : [h('p', 'hint', 'Ancora niente da annotare.')]),
      close,
    ),
  );
  close.addEventListener('click', () => overlay.remove());
  overlay.addEventListener('click', (e) => e.target === overlay && overlay.remove());
  document.body.append(overlay);
}

/** Movimenti: chi vota sempre come chi. */
function alliancesSection(): HTMLElement | null {
  const list = voteAlliances(game, alive(game).map((p) => p.id)).filter((x) => x.both >= 2 && x.same >= 2).slice(0, 6);
  const revealed = game.history.filter((r) => r.banished?.role === 'traditore').map((r) => r.banished!.id);
  const withTraitors = voteAlliances(game, [...alive(game).map((p) => p.id), ...revealed])
    .filter((x) => (revealed.includes(x.a) !== revealed.includes(x.b)) && x.same >= 2)
    .slice(0, 4);
  if (!list.length && !withTraitors.length) return null;
  return h('section', 'nb-round',
    h('h3', '', 'Movimenti: chi vota con chi'),
    ...list.map((x) => {
      const fill = h('i', '');
      fill.style.width = `${Math.round((x.same / x.both) * 100)}%`;
      return h('div', 'ally-row', h('span', '', `${nm(x.a)} ⟷ ${nm(x.b)}`), h('span', 'ally-bar', fill), h('span', 'ally-n', `${x.same}/${x.both}`));
    }),
    ...withTraitors.map((x) => h('p', 'red', `${nm(revealed.includes(x.a) ? x.b : x.a)} votava come ${nm(revealed.includes(x.a) ? x.a : x.b)} (Traditore): ${x.same} volte`)),
    h('p', 'hint', 'I Traditori seguono un segnale segreto: chi vota sempre insieme potrebbe essere d\'accordo.'),
  );
}

function credibilitySection(): HTMLElement {
  const all = alive(game).map((p) => ({ p, r: reputation(game, p.id) }));
  const neutral = all.filter((x) => Math.abs(x.r.score) < 0.25).map((x) => x.p.name);
  const rows = all
    .filter((x) => Math.abs(x.r.score) >= 0.25)
    .sort((a, b) => b.r.score - a.r.score)
    .map(({ p, r }) => h('div', 'cred-row',
      h('span', 'cred-name', `${p.name} ${stars(game, p.id)}`),
      h('span', `cred-score ${r.score > 0 ? 'up' : r.score < 0 ? 'down' : ''}`, `${r.score > 0 ? '+' : ''}${Math.round(r.score * 10) / 10}`),
      h('span', 'cred-why', [...r.plus.slice(0, 2), ...r.minus.slice(0, 1)].join(' · ') || '—'),
    ));
  return h('section', 'nb-round',
    h('h3', '', 'Credibilità'),
    h('p', 'hint', '★ da +3: le tue accuse pesano di più e i bot ti credono quando neghi. ★★ da +6: alibi di ferro, i bot seguono i tuoi sondaggi.'),
    ...rows,
    neutral.length ? h('p', 'hint', `Ancora a zero: ${neutral.join(', ')}`) : null);
}

// ---------- RUOLI ----------

async function revealRoles() {
  render(
    heading('Le carte sono state distribuite', `${game.players.length} ospiti, ${game.initialTraitors} ${game.initialTraitors === 1 ? 'Traditore' : 'Traditori'} tra voi.`),
    h('p', 'story', 'Il castello vi accoglie. Ognuno scoprirà ora, in segreto, da che parte sta.'),
    game.players.some((p) => p.isBot) ? h('div', 'panel guests',
      h('h2', '', 'Gli ospiti automatici'),
      h('div', 'guest-list', ...game.players.filter((p) => p.isBot && p.persona).map((p) =>
        (() => {
          const g = h('span', 'guest', h('i', 'guest-av', p.name.slice(0, 1).toUpperCase()), h('b', '', p.name), h('small', '', PERSONAS[p.persona!].label));
          g.style.setProperty('--av', PERSONAS[p.persona!].color);
          return g;
        })()))) : null,
  );
  const go = button('Distribuisci');
  act(go);
  await clicked(go);

  setPhase('Guarda il tuo ruolo');
  await runTurns(humans, 'Scopri il tuo ruolo.', (p, io) => io.ask({
    t: 'role',
    role: p.role,
    mates: p.role === 'traditore' ? aliveTraitors(game).filter((t) => t.id !== p.id).map((t) => t.name) : [],
  }));
}

// ---------- EVENTO DEL GIORNO ----------

async function eventPhase() {
  const id = drawEvent(game, rng, EVENTS.map((e) => e.id));
  game.event = id;
  record(game).event = id;
  const ev = EVENTS.find((e) => e.id === id)!;
  if (id === 'calma') return; // il primo giorno non serve una schermata in più
  const card = makeFlipCard('evento', { title: ev.name.toUpperCase(), subtitle: '' });
  const extra = h('div', 'result');
  const go = button(id === 'banchetto' ? 'A tavola!' : 'Alla missione');
  const cards = h('div', 'card-row', card.el);
  if (id === 'specchio') cards.classList.add('pair');
  render(heading(`Giorno ${game.round}`, 'L\'evento del castello'), cards, h('p', 'story', ev.text), extra, go);
  await sleep(350);
  card.flip();
  sfxBell(id === 'luna' || id === 'nebbia');

  if (id === 'testimone') giveWitness(game, rng);
  if (id === 'specchio') {
    const mr = mirrorReveal(game, rng);
    if (mr) {
      learnFromMirror(game, mr.id, mr.play);
      await sleep(900);
      const f = makeFlipCard(mr.play, { subtitle: `giocata da ${nm(mr.id)}` });
      cards.append(f.el);
      extra.append(h('p', `big ${mr.play === 'sabotaggio' ? 'red' : 'gold'}`,
        mr.play === 'sabotaggio' ? `${nm(mr.id)} ha SABOTATO!` : `${nm(mr.id)} ha giocato Oro.`));
      await sleep(400);
      f.flip();
      if (mr.play === 'sabotaggio') sfxBell(true);
      else sfxCoin();
      refit();
    }
  }
  await clicked(go);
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
      h('p', 'hint', 'Ascolta il tavolo, poi scegli. Il taccuino (in alto a sinistra) ti ricorda chi era nelle squadre sabotate.'),
      list,
      count,
      confirm,
    );
    upd();
  });
}

async function missionPhase() {
  let m: Mission = nextMission(game, MISSIONS, rng);
  if (game.event === 'tempesta') m = { ...m, name: `${m.name} (tempesta)`, gold: m.gold * 2, sabotage: m.sabotage * 2 };
  const fog = game.event === 'nebbia';
  const card = makeFlipCard('missione', { title: m.name, subtitle: m.flavor });
  const leader = nextLeader(game);
  const size = squadSize(game);
  const rewardName = { scudo: 'Scudo', pugnale: 'Pugnale', lanterna: 'Lanterna' }[m.reward];
  const go = button(fog ? 'La nebbia sceglie la squadra' : leader.isBot ? `Vediamo chi sceglie ${leader.name}` : `${leader.name}, scegli la squadra`);
  render(
    heading(`Giorno ${game.round}`, 'La missione'),
    potBadge(game),
    card.el,
    h('div', 'facts',
      h('span', '', `Oro: +${m.gold} €`),
      m.sabotage ? h('span', '', `Sabotaggio: −${m.sabotage} €`) : h('span', '', 'Niente carte: conta la prova'),
      h('span', '', `Premio: ${rewardName}`),
      h('span', '', m.maxSabotage === 0 ? 'Fallisce con 1 errore' : `Fallisce con ${m.maxSabotage + 1} errori`),
    ),
    h('p', 'kind-label', MISSION_KIND_LABEL[m.kind]),
    h('p', 'story', `Capo missione: ${leader.name}. Sceglie ${size} persone (sé compreso).`),
    go,
  );
  await sleep(300);
  card.flip();
  sfxFlip();
  await clicked(go);

  // scelta della squadra: è pubblica, si discute ad alta voce
  let squad: number[];
  if (fog) {
    squad = shuffle(alive(game).map((p) => p.id), rng).slice(0, size);
  } else if (leader.isBot) {
    squad = botSquad(game, leader, size, rng);
  } else {
    squad = await pickSquad(leader, size);
  }
  const ok = button('Si parte');
  render(
    heading('La squadra', fog ? 'scelta dalla nebbia' : `scelta da ${leader.name}`),
    h('div', 'alive-list', ...squad.map((id) => h('span', 'chip squad', byId(game, id).name))),
    leader.isBot ? h('p', 'bubble', `${leader.name}: «${pick(['Di loro mi fido. Per ora.', 'Squadra piccola, occhi aperti.', 'Se qualcuno sabota, lo sapremo.'], rng)}»`) : null,
    h('p', 'hint', 'Gli altri restano al castello e guardano.'),
    ok,
  );
  await clicked(ok);

  const res = await runMission(m, squad);
  record(game).mission!.leader = leader.id;
  void res;
}

// ---------- Le prove ----------

/** Raccoglie le carte Oro/Sabotaggio della squadra (in ordine). */
async function collectCards(m: Mission, order: number[], timing: boolean, note?: (p: Player) => string) {
  const plays: Record<number, MissionPlay> = {};
  const quality: Record<number, number> = {};
  const people = order.map((id) => byId(game, id));
  for (const p of people.filter((x) => x.isBot)) {
    plays[p.id] = botMissionPlay(game, p, rng, order);
    quality[p.id] = timing ? botQuality(p, rng) : 1;
  }
  setPhase(`Missione: ${m.name}`);
  const res = await runTurns(people.filter((x) => !x.isBot), 'Gioca la tua carta missione.', async (p, io) => {
    const play = await io.ask<MissionPlay>({ t: 'card', title: m.name, note: note?.(p), canSabotage: p.role === 'traditore' });
    const q = timing && play === 'oro' ? await io.ask<number>({ t: 'timing', title: m.name, traitor: p.role === 'traditore' }) : 1;
    return { play, q };
  });
  for (const [id, r] of res) {
    plays[id] = r.play;
    quality[id] = r.q;
  }
  return { plays, quality };
}

const names = (ids: number[]) => ids.map(nm).join(', ');

/** Schermata finale comune: soldi, esito, premio. */
async function missionOutcome(m: Mission, res: MissionResult, title: string, reveal: HTMLElement[], lines: (HTMLElement | null)[]) {
  const result = h('div', 'result');
  render(heading(title, m.name), ...reveal, result);
  await sleep(500);
  const delta = res.delta >= 0 ? `+${res.delta.toLocaleString('it-IT')}` : res.delta.toLocaleString('it-IT');
  if (res.delta > 0) coinRain(Math.min(70, 12 + Math.round(res.delta / 150)));
  if (res.sabotages) {
    shake('soft');
    flash('rgba(160,20,20,0.2)', 500);
  }
  result.append(
    h('p', `big count-up ${res.sabotages ? 'red' : 'gold'}`, `${delta} €`),
    ...lines.filter((x): x is HTMLElement => !!x),
    h('p', 'hint', res.success && res.rewardTo !== null
      ? `Riuscita: ${{ scudo: 'uno Scudo', pugnale: 'un Pugnale', lanterna: 'una Lanterna' }[m.reward]} va in segreto a qualcuno che non ha fallito.`
      : res.success ? 'Missione riuscita, ma nessun premio da assegnare.' : 'Missione fallita: nessun premio.'),
  );
  updateStatus();
  refit();
  const next = button('Al Tavolo Rotondo');
  act(next);
  await clicked(next);
}

async function runMission(m: Mission, squad: number[]): Promise<MissionResult> {
  switch (m.kind) {
    case 'catena': return missionChain(m, squad);
    case 'coppie': return missionBoats(m, squad);
    case 'enigma': return missionRiddles(m, squad);
    case 'memoria': return missionMemory(m, squad);
    case 'testimoni': return missionWitness(m, squad);
    default: return missionTiming(m, squad);
  }
}

/** Mostra le carte mescolate (risultato anonimo). */
async function shuffledDeck(res: MissionResult): Promise<HTMLElement> {
  const deck: MissionPlay[] = shuffle([...Array(res.golds).fill('oro'), ...Array(res.sabotages).fill('sabotaggio')], rng);
  const row = h('div', 'card-row reveal-row');
  const flips = deck.map((k) => makeFlipCard(k as CardKind));
  flips.forEach((f) => row.append(f.el));
  void (async () => {
    await sleep(500);
    for (let i = 0; i < flips.length; i++) {
      flips[i].flip();
      if (deck[i] === 'oro') sfxCoin();
      else sfxHeart();
      await sleep(deck.length > 8 ? 300 : 420);
    }
  })();
  return row;
}

async function missionTiming(m: Mission, squad: number[]): Promise<MissionResult> {
  const { plays, quality } = await collectCards(m, squad, true);
  const res = resolveMission(game, m, plays, rng, quality);
  learnFromMission(game, squad, res.sabotages);
  const maxGold = res.golds * m.gold;
  const got = res.delta + res.sabotages * m.sabotage;
  const pct = maxGold ? Math.round((got / maxGold) * 100) : 0;
  await missionOutcome(m, res, 'Le carte, mescolate', [await shuffledDeck(res)], [
    res.golds ? h('p', `hint ${pct < 60 ? 'red' : ''}`, `Oro raccolto: ${pct}% del possibile${pct < 60 ? ' — mani tremanti… o qualcuno ha sbagliato apposta?' : ''}`) : null,
    h('p', 'story', res.sabotages ? `${res.sabotages} ${res.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'} tra: ${names(squad)}.` : `Nessun sabotaggio da ${names(squad)}.`),
  ]);
  return res;
}

async function missionChain(m: Mission, squad: number[]): Promise<MissionResult> {
  const order = shuffle(squad, rng);
  const go = button('Si parte');
  render(heading('Ordine di passaggio', m.name), h('ol', 'order-list', ...order.map((id) => h('li', '', nm(id)))),
    h('p', 'hint', 'Il primo sabotaggio spezza la corda: si saprà in quale tratto di tre persone.'), go);
  await clicked(go);
  const { plays } = await collectCards(m, order, false);
  const brk = ropeBreak(order, plays, rng);
  const contrib: Record<number, { value: number; fail: boolean; penalized?: boolean }> = {};
  order.forEach((id, i) => {
    const sab = plays[id] === 'sabotaggio';
    contrib[id] = { value: brk && i >= brk.at ? 0 : 1, fail: sab, penalized: sab };
  });
  const span = brk ? order.slice(brk.from, brk.to + 1) : [];
  const flags = brk ? [{ ids: span, why: `era nel tratto di corda spezzato di "${m.name}"`, weight: 1.5 }] : [];
  const res = resolveMissionCustom(game, m, order, contrib, rng, flags, brk ? [`Corda spezzata tra ${names(span)}`] : []);
  learnFromMission(game, order, res.sabotages, flags);
  const rope = h('div', 'rope', ...order.map((id, i) => {
    const inSpan = brk && i >= brk.from && i <= brk.to;
    const after = brk && i > brk.to;
    return h('div', `knot ${inSpan ? 'broken' : after ? 'lost' : 'ok'}`, h('span', 'knot-n', String(i + 1)), h('span', '', nm(id)));
  }));
  await missionOutcome(m, res, 'La corda', [rope], [
    h('p', `story ${brk ? 'red' : ''}`, brk ? `La corda si è spezzata nel tratto di ${names(span)}. Il primo sabotatore è uno di loro.` : 'La corda ha tenuto fino in fondo!'),
    brk && res.sabotages > 1 ? h('p', 'hint', `In totale ${res.sabotages} sabotaggi.`) : null,
  ]);
  return res;
}

async function missionBoats(m: Mission, squad: number[]): Promise<MissionResult> {
  const boats = makeBoats(squad, rng);
  const go = button('Ai remi');
  render(heading('Le barche', m.name), h('div', 'boat-list', ...boats.map((b, i) => h('div', 'boat', icon('boat'), ` ${i + 1}: ${names(b)}`))),
    h('p', 'hint', 'Ogni barca arriva o affonda: si saprà quale.'), go);
  await clicked(go);
  const { plays } = await collectCards(m, squad, false, (p) => {
    const b = boats.find((x) => x.includes(p.id))!;
    return `Sei in barca con ${names(b.filter((x) => x !== p.id))}.`;
  });
  const contrib: Record<number, { value: number; fail: boolean; penalized?: boolean }> = {};
  for (const id of squad) contrib[id] = { value: plays[id] === 'sabotaggio' ? 0 : 1, fail: plays[id] === 'sabotaggio', penalized: true };
  const flags = boats
    .map((b) => ({ b, n: b.filter((id) => plays[id] === 'sabotaggio').length }))
    .filter((x) => x.n)
    .map(({ b, n }) => ({ ids: b, why: `era sulla barca affondata di "${m.name}"`, weight: (1.8 * n) / b.length }));
  const res = resolveMissionCustom(game, m, squad, contrib, rng, flags);
  learnFromMission(game, squad, res.sabotages, flags);
  const list = h('div', 'boat-list', ...boats.map((b, i) => {
    const n = b.filter((id) => plays[id] === 'sabotaggio').length;
    return h('div', `boat ${n ? 'sunk' : 'safe'}`, icon('boat'), ` ${i + 1}: ${names(b)}`, h('b', '', n ? ` — affondata${n > 1 ? ` (${n})` : ''}` : ' — arrivata'));
  }));
  await missionOutcome(m, res, 'Le barche', [list], [
    h('p', 'story', flags.length ? 'Su ogni barca affondata c\'è almeno un Traditore.' : 'Tutte le barche sono arrivate.'),
  ]);
  return res;
}

async function missionRiddles(m: Mission, squad: number[]): Promise<MissionResult> {
  const pool = shuffle(RIDDLES, rng);
  const answers: { id: number; q: string; given: string; ok: boolean }[] = [];
  const riddleOf = new Map(squad.map((id, i) => [id, pool[i % pool.length]]));
  const humansIn: Player[] = [];
  for (const id of squad) {
    const [q, right, w1, w2] = riddleOf.get(id)!;
    const p = byId(game, id);
    if (p.isBot) {
      const ok = botRiddle(p, rng);
      answers.push({ id, q, given: ok ? right : pick([w1, w2], rng), ok });
    } else humansIn.push(p);
  }
  setPhase(`Missione: ${m.name}`);
  const given = await runTurns(humansIn, 'Il tuo indovinello.', (p, io) => {
    const [q, right, w1, w2] = riddleOf.get(p.id)!;
    return io.ask<string>({ t: 'riddle', title: m.name, q, options: shuffle([right, w1, w2], rng), traitor: p.role === 'traditore' });
  });
  for (const p of humansIn) {
    const [q, right] = riddleOf.get(p.id)!;
    answers.push({ id: p.id, q, given: given.get(p.id)!, ok: given.get(p.id) === right });
  }
  answers.sort((x, y) => squad.indexOf(x.id) - squad.indexOf(y.id));
  const contrib: Record<number, { value: number; fail: boolean }> = {};
  for (const a of answers) contrib[a.id] = { value: a.ok ? 1 : 0, fail: !a.ok };
  const flags = answers.filter((a) => !a.ok).map((a) => ({ ids: [a.id], why: `ha sbagliato l'indovinello di "${m.name}"`, weight: 0.9 }));
  const res = resolveMissionCustom(game, m, squad, contrib, rng, flags);
  learnFromMission(game, squad, res.sabotages, flags);
  const list = h('div', 'answers', ...answers.map((a) => h('div', `answer ${a.ok ? 'ok' : 'ko'}`,
    h('b', '', icon(a.ok ? 'check' : 'cross'), ` ${nm(a.id)}`), h('span', '', `«${a.q}» → ${a.given}`))));
  await missionOutcome(m, res, 'Le risposte', [list], [
    h('p', 'story', flags.length ? 'Sbagliare capita… ma a volte è voluto.' : 'Tutte giuste!'),
  ]);
  return res;
}

async function missionMemory(m: Mission, squad: number[]): Promise<MissionResult> {
  const scores: Record<number, number> = {};
  for (const id of squad) {
    const p = byId(game, id);
    if (p.isBot) scores[id] = Math.round(botQuality(p, rng) * 5) / 5;
  }
  setPhase(`Missione: ${m.name}`);
  const got = await runTurns(squad.map((id) => byId(game, id)).filter((p) => !p.isBot), 'La prova di memoria.', (p, io) =>
    io.ask<number>({ t: 'memory', title: m.name, seq: Array.from({ length: 5 }, () => pick(RUNES, rng)), runes: RUNES, traitor: p.role === 'traditore' }));
  for (const [id, sc] of got) scores[id] = sc;
  const contrib: Record<number, { value: number; fail: boolean }> = {};
  for (const id of squad) contrib[id] = { value: scores[id], fail: scores[id] < 0.5 };
  const flags = squad.filter((id) => scores[id] < 0.5).map((id) => ({ ids: [id], why: `ha fatto ${Math.round(scores[id] * 5)}/5 alla prova di memoria`, weight: 0.8 }));
  const res = resolveMissionCustom(game, m, squad, contrib, rng, flags);
  learnFromMission(game, squad, res.sabotages, flags);
  const bars = h('div', 'tally-bars', ...squad.slice().sort((a, b) => scores[b] - scores[a]).map((id) => {
    const track = h('span', 'bar-track');
    const fill = h('span', 'bar-fill');
    fill.style.width = `${scores[id] * 100}%`;
    track.append(fill);
    return h('div', `bar-row ${scores[id] < 0.5 ? 'hit' : ''}`, h('span', 'bar-name', nm(id)), track, h('span', 'bar-n', `${Math.round(scores[id] * 5)}`));
  }));
  await missionOutcome(m, res, 'I punteggi', [bars], [
    h('p', 'story', flags.length ? `Sotto la metà: ${names(flags.map((f) => f.ids[0]))}. Distrazione… o calcolo?` : 'Memorie di ferro, tutti sopra la metà.'),
  ]);
  return res;
}

async function missionWitness(m: Mission, squad: number[]): Promise<MissionResult> {
  const { plays } = await collectCards(m, squad, false);
  const res = resolveMission(game, m, plays, rng);
  learnFromMission(game, squad, res.sabotages);
  const pairs = witnessPairs(squad, rng);
  // i bot ricordano subito quello che hanno visto
  for (const id of squad) {
    const p = byId(game, id);
    if (p.isBot) botWitness(game, p, pairs[id], plays[pairs[id]] === 'sabotaggio' && byId(game, pairs[id]).role === 'traditore' ? 'sabotaggio' : 'oro');
  }
  await missionOutcome(m, res, 'Le carte, mescolate', [await shuffledDeck(res)], [
    h('p', 'story', res.sabotages ? `${res.sabotages} ${res.sabotages === 1 ? 'sabotaggio' : 'sabotaggi'} tra: ${names(squad)}.` : `Nessun sabotaggio da ${names(squad)}.`),
    h('p', 'hint', 'Ora ognuno della squadra vedrà in segreto la carta di un compagno. Poi potrà dirlo al tavolo… o mentire.'),
  ]);
  const witnesses = squad.map((id) => byId(game, id)).filter((p) => !p.isBot);
  for (const p of witnesses) {
    const seen: MissionPlay = plays[pairs[p.id]] === 'sabotaggio' && byId(game, pairs[p.id]).role === 'traditore' ? 'sabotaggio' : 'oro';
    game.witness = [...(game.witness ?? []), { round: game.round, by: p.id, target: pairs[p.id], seen }];
  }
  await runTurns(witnesses, 'Hai visto qualcosa.', (p, io) => {
    const w = game.witness!.find((x) => x.by === p.id && x.round === game.round)!;
    return io.ask({
      t: 'reveal', title: 'Testimone',
      card: { kind: w.seen, sub: `carta di ${nm(w.target)}`, flip: true },
      lines: [
        { text: `Hai visto la carta di ${nm(w.target)}.` },
        { text: 'Al Tavolo puoi dirlo con «Accusa» o «Difendi», oppure tacere. Solo tu sai la verità.', cls: 'hint' },
      ],
    });
  });
  return res;
}

// ---------- TAVOLO ROTONDO ----------

interface ChatLine {
  speaker: Player;
  text: string;
  target?: Player;
  claim?: { target: number; claim: MissionPlay };
  /** testo già completo (niente intercalare del carattere) */
  raw?: boolean;
}

/**
 * Una discussione viva: i bot si accusano, gli accusati rispondono, a volte
 * qualcuno si unisce all'accusa. Usano le prove del taccuino.
 */
function botChatter(): ChatLine[] {
  const bots = alive(game).filter((p) => p.isBot);
  if (!bots.length) return [];
  const lines: ChatLine[] = [];
  let lastAccuser: Player | null = null;
  let lastTarget: Player | null = null;
  // prima di tutto, le contraddizioni di ieri e di oggi: qualcuno le ricorda a tutti
  const recent = game.history.filter((r) => r.round >= game.round - 1).flatMap((r) => r.contradictions ?? []);
  for (const c of recent.slice(-2)) {
    const culprit = byId(game, c.by);
    if (!culprit.alive) continue;
    const pool = bots.filter((b) => b.id !== c.by);
    if (!pool.length) continue;
    const b = pick(pool, rng);
    lines.push({ speaker: b, text: `${pick(['Ricordate?', 'Io non lo dimentico:', 'Fermi tutti.'], rng)} ${c.text}. ${culprit.name}, come lo spieghi?`, target: culprit });
  }
  // prima le testimonianze: chi ha visto una carta lo dice (o mente)
  for (const b of shuffle(bots, rng)) {
    const c = botWitnessClaim(game, b, rng);
    if (!c) continue;
    const t = byId(game, c.target);
    lines.push({
      speaker: b,
      text: c.claim === 'sabotaggio' ? `Ho visto la carta di ${t.name}: era SABOTAGGIO. Lo giuro.` : `Ho visto la carta di ${t.name}: era oro. ${t.name} è pulito.`,
      target: c.claim === 'sabotaggio' ? t : undefined,
      claim: c,
    });
  }
  const n = Math.min(10, 3 + bots.length);
  for (let i = 0; i < n; i++) {
    if (lastTarget?.isBot && lastAccuser && rng() < 0.55) {
      lines.push({ speaker: lastTarget, text: pick(BOT_REPLY, rng).replace('{a}', lastAccuser.name), target: lastAccuser });
      // una sola replica: niente ping-pong infinito
      lastTarget = null;
      lastAccuser = null;
      continue;
    }
    if (lastTarget && rng() < 0.25) {
      const pool = bots.filter((b) => b.id !== lastTarget!.id && b.id !== lastAccuser?.id);
      if (pool.length) {
        const joiner = pick(pool, rng);
        lines.push({ speaker: joiner, text: botOpinion(game, joiner, lastTarget, rng) });
        continue;
      }
    }
    const b = pick(bots, rng);
    const target = byId(game, botSuspicionPick(game, b, rng));
    const accused = Object.values(game.suspicion).reduce((s, m) => s + (m[b.id] ?? 0), 0);
    const ev = evidence(game, target.id);
    let text: string;
    if (accused > 2 && rng() < 0.35) text = pick(BOT_TALK.defend, rng);
    else if (ev.length && rng() < 0.7) text = `${target.name} ${pick(ev, rng)}. Io questo non lo dimentico.`;
    else text = pick(BOT_TALK.accuse, rng).replace('{t}', target.name);
    lines.push({ speaker: b, text, target });
    lastAccuser = b;
    lastTarget = target;
  }
  return lines;
}

/** Riassunto pubblico di ieri: le prove fresche da cui partire. */
function dayBrief(): HTMLElement | null {
  const facts: string[] = [];
  const today = game.history.find((r) => r.round === game.round);
  const yesterday = game.history.find((r) => r.round === game.round - 1);
  const best = alive(game).map((p) => ({ p, r: reputation(game, p.id) })).sort((a, b) => b.r.score - a.r.score)[0];
  if (best && best.r.score >= 3) facts.push(`Il più credibile: ${best.p.name} ${stars(game, best.p.id)} — ${best.r.plus[0]}.`);
  if (today?.event && today.event !== 'calma') facts.push(`Evento: ${EVENTS.find((e) => e.id === today.event)!.name}.`);
  if (today?.mirror) facts.push(`Lo Specchio: ${nm(today.mirror.id)} aveva giocato ${today.mirror.play === 'sabotaggio' ? 'SABOTAGGIO' : 'Oro'}.`);
  for (const c of yesterday?.contradictions ?? []) facts.push(`Contraddizione: ${c.text}.`);
  if (yesterday?.poisoned !== undefined && byId(game, yesterday.poisoned).alive) facts.push(`${nm(yesterday.poisoned)} è avvelenato: è Fedele e morirà domattina.`);
  for (const c of yesterday?.clues ?? []) facts.push(`Indizio: ${c.text}`);
  for (const lw of yesterday?.lastWords ?? []) facts.push(lw.kind === 'ucciso' ? `Il diario di ${nm(lw.by)} accusa ${nm(lw.target)}.` : `Le ultime parole di ${nm(lw.by)} accusano ${nm(lw.target)}.`);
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

const QUESTIONS: { q: Question | 'opinione'; label: string }[] = [
  { q: 'sospetto', label: 'Di chi sospetti?' },
  { q: 'opinione', label: 'Cosa pensi di…?' },
  { q: 'missione', label: 'Cosa hai giocato?' },
  { q: 'fiducia', label: 'Perché fidarci di te?' },
];

function say(chat: HTMLElement, el: HTMLElement) {
  chat.append(el);
  chat.scrollTo({ top: chat.scrollHeight, behavior: 'smooth' });
}

function bubble(who: Player | null, text: string, cls = '') {
  const human = who && !who.isBot;
  const el = h('div', `bubble ${human ? 'human' : ''} ${who ? 'has-av' : ''} ${cls}`,
    who ? h('b', '', `${who.name} `) : null,
    text);
  // avatar: iniziale, col colore del carattere per i bot
  if (who) {
    el.dataset.av = who.name.slice(0, 1).toUpperCase();
    if (who.persona) el.style.setProperty('--av', PERSONAS[who.persona].color);
  }
  return el;
}

/** Un bot parla col suo carattere. */
function botSay(bot: Player, text: string, cls = '') {
  return bubble(bot, `«${voice(bot, text, rng)}»`, cls);
}

/** Prima di parlare, il bot "scrive…": tre puntini, poi la frase. */
async function typing(chat: HTMLElement, bot: Player, ms = 700 + rng() * 700) {
  const dots = h('div', 'bubble typing has-av', h('b', '', `${bot.name} `), h('span', 'dots', h('i', ''), h('i', ''), h('i', '')));
  dots.dataset.av = bot.name.slice(0, 1).toUpperCase();
  if (bot.persona) dots.style.setProperty('--av', PERSONAS[bot.persona].color);
  say(chat, dots);
  await sleep(ms);
  dots.remove();
}

/** Una contraddizione scoperta: il tavolo la vede subito. */
function flagContradiction(chat: HTMLElement | null, c: Contradiction | null) {
  if (!c) return;
  learnFromContradiction(game, c);
  if (chat) say(chat, contraBubble(c.text));
  shake('soft');
  flash('rgba(160,20,20,0.18)', 500);
  sfxHeart();
}

function contraBubble(text: string) {
  const b = bubble(null, ` Contraddizione! ${text}.`, 'sys contra');
  b.prepend(icon('warning'));
  return b;
}

// ---------- pannello dal basso (bottom sheet) ----------

interface Sheet {
  body: HTMLElement;
  close: () => void;
  closed: Promise<void>;
}

function openSheet(title: string): Sheet {
  const body = h('div', 'sheet-body');
  const x = button('✕', 'icon-btn sheet-x');
  const panel = h('div', 'sheet', h('div', 'sheet-head', h('h2', '', title), x), body);
  const overlay = h('div', 'sheet-overlay', panel);
  let done!: () => void;
  const closed = new Promise<void>((r) => (done = r));
  const close = () => {
    overlay.remove();
    done();
  };
  x.addEventListener('click', close);
  overlay.addEventListener('click', (e) => e.target === overlay && close());
  document.body.append(overlay);
  return { body, close, closed };
}

/** Dentro un pannello: scegli una persona. null se il pannello viene chiuso. */
function sheetPick(sh: Sheet, label: string, players: Player[]): Promise<Player | null> {
  return new Promise((resolve) => {
    const list = h('div', 'choices');
    for (const p of players) {
      const st = stars(game, p.id);
      const b = button(st ? `${p.name} ${st}` : p.name, `choice ${p.isBot ? '' : 'human'}`);
      b.addEventListener('click', () => resolve(p), { once: true });
      list.append(b);
    }
    sh.body.replaceChildren(h('p', 'label', label), list);
    void sh.closed.then(() => resolve(null));
  });
}

function sheetOptions<T>(sh: Sheet, label: string, opts: { value: T; label: string; cls?: string }[]): Promise<T | null> {
  return new Promise((resolve) => {
    const list = h('div', 'opt-list');
    for (const o of opts) {
      const b = button(o.label, `opt ${o.cls ?? ''}`);
      b.addEventListener('click', () => resolve(o.value), { once: true });
      list.append(b);
    }
    sh.body.replaceChildren(h('p', 'label', label), list);
    void sh.closed.then(() => resolve(null));
  });
}

/** Con più amici al tavolo, ogni azione chiede chi la sta facendo. */
async function whoSpeaks(sh: Sheet, verb: string): Promise<Player | null> {
  const hs = alive(game).filter((p) => !p.isBot);
  if (hs.length === 1) return hs[0];
  if (!hs.length) return null;
  return sheetPick(sh, `Chi ${verb}?`, hs);
}

// ---------- Tavolo Rotondo interattivo ----------

interface TableState {
  chat: HTMLElement;
  questions: number;
  accusations: Map<number, number>;
  polls: number;
  counters: () => void;
}

/** Bolla di un bot che accusa un umano: l'umano può rispondere. */
function chatLine(t: TableState, line: ChatLine) {
  let contra: Contradiction | null = null;
  if (line.claim) {
    learnFromClaim(game, line.speaker, line.claim.target, line.claim.claim);
    contra = recordClaim(game, { kind: 'witness', round: game.round, by: line.speaker.id, target: line.claim.target, value: line.claim.claim });
  }
  const el = line.raw ? bubble(line.speaker, `«${line.text}»`, line.claim ? 'witness' : '') : botSay(line.speaker, line.text, line.claim ? 'witness' : '');
  const tgt = line.target;
  if (tgt && !tgt.isBot && tgt.alive && line.speaker.isBot) {
    const row = h('div', 'reply-row', h('span', 'hint', `${tgt.name}, rispondi:`));
    const opts: [HumanReply, string, string][] = [
      ['prove', 'Che prove hai?', 'Che prove hai?'],
      ['sbagli', 'Ti sbagli', 'Ti sbagli, sono Fedele.'],
      ['ribalta', 'Ribalta', `Sei tu a dover spiegare, ${line.speaker.name}.`],
    ];
    for (const [k, label, said] of opts) {
      const b = button(label, 'reply-btn');
      b.addEventListener('click', () => {
        row.remove();
        say(t.chat, bubble(tgt, said));
        const answer = replyToBot(game, tgt, line.speaker, k, rng);
        setTimeout(() => {
          say(t.chat, botSay(line.speaker, answer));
          sfxFlip();
        }, 800);
      }, { once: true });
      row.append(b);
    }
    el.append(row);
  }
  say(t.chat, el);
  flagContradiction(t.chat, contra);
}

async function doInterrogate(t: TableState) {
  const bots = alive(game).filter((p) => p.isBot);
  if (!bots.length) return void say(t.chat, bubble(null, 'Al tavolo non ci sono bot da interrogare: chiedete a voce!', 'sys'));
  if (t.questions <= 0) return void say(t.chat, bubble(null, 'Le domande sono finite: ora decidete.', 'sys'));
  const sh = openSheet(`Interroga · ${t.questions} domande`);
  const bot = await sheetPick(sh, 'A chi chiedete?', bots);
  if (!bot) return;
  const q = await sheetOptions(sh, `Cosa chiedete a ${bot.name}?`, QUESTIONS.map((x) => ({ value: x.q, label: x.label })));
  if (!q) return;
  let about: Player | null = null;
  if (q === 'opinione') {
    about = await sheetPick(sh, `Cosa pensa ${bot.name} di…`, alive(game).filter((p) => p.id !== bot.id));
    if (!about) return;
  }
  sh.close();
  t.questions--;
  t.counters();
  const label = q === 'opinione' ? `Cosa pensi di ${about!.name}?` : QUESTIONS.find((x) => x.q === q)!.label;
  say(t.chat, bubble(null, `→ ${bot.name}: ${label}`, 'ask'));
  const before = (game.history.find((r) => r.round === game.round)?.contradictions ?? []).length;
  await typing(t.chat, bot, 900 + rng() * 700);
  const answer = q === 'opinione' ? botOpinion(game, bot, about!, rng) : botAnswer(game, bot, q, rng);
  say(t.chat, botSay(bot, answer));
  sfxFlip();
  // la risposta ha smentito qualcosa detto prima (o il taccuino)?
  const now = game.history.find((r) => r.round === game.round)?.contradictions ?? [];
  if (now.length > before) {
    await sleep(600);
    for (const c of now.slice(before)) {
      say(t.chat, contraBubble(c.text));
      shake('soft');
      flash('rgba(160,20,20,0.18)', 500);
      sfxHeart();
    }
  }
}

async function doAccuse(t: TableState) {
  const sh = openSheet('Accusa');
  const by = await whoSpeaks(sh, 'accusa');
  if (!by) return;
  const used = t.accusations.get(by.id) ?? 0;
  if (used >= 2) {
    sh.close();
    return void say(t.chat, bubble(null, `${by.name} ha già accusato due volte a questo tavolo.`, 'sys'));
  }
  const target = await sheetPick(sh, `${by.name}, chi accusi?`, alive(game).filter((p) => p.id !== by.id));
  if (!target) return;
  const ev = evidence(game, target.id);
  const saw = (game.witness ?? []).some((w) => w.by === by.id && w.target === target.id && game.round - w.round <= 1);
  const SAW = 'WITNESS';
  const reason = await sheetOptions(sh, `Perché accusi ${target.name}?`, [
    ...(saw ? [{ value: SAW, label: `Ho visto la sua carta: era SABOTAGGIO`, cls: 'proof' }] : []),
    ...ev.slice(0, 4).map((e) => ({ value: e, label: `${target.name} ${e}`, cls: 'proof' })),
    { value: '', label: 'È una sensazione', cls: '' },
  ]);
  if (reason === null) return;
  sh.close();
  t.accusations.set(by.id, used + 1);
  if (reason === 'WITNESS') {
    const r0 = record(game);
    r0.accusations = [...(r0.accusations ?? []), { by: by.id, target: target.id, reason: 'dice di aver visto la sua carta sabotaggio' }];
    say(t.chat, bubble(by, `Nella prova ho visto la carta di ${target.name}: era SABOTAGGIO.`, 'accuse witness'));
    learnFromClaim(game, by, target.id, 'sabotaggio');
    reactToAccusation(game, by, target, true);
    flagContradiction(t.chat, recordClaim(game, { kind: 'witness', round: game.round, by: by.id, target: target.id, value: 'sabotaggio' }));
    flagContradiction(t.chat, recordClaim(game, { kind: 'accuse', round: game.round, by: by.id, target: target.id }));
    if (target.isBot) {
      await sleep(900);
      await typing(t.chat, target);
      say(t.chat, botSay(target, pick(['Bugiardo! Ho giocato oro!', 'Chi ha visto cosa? È la tua parola contro la mia.', 'Allora sei tu il Traditore, se menti così.'], rng)));
    }
    return;
  }
  const r = record(game);
  r.accusations = [...(r.accusations ?? []), { by: by.id, target: target.id, reason }];
  say(t.chat, bubble(by, reason ? `Accuso ${target.name}: ${reason}.` : `Accuso ${target.name}. Non ho prove, ma il mio istinto non sbaglia.`, 'accuse'));
  sfxHeart();
  const w = credibilityWeight(game, by.id);
  if (w > 1) say(t.chat, bubble(null, `${by.name} ${stars(game, by.id)} ha già smascherato Traditori: la sua accusa pesa di più.`, 'sys'));
  else if (w < 1) say(t.chat, bubble(null, `${by.name} ha già accusato innocenti: il tavolo è scettico.`, 'sys'));
  reactToAccusation(game, by, target, !!reason);
  flagContradiction(t.chat, recordClaim(game, { kind: 'accuse', round: game.round, by: by.id, target: target.id }));
  if (target.isBot) {
    await typing(t.chat, target);
    say(t.chat, botSay(target, botDefense(game, target, by, rng)));
  } else {
    say(t.chat, bubble(null, `${target.name}, difenditi a voce!`, 'sys'));
  }
  // un altro bot dice la sua
  const others = alive(game).filter((p) => p.isBot && p.id !== target.id);
  if (others.length && rng() < 0.6) {
    const o = pick(others, rng);
    await typing(t.chat, o);
    say(t.chat, botSay(o, botOpinion(game, o, target, rng)));
  }
}

async function doDefend(t: TableState) {
  const sh = openSheet('Difendi');
  const by = await whoSpeaks(sh, 'difende');
  if (!by) return;
  const target = await sheetPick(sh, `${by.name}, chi difendi?`, alive(game).filter((p) => p.id !== by.id));
  if (!target) return;
  const saw = (game.witness ?? []).some((w) => w.by === by.id && w.target === target.id && game.round - w.round <= 1);
  const why = await sheetOptions(sh, `Perché ti fidi di ${target.name}?`, [
    ...(saw ? [{ value: 'saw', label: 'Ho visto la sua carta: era Oro', cls: 'proof' }] : []),
    ...reputation(game, target.id).plus.slice(0, 2).map((e) => ({ value: e, label: `${target.name} ${e}`, cls: '' })),
    { value: '', label: 'Mi fido e basta', cls: '' },
  ]);
  if (why === null) return;
  sh.close();
  const text = why === 'saw' ? `Ho visto la carta di ${target.name}: era oro. Lasciatelo stare.` : why ? `Difendo ${target.name}: ${why}.` : `Io di ${target.name} mi fido.`;
  say(t.chat, bubble(by, text, why === 'saw' ? 'witness' : ''));
  // difendere qualcuno lega i destini: se si rivela Traditore, la tua credibilità crolla
  if (why === 'saw') {
    learnFromClaim(game, by, target.id, 'oro');
    flagContradiction(t.chat, recordClaim(game, { kind: 'witness', round: game.round, by: by.id, target: target.id, value: 'oro' }));
  }
  flagContradiction(t.chat, recordClaim(game, { kind: 'defend', round: game.round, by: by.id, target: target.id }));
  const r = record(game);
  r.defenses = [...(r.defenses ?? []), { by: by.id, target: target.id }];
  const others = alive(game).filter((p) => p.isBot && p.id !== target.id && p.id !== by.id);
  if (others.length && rng() < 0.5) {
    const o = pick(others, rng);
    await typing(t.chat, o);
    say(t.chat, botSay(o, botOpinion(game, o, target, rng)));
  }
}

async function doPoll(t: TableState) {
  if (t.polls <= 0) return void say(t.chat, bubble(null, 'Basta sondaggi: è ora di votare davvero.', 'sys'));
  const sh = openSheet('Alzata di mano');
  const by = await whoSpeaks(sh, 'propone il sondaggio');
  if (!by) return;
  const target = await sheetPick(sh, 'Su chi si alza la mano? «Chi vuole bandire…»', alive(game).filter((p) => p.id !== by.id));
  if (!target) return;
  // gli amici alzano la mano davvero: qui si segna chi l'ha alzata
  const hs = alive(game).filter((p) => !p.isBot && p.id !== target.id);
  const yes = new Set<number>(by.id !== target.id ? [by.id] : []);
  if (hs.length) {
    await new Promise<void>((resolve) => {
      const list = h('div', 'choices');
      for (const p of hs) {
        const b = button(` ${p.name}`, `choice human ${yes.has(p.id) ? 'selected' : ''}`);
        b.prepend(icon('hand'));
        b.addEventListener('click', () => {
          if (yes.has(p.id)) yes.delete(p.id);
          else yes.add(p.id);
          b.classList.toggle('selected', yes.has(p.id));
        });
        list.append(b);
      }
      const ok = button('Contate le mani', 'btn small');
      ok.addEventListener('click', () => resolve(), { once: true });
      void sh.closed.then(() => resolve());
      sh.body.replaceChildren(h('p', 'label', `Chi vuole bandire ${target.name}? Toccate chi ha alzato la mano.`), list, ok);
    });
  }
  sh.close();
  t.polls--;
  t.counters();
  const no: number[] = hs.filter((p) => !yes.has(p.id)).map((p) => p.id);
  for (const b of alive(game).filter((p) => p.isBot && p.id !== target.id)) {
    if (botPollVote(game, b, target, rng, by)) yes.add(b.id);
    else no.push(b.id);
  }
  const r = record(game);
  r.polls = [...(r.polls ?? []), { target: target.id, yes: [...yes], no }];
  say(t.chat, bubble(by, `Alzate la mano: chi vuole bandire ${target.name}?`, 'accuse'));
  await sleep(900);
  sfxHeart();
  const res = h('div', 'bubble poll',
    h('b', '', icon('hand'), ` ${yes.size} per bandire ${target.name}`),
    h('div', 'poll-names', [...yes].map(nm).join(', ') || 'nessuno'),
    h('b', '', icon('cross'), ` ${no.length} contrari`),
    h('div', 'poll-names', no.map(nm).join(', ') || 'nessuno'),
  );
  say(t.chat, res);
}

// ---------- Situazioni al tavolo ----------

/** Una scheda in chat con le possibili reazioni. Ritorna il valore scelto (o null se si lascia correre). */
function situationCard(chat: HTMLElement, ico: string, text: string, options: { value: string; label: string; cls?: string }[]): Promise<string | null> {
  return new Promise((resolve) => {
    const row = h('div', 'sit-actions');
    const card = h('div', 'situation', h('div', 'sit-head', icon(ico, 'sit-ico'), h('span', '', text)), row);
    let done = false;
    for (const o of options) {
      const b = button(o.label, `reply-btn ${o.cls ?? ''}`);
      b.addEventListener('click', () => {
        if (done) return;
        done = true;
        row.remove();
        card.classList.add('resolved');
        resolve(o.value);
      });
      row.append(b);
    }
    // se nessuno reagisce, la situazione passa
    setTimeout(() => {
      if (done) return;
      done = true;
      row.remove();
      card.classList.add('faded');
      resolve(null);
    }, 25000);
    say(chat, card);
    sfxFlip();
  });
}

async function situationWhisper(t: TableState) {
  const pair = whisperPair(game, rng);
  if (!pair) return;
  const [a, b] = pair;
  // di cosa parlavano davvero: il sospetto di a (o, tra traditori, la prossima vittima)
  const truth = botSuspicionPick(game, a, rng);
  const v = await situationCard(t.chat, 'eye', `${tagName(a)} si avvicina a ${tagName(b)} e gli sussurra qualcosa all'orecchio.`, [
    { value: 'ask', label: 'Chiedete cosa si sono detti' },
    { value: 'skip', label: 'Lasciate perdere', cls: 'muted' },
  ]);
  if (v !== 'ask') return;
  const aSaid = whisperStory(game, a, b, truth, rng);
  const bSaid = whisperStory(game, b, a, truth, rng);
  say(t.chat, bubble(null, `→ ${a.name} e ${b.name}: di cosa parlavate?`, 'ask'));
  await typing(t.chat, a);
  say(t.chat, botSay(a, `Gli ho detto che non mi fido di ${nm(aSaid)}.`));
  await typing(t.chat, b);
  say(t.chat, botSay(b, aSaid === bSaid ? `Esatto, parlavamo di ${nm(bSaid)}.` : `Mi ha detto che sospetta di ${nm(bSaid)}.`));
  for (const c of whisperMismatch(game, a.id, b.id, aSaid, bSaid).slice(0, 1)) {
    await sleep(500);
    flagContradiction(t.chat, c);
    learnFromContradiction(game, { ...c, by: b.id });
  }
}

async function situationPact(t: TableState) {
  const hs = alive(game).filter((p) => !p.isBot);
  const bs = alive(game).filter((p) => p.isBot);
  if (!hs.length || !bs.length) return;
  const bot = pick(bs, rng);
  const human = pick(hs, rng);
  const v = await situationCard(t.chat, 'pact', `${tagName(bot)} propone a ${human.name}: «Io non voto te, tu non voti me. Affare fatto?»`, [
    { value: 'yes', label: `${human.name}: accetto` },
    { value: 'no', label: `${human.name}: rifiuto`, cls: 'muted' },
  ]);
  if (v === 'yes') {
    recordClaim(game, { kind: 'pact', round: game.round, by: bot.id, target: human.id });
    recordClaim(game, { kind: 'pact', round: game.round, by: human.id, target: bot.id });
    say(t.chat, bubble(human, 'Affare fatto.'));
    say(t.chat, bubble(null, `Patto tra ${bot.name} e ${human.name}: se uno dei due vota l'altro, il taccuino lo saprà.`, 'sys'));
  } else if (v === 'no') {
    say(t.chat, bubble(human, 'Niente patti.'));
    await typing(t.chat, bot);
    say(t.chat, botSay(bot, pick(['Come vuoi. Me lo ricorderò.', 'Peccato. Era un\'offerta onesta.', 'Allora guardati le spalle.'], rng)));
    reactToAccusation(game, human, bot, false);
  }
}

async function situationQuestion(t: TableState) {
  const hs = alive(game).filter((p) => !p.isBot);
  const bs = alive(game).filter((p) => p.isBot);
  if (!hs.length || !bs.length) return;
  const bot = pick(bs, rng);
  const human = pick(hs, rng);
  const v = await situationCard(t.chat, 'question', `${tagName(bot)} guarda ${human.name}: «E tu? Chi voti stasera?»`, [
    { value: 'answer', label: `${human.name}: rispondo` },
    { value: 'dodge', label: 'Non lo dico', cls: 'muted' },
  ]);
  if (v === 'answer') {
    const sh = openSheet(`${human.name} risponde`);
    const target = await sheetPick(sh, 'Stasera voto…', alive(game).filter((p) => p.id !== human.id));
    sh.close();
    if (!target) return;
    recordClaim(game, { kind: 'promise', round: game.round, by: human.id, target: target.id });
    say(t.chat, bubble(human, `Stasera voto ${target.name}.`));
    reactToAccusation(game, human, target, false);
    if (target.isBot) {
      await typing(t.chat, target);
      say(t.chat, botSay(target, botDefense(game, target, human, rng)));
    }
  } else if (v === 'dodge') {
    say(t.chat, bubble(human, 'Non lo dico.'));
    for (const b of bs) if (b.role === 'fedele') reactToAccusation(game, b, human, false);
    await typing(t.chat, bot);
    say(t.chat, botSay(bot, pick(['Chi non risponde ha qualcosa da nascondere.', 'Interessante. Molto interessante.'], rng)));
  }
}

async function situationTell(t: TableState) {
  const tl = tell(game, rng);
  if (!tl) return;
  const v = await situationCard(t.chat, 'mask', tl.text, [
    { value: 'call', label: 'Fateglielo notare' },
    { value: 'skip', label: 'Lasciate stare', cls: 'muted' },
  ]);
  if (v !== 'call') return;
  say(t.chat, bubble(null, `→ ${tl.who.name}: cos'era quello sguardo?`, 'ask'));
  await typing(t.chat, tl.who);
  const nervous = tl.who.role === 'traditore' && rng() < 0.5;
  say(t.chat, botSay(tl.who, nervous
    ? pick(['Niente! Cioè… niente. Perché?', 'Stavo solo… pensando. Basta guardarmi così.'], rng)
    : pick(['Ero distratto, tutto qui.', 'Leggete troppo nei gesti della gente.'], rng)));
  if (nervous) {
    say(t.chat, bubble(null, `${tl.who.name} sembra nervoso.`, 'sys'));
    for (const b of alive(game).filter((p) => p.isBot && p.role === 'fedele' && p.id !== tl.who.id)) reactToAccusation(game, b, tl.who, false);
  }
}

async function situationQuarrel(t: TableState) {
  const pair = quarrelPair(game, rng);
  if (!pair) return;
  const [a, b] = pair;
  await typing(t.chat, a);
  say(t.chat, botSay(a, `${b.name}, smettila di cambiare discorso!`));
  await typing(t.chat, b);
  say(t.chat, botSay(b, `Io? Sei tu che accusi tutti per non essere accusato, ${a.name}.`));
  const v = await situationCard(t.chat, 'swords', `${tagName(a)} e ${tagName(b)} stanno litigando. Da che parte state?`, [
    { value: 'a', label: `Con ${a.name}` },
    { value: 'b', label: `Con ${b.name}` },
    { value: 'out', label: 'Resto fuori', cls: 'muted' },
  ]);
  if (v !== 'a' && v !== 'b') return;
  const sh = openSheet('Chi prende posizione?');
  const by = await whoSpeaks(sh, 'si schiera');
  sh.close();
  if (!by) return;
  const side = v === 'a' ? a : b;
  const against = v === 'a' ? b : a;
  const r = record(game);
  r.defenses = [...(r.defenses ?? []), { by: by.id, target: side.id }];
  r.accusations = [...(r.accusations ?? []), { by: by.id, target: against.id, reason: '' }];
  flagContradiction(t.chat, recordClaim(game, { kind: 'defend', round: game.round, by: by.id, target: side.id }));
  flagContradiction(t.chat, recordClaim(game, { kind: 'accuse', round: game.round, by: by.id, target: against.id }));
  say(t.chat, bubble(by, `Sto con ${side.name}.`));
  reactToAccusation(game, by, against, false);
  await typing(t.chat, side);
  say(t.chat, botSay(side, pick([`Grazie, ${by.name}. Non lo dimentico.`, 'Finalmente qualcuno che ragiona.'], rng)));
}

/** Le situazioni arrivano durante la discussione, ognuna a suo tempo. */
async function runSituations(t: TableState, stopped: () => boolean, busy: () => boolean) {
  const kinds = shuffle([situationWhisper, situationPact, situationQuestion, situationTell, situationQuarrel], rng);
  const max = alive(game).filter((p) => p.isBot).length >= 2 ? 4 : 2;
  for (const fn of kinds.slice(0, max)) {
    await sleep(9000 + rng() * 9000);
    while (busy() && !stopped()) await sleep(500);
    if (stopped()) return;
    await fn(t);
  }
}

async function discussion() {
  const timer = h('div', 'timer');
  const plus = button('+1′', 'chip pick');
  const chat = h('div', 'chat');
  const go = button('Si vota');
  const t: TableState = {
    chat,
    questions: Math.min(8, alive(game).filter((p) => p.isBot).length + 3) + (game.event === 'banchetto' ? 4 : 0),
    accusations: new Map(),
    polls: 2,
    counters: () => undefined,
  };
  const qBtn = button('', 'tool');
  const aBtn = button('', 'tool');
  const pBtn = button('', 'tool');
  const dBtn = button('', 'tool');
  t.counters = () => {
    dBtn.replaceChildren(icon('shield', 'tool-ico'), h('span', '', 'Difendi'));
    qBtn.replaceChildren(icon('search', 'tool-ico'), h('span', '', 'Interroga'), h('small', '', String(t.questions)));
    aBtn.replaceChildren(icon('target', 'tool-ico'), h('span', '', 'Accusa'));
    pBtn.replaceChildren(icon('hand', 'tool-ico'), h('span', '', 'Sondaggio'), h('small', '', String(t.polls)));
  };
  t.counters();
  let busy = false;
  const guard = (fn: (t: TableState) => Promise<void>) => async () => {
    if (busy) return;
    busy = true;
    try {
      await fn(t);
    } finally {
      busy = false;
    }
  };
  qBtn.addEventListener('click', guard(doInterrogate));
  aBtn.addEventListener('click', guard(doAccuse));
  pBtn.addEventListener('click', guard(doPoll));
  dBtn.addEventListener('click', guard(doDefend));

  const scr = render(
    h('div', 'table-head', h('h1', '', 'Tavolo Rotondo'), discussionSeconds ? h('div', 'timer-box', timer, plus) : null),
    dayBrief(),
    chat,
    h('div', 'tool-row', qBtn, aBtn, dBtn, pBtn),
    go,
  );
  scr.classList.add('table');
  if (humans.filter((p) => p.alive).length > 1) {
    say(chat, bubble(null, 'Mettete il telefono al centro del tavolo: da qui in poi è tutto pubblico. Parlate a voce, e usate i pulsanti sotto per accusare, interrogare i bot e contare le mani.', 'sys'));
  }

  let left = discussionSeconds;
  plus.addEventListener('click', () => (left += 60));
  let stop = false;
  const tick = async () => {
    while (!stop && left > 0) {
      timer.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
      await sleep(1000);
      left--;
      if (left === 10) sfxHeart();
      timer.classList.toggle('urgent', left <= 10);
    }
    if (!stop && discussionSeconds) {
      timer.textContent = '0:00';
      sfxBell();
      say(chat, bubble(null, 'Il tempo è scaduto. Si vota!', 'sys'));
    }
  };
  void tick();
  void (async () => {
    for (const line of botChatter()) {
      await sleep(2600 + rng() * 3000);
      if (stop) return;
      // mentre qualcuno usa un pannello, i bot aspettano
      while (busy && !stop) await sleep(400);
      if (stop) return;
      await typing(chat, line.speaker, 600 + rng() * 900);
      if (stop) return;
      chatLine(t, line);
    }
  })();
  // situazioni: sussurri, patti, domande, gesti, liti
  void runSituations(t, () => stop, () => busy);
  await clicked(go);
  stop = true;
  document.querySelectorAll('.sheet-overlay').forEach((o) => o.remove());
}

function voteReq(v: Player, candidates: number[], title: string, chainLines: Line[] = []): Req {
  const sig = game.signal;
  const signalLine: Line[] = v.role === 'traditore' && sig && sig.round === game.round && candidates.includes(sig.target) && sig.target !== v.id
    ? [{ text: `Il segnale delle ombre: votate ${nm(sig.target)}.`, cls: 'story red', icon: 'moon' }]
    : [];
  return {
    t: 'pick', title, label: 'Scrivi un nome sulla lavagnetta:',
    options: candidates.filter((id) => id !== v.id).map((id) => ({ id, name: withStars(byId(game, id)) })),
    lines: [...signalLine, ...chainLines],
    dagger: v.item === 'pugnale',
  };
}

async function collectVotes(candidates: number[], voters: Player[], title: string): Promise<Ballot[]> {
  const ballots: Ballot[] = [];
  const chain = game.event === 'catena';
  const sofar = new Map<number, number>();
  setPhase('Si vota: chi bandire?');
  if (!chain) {
    // voto segreto: tutti i telefoni votano insieme
    for (const v of voters.filter((x) => x.isBot)) ballots.push(botBallot(game, v, candidates, rng));
    const got = await runTurns(voters.filter((x) => !x.isBot), 'Vota chi bandire.', (v, io) => io.ask<PickRes>(voteReq(v, candidates, title)));
    for (const v of voters.filter((x) => !x.isBot)) {
      const r = got.get(v.id)!;
      ballots.push({ voter: v.id, target: r.id, useDagger: r.dagger });
    }
    return ballots;
  }
  // voto a catena: uno alla volta, ognuno vede i voti già dati
  for (const v of shuffle(voters, rng)) {
    if (v.isBot) {
      const b = botBallot(game, v, candidates, rng, sofar);
      ballots.push(b);
      sofar.set(b.target, (sofar.get(b.target) ?? 0) + 1);
      continue;
    }
    const chainLines: Line[] = ballots.length
      ? [
        { text: `Voto a catena — finora: ${[...sofar.entries()].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${nm(t)} ${n}`).join(' · ')}`, cls: 'story' },
        { text: ballots.map((b) => `${nm(b.voter)} → ${nm(b.target)}`).join(', '), cls: 'hint' },
      ]
      : [];
    const r = await askOne<PickRes>(v, 'Vota chi bandire.', voteReq(v, candidates, title, chainLines));
    ballots.push({ voter: v.id, target: r.id, useDagger: r.dagger });
    sofar.set(r.id, (sofar.get(r.id) ?? 0) + 1);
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
      subtitle: weight === 2 ? 'voto doppio (pugnale)' : '',
    });
    slot.replaceChildren(f.el);
    who.textContent = `Voto ${i} di ${ballots.length}: ${byId(game, b.voter).name} mostra la lavagnetta…`;
    await sleep(550);
    f.flip();
    sfxHeart();
    drawTally(b.target);
    const tgt = byId(game, b.target);
    if (tgt.isBot && rng() < 0.4) {
      const r = h('p', 'bubble react', `${tgt.name}: «${pick(VOTE_REACTIONS, rng)}»`);
      slot.append(r);
    }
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
  // chi aveva detto «mi fido» e poi ha votato proprio quella persona
  const broken = [...checkVotesAgainstTrust(game, ballots), ...checkPromises(game, ballots)];
  if (broken.length) {
    for (const c of broken) learnFromContradiction(game, c);
    const ok = button('Continua');
    render(heading('Parole e voti non tornano', 'Il taccuino ricorda tutto'),
      h('div', 'contra-list', ...broken.map((c) => h('p', 'contra-item', c.text + '.'))),
      h('p', 'hint', 'Cambiare idea si può… ma il tavolo se ne ricorderà.'), ok);
    shake('soft');
    sfxHeart();
    await clicked(ok);
  }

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

  const repBefore = new Map(game.players.map((p) => [p.id, reputation(game, p.id).score]));
  const out = banish(game, leaders[0]);
  learnFromVote(game, allBallots, out);
  await lastWords(out, 'bandito');
  const card = makeFlipCard(out.role, { subtitle: out.role === 'traditore' ? 'Bandito dal castello' : 'Bandito per errore' });
  const tap = h('p', 'hint', out.isBot ? '' : `${out.name}, tocca la carta e rivela chi sei.`);
  const msg = h('div', 'result');
  render(heading(`${out.name} è bandito`, 'Il tavolo ha deciso.'), card.el, tap, msg);
  if (out.isBot) await sleep(1200);
  else await clicked(card.el);
  card.flip();
  sfxBell(out.role === 'traditore');
  setTimeout(() => {
    shake(out.role === 'traditore' ? 'hard' : 'soft');
    flash(out.role === 'traditore' ? 'rgba(200,30,30,0.35)' : 'rgba(240,220,170,0.25)', 800);
  }, 330);
  tap.remove();
  await sleep(700);
  msg.append(h('p', `big ${out.role === 'traditore' ? 'red' : ''}`,
    out.role === 'traditore' ? 'Era un Traditore!' : 'Era un Fedele.'));
  // chi ci aveva visto giusto guadagna credibilità, chi ha sbagliato la perde
  const changes = alive(game)
    .map((p) => ({ p, d: reputation(game, p.id).score - (repBefore.get(p.id) ?? 0) }))
    .filter((x) => Math.abs(x.d) >= 0.5)
    .sort((a, b) => b.d - a.d);
  if (changes.length) {
    await sleep(500);
    msg.append(
      h('p', 'hint', out.role === 'traditore' ? 'Ci avevano visto giusto: la loro credibilità sale.' : 'Hanno puntato il dito sulla persona sbagliata.'),
      h('div', 'merit', ...changes.map(({ p, d }) => h('span', `chip ${d > 0 ? 'up' : 'down'}`,
        `${p.name} ${d > 0 ? '+' : ''}${Math.round(d * 10) / 10}${stars(game, p.id) ? ' ' + stars(game, p.id) : ''}`))),
    );
    if (changes.some((c) => c.d > 0) && out.role === 'traditore') {
      sfxCoin();
      requestAnimationFrame(() => msg.querySelectorAll('.chip.up').forEach((el) => burstAt(el, { colors: ['#a8e0b4', '#f2d48a'], count: 14, speed: 3 })));
    }
    refit();
  }
  const next = button('Continua');
  act(next);
  await clicked(next);
  return out;
}

/**
 * Ultime parole: chi esce (bandito o ucciso) lascia un nome al tavolo.
 * Il ruolo del bandito si scopre subito dopo: così si capisce quanto fidarsi.
 */
async function lastWords(who: Player, kind: 'bandito' | 'ucciso') {
  let target: number | null;
  let line: string;
  if (who.isBot) {
    target = kind === 'bandito' ? botLastWordsTarget(game, who, rng) : diaryTarget(game, who, rng);
    if (target === null) return;
    const ev = evidence(game, target);
    line = kind === 'bandito'
      ? pick(LAST_WORDS_BOT, rng).replace('{t}', nm(target)).replace('{e}', ev.length ? `${nm(target)} ${pick(ev, rng)}.` : '')
      : pick(DIARY_LINES, rng).replace('{t}', nm(target));
    const go = button('Continua');
    render(
      heading(kind === 'bandito' ? 'Le ultime parole' : 'Il diario', who.name),
      makeCard(kind === 'bandito' ? 'bot' : 'morte', { title: who.name.toUpperCase(), subtitle: kind === 'bandito' ? 'parla per l\'ultima volta' : 'ha lasciato un diario' }),
      h('p', 'bubble big-bubble', kind === 'bandito' ? `«${line.trim()}»` : line),
      h('p', 'hint', kind === 'bandito' ? 'Tra poco scoprirete se diceva la verità.' : 'Le vittime sono sempre Fedeli. Ma avevano ragione?'),
      go,
    );
    sfxFlip();
    await clicked(go);
  } else {
    const others = alive(game).filter((p) => p.id !== who.id);
    const ch = choosePlayer(others, kind === 'bandito' ? 'Chi deve essere il prossimo?' : 'Chi sospettavi?');
    const skip = button('Non dico niente', 'btn ghost');
    render(
      heading(kind === 'bandito' ? 'Le ultime parole' : 'Un ultimo sospetto', who.name),
      h('p', 'story', kind === 'bandito'
        ? `${who.name}, prima di rivelare chi sei, lascia un nome al tavolo. Ad alta voce.`
        : `${who.name}, i Traditori ti hanno ucciso. Lascia un nome: chi sospettavi?`),
      ch.el,
      skip,
    );
    target = await Promise.race([ch.done, clicked(skip).then(() => null)]);
    if (target === null) return;
  }
  addLastWords(game, who.id, target, kind);
  learnFromLastWords(game, who, target);
}

// ---------- NOTTE ----------

async function nightPhase(): Promise<{ morning: MorningResult; suspicions: Record<number, number> }> {
  bg.setNight(true);
  const mode = nightMode(game);
  const go = button('Buonanotte');
  render(
    heading('Cala la notte', mode === 'tregua' ? 'Luna piena: stanotte nessuno morirà.' : mode === 'reclutamento' ? 'Stanotte le ombre cercano un nuovo alleato.' : 'Ognuno torna nella propria stanza.'),
    h('p', 'story', room
      ? 'Ognuno guarda il proprio telefono. Chi gioca da questo schermo lo prende a turno.'
      : 'Tutti, uno alla volta, prenderanno il telefono: così nessuno capisce chi è un Traditore.'),
    go,
  );
  await clicked(go);
  setPhase('È notte: guarda il tuo telefono');

  const suspicions: Record<number, number> = {};
  const picks: Record<number, number> = {};
  let shadowMethod: string | null = null;
  let shadow: Shadow | null = null;
  let thief: number | null = null;
  let signalTarget: number | null = null;
  for (const p of alive(game).filter((x) => x.isBot)) {
    suspicions[p.id] = botSuspicionPick(game, p, rng);
    if (p.item === 'lanterna') {
      botLantern(game, p, rng);
      p.item = null;
    }
    if (p.role === 'traditore' && mode !== 'tregua') picks[p.id] = botMurderPick(game, p, rng);
  }
  const opts = (list: Player[]) => list.map((x) => ({ id: x.id, name: withStars(x) }));
  const ITEM_LINE: Record<string, Line> = {
    scudo: { text: 'Hai uno Scudo: se stanotte ti colpiscono, sopravvivi.' },
    lanterna: { text: 'Hai una Lanterna: tra poco potrai illuminare due persone.' },
    pugnale: { text: 'Hai un Pugnale: al prossimo Tavolo il tuo voto può valere doppio.' },
  };

  await runTurns(alive(game).filter((x) => !x.isBot), 'È notte. Prendi il telefono.', async (p, io) => {
    const others = alive(game).filter((x) => x.id !== p.id);
    const s = await io.ask<PickRes>({
      t: 'pick', title: 'Notte', label: 'Di chi sospetti? (anonimo, domattina si saprà il più sussurrato)',
      options: opts(others),
      cards: p.item ? [{ kind: p.item }] : [],
      lines: p.item ? [ITEM_LINE[p.item]] : [],
    });
    suspicions[p.id] = s.id;

    if (p.item === 'lanterna' && others.length >= 2) {
      const a = await io.ask<PickRes>({ t: 'pick', title: 'La Lanterna', label: 'Illumina la prima persona:', options: opts(others), cards: [{ kind: 'lanterna' }] });
      const b = await io.ask<PickRes>({ t: 'pick', title: 'La Lanterna', label: `Prima: ${nm(a.id)}. Ora la seconda:`, options: opts(others.filter((x) => x.id !== a.id)), cards: [{ kind: 'lanterna' }] });
      p.item = null;
      const hit = lanternCheck(game, a.id, b.id);
      await io.ask({
        t: 'reveal', title: 'La luce rivela…',
        card: { kind: hit ? 'traditore' : 'fedele', title: hit ? 'OMBRA' : 'LUCE', sub: `${nm(a.id)} e ${nm(b.id)}` },
        lines: [
          { text: hit ? `Tra ${nm(a.id)} e ${nm(b.id)} c'è almeno un Traditore. Non sai chi dei due.` : `${nm(a.id)} e ${nm(b.id)} sono entrambi Fedeli.`, cls: hit ? 'story red' : 'story' },
          { text: 'Questa informazione è solo tua. Usala bene, oppure bluffa.', cls: 'hint' },
        ],
      });
    }

    if (p.role === 'traditore') {
      const mates = aliveTraitors(game).filter((t) => t.id !== p.id);
      const covo: CardSpec = { kind: 'traditore', sub: mates.length ? `con ${mates.map((m) => m.name).join(', ')}` : 'da solo' };
      if (mode === 'tregua') {
        await io.ask({ t: 'reveal', title: 'Il covo dei Traditori', card: { kind: 'traditore' }, lines: [{ text: 'La luna è troppo chiara: stanotte niente omicidi né azioni d\'ombra. Potete solo lasciare il segnale per il voto.' }] });
      } else {
        // 1. come colpire
        let how = 'kill';
        if (mode === 'omicidio') {
          how = await io.ask<string>({
            t: 'choice', title: 'Il covo dei Traditori', card: covo,
            lines: [{ text: 'Come colpite stanotte?' }],
            options: [
              { value: 'kill', icon: 'dagger', label: 'Omicidio — muore stanotte (lo Scudo può salvarlo)' },
              { value: 'poison', icon: 'flask', label: 'Veleno — muore domattina, lo Scudo non basta… ma tutti capiranno che era Fedele' },
            ],
          });
        }
        // 2. chi
        const r = await io.ask<PickRes>({
          t: 'pick', title: 'Il covo dei Traditori',
          label: mode === 'reclutamento' ? 'Chi vuoi reclutare con la lettera?' : how === 'poison' ? 'Chi avvelenate?' : 'Chi uccidete stanotte?',
          options: opts(alive(game).filter((x) => x.role === 'fedele')),
          cards: [covo],
          lines: mates.some((m) => m.isBot) ? [{ text: 'I compagni bot sceglieranno da soli: decide la maggioranza, poi la sorte.', cls: 'hint' }] : [],
        });
        picks[p.id] = r.id;
        if (shadowMethod === null) shadowMethod = how;
        // 3. l'azione d'ombra
        const sh = await io.ask<string>({
          t: 'choice', title: 'Azione d\'ombra', card: covo,
          lines: [{ text: 'Una sola per notte, per tutta la squadra.' }],
          options: [
            { value: 'frame', icon: 'candle', label: 'Incastra qualcuno — domattina si troverà un indizio falso su di lui' },
            { value: 'steal', icon: 'key', label: 'Ruba un oggetto — Scudo e Lanterna si distruggono, il Pugnale passa a te' },
            { value: 'none', label: 'Niente stanotte', cls: 'ghost' },
          ],
        });
        if (sh !== 'none') {
          const victim = await io.ask<PickRes>({
            t: 'pick', title: sh === 'frame' ? 'Chi incastrate?' : 'A chi rubate?',
            label: sh === 'frame' ? 'L\'indizio falso punterà su:' : 'Entrate nella stanza di:',
            options: opts(others.filter((x) => sh === 'steal' ? x.role === 'fedele' : true)),
          });
          if (!shadow || shadow.kind === 'none') {
            shadow = sh === 'frame' ? { kind: 'frame', target: victim.id } : { kind: 'steal', target: victim.id };
            thief = p.id;
          }
        }
      }
      // 4. il segnale per il voto
      const sig = await io.ask<string>({
        t: 'choice', title: 'Il segnale delle ombre',
        lines: [{ text: 'Domani al Tavolo, chi devono votare i Traditori? Solo i compagni lo vedranno.' }],
        options: [
          ...alive(game).filter((x) => x.role === 'fedele').map((x) => ({ value: String(x.id), label: withStars(x) })),
          { value: 'none', label: 'Nessun segnale', cls: 'ghost' },
        ],
      });
      if (sig !== 'none' && signalTarget === null) signalTarget = Number(sig);
    } else {
      // i Fedeli intanto possono vegliare: a volte si sente qualcosa
      const v = await io.ask<string>({
        t: 'choice', title: 'Notte',
        lines: [{ text: 'Dormi o resti sveglio ad ascoltare i corridoi?' }],
        options: [{ value: 'dormi', label: 'Dormo', icon: 'sleep' }, { value: 'veglia', label: 'Veglio', icon: 'candle' }],
      });
      if (v === 'veglia') {
        const heard = rng() < 0.35 ? glimpse(p) : null;
        await io.ask({
          t: 'reveal', title: 'Nel buio',
          lines: heard
            ? [{ text: heard }, { text: 'Potrebbe non voler dire niente. Oppure tutto.', cls: 'hint' }]
            : [{ text: 'Silenzio. Solo il vento tra le torri.' }],
        });
      }
    }
  });

  // i Traditori bot decidono quello che gli umani non hanno deciso
  const traitorBots = aliveTraitors(game).filter((x) => x.isBot);
  if (traitorBots.length) {
    if (shadowMethod === null && mode === 'omicidio') shadowMethod = botWantsPoison(rng) ? 'poison' : 'kill';
    if (!shadow && mode !== 'tregua') {
      shadow = botShadow(game, rng);
      thief = traitorBots[0].id;
    }
    if (signalTarget === null) signalTarget = likelyScapegoat(game, rng);
  }

  // la notte si risolve: prima il veleno di ieri, poi le scelte di stanotte
  const poisonDeath = poisonTick(game);
  const target = traitorsTarget(picks, rng);
  let morning: MorningResult;
  if (mode === 'reclutamento' && target !== null) {
    morning = await letterPhase(target);
  } else if (mode !== 'tregua' && shadowMethod === 'poison' && target !== null) {
    morning = resolveMurder(game, null);
    morning.poisoned = poisonPlayer(game, target);
  } else {
    morning = resolveMurder(game, mode === 'tregua' ? null : target);
  }
  morning.poisonDeath = poisonDeath;
  if (mode !== 'tregua' && shadow) morning.theft = applyShadow(game, shadow, thief, rng).theft ?? null;
  castleClue(game, rng);
  morning.clues = record(game).clues ?? [];
  game.signal = signalTarget === null ? null : { round: game.round + 1, target: signalTarget };
  return { morning, suspicions };
}

/** Chi veglia a volte sente passi: più spesso vicino a un Traditore, ma non sempre. */
function glimpse(p: Player): string {
  const traitors = aliveTraitors(game).filter((x) => x.id !== p.id);
  const others = alive(game).filter((x) => x.id !== p.id);
  const pool = traitors.length && rng() < 0.6 ? traitors : others;
  const t = pick(pool, rng);
  return pick([
    `Hai sentito passi leggeri davanti alla stanza di ${t.name}, verso le tre.`,
    `Hai visto una candela accesa nella stanza di ${t.name}, a notte fonda.`,
    `Qualcuno sussurrava nel corridoio. Una voce ti è sembrata quella di ${t.name}.`,
  ], rng);
}

async function letterPhase(target: number) {
  const t = byId(game, target);
  let accepted = false;
  if (t.isBot) {
    accepted = botAcceptsRecruit(rng);
  } else {
    // passando il telefono, tutti "controllano la posta" per non far capire chi ha ricevuto la lettera;
    // con i telefoni personali basta chiedere a chi l'ha ricevuta
    const checkers = alive(game).filter((x) => !x.isBot && (x.id === target || !isRemote(x)));
    const mates = aliveTraitors(game).map((m) => m.name).join(', ');
    await runTurns(checkers, 'Controlla sotto la porta.', async (p, io) => {
      if (p.id !== target) {
        await io.ask({ t: 'reveal', title: 'Sotto la porta', card: { kind: 'vuoto', title: 'NIENTE', sub: 'nessuna lettera per te' }, lines: [] });
        return;
      }
      const v = await io.ask<string>({
        t: 'choice', title: 'Una lettera sigillata',
        card: { kind: 'lettera', sub: 'per te', flip: true },
        lines: [{ text: '«Unisciti a noi e diventa un Traditore. Se rifiuti, stanotte non vedrai l\'alba.»' }],
        options: [{ value: 'si', label: 'Accetto il mantello', cls: 'red' }, { value: 'no', label: 'Rifiuto', cls: 'ghost' }],
      });
      accepted = v === 'si';
      if (accepted) await io.ask({ t: 'reveal', title: 'Benvenuto nelle ombre', card: { kind: 'traditore' }, lines: [{ text: `I tuoi compagni: ${mates}.`, cls: 'story red' }] });
    });
  }
  return resolveRecruit(game, target, accepted);
}

async function morningPhase(m: MorningResult, suspicions: Record<number, number>) {
  bg.setNight(false);
  const whispers = game.event === 'nebbia' ? { ids: [] as number[], votes: 0 } : topSuspects(suspicions);
  if (whispers.ids.length === 1) record(game).whispers = whispers.ids;
  learnFromWhispers(game, whispers.ids);
  if (m.murdered !== null) learnFromMurder(game, m.murdered);
  if (m.poisonDeath) learnFromMurder(game, m.poisonDeath);
  if (m.poisoned) learnFromPoison(game, m.poisoned);
  for (const c of m.clues ?? []) learnFromClue(game, c.target);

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
    flash('rgba(0,0,0,0.55)', 900);
    text.append(h('p', 'story', m.refused ? 'Una lettera è stata rifiutata. Il prezzo è stato pagato.' : pick(MURDER_LINES, rng)));
  } else if (m.shielded) {
    cardSlot.append(makeCard('scudo'));
    sfxBell();
    text.append(h('p', 'story', pick(SHIELD_LINES, rng)));
  } else if (m.recruited !== null) {
    cardSlot.append(makeCard('lettera', { subtitle: 'accettata' }));
    sfxBell(true);
    text.append(h('p', 'story', 'Nessuno è morto stanotte. Ma una lettera è stata accettata: i Traditori sono di nuovo di più.'));
  } else if (m.poisoned) {
    text.append(h('p', 'story', 'Nessuno è morto stanotte…'));
  } else if (game.event === 'luna') {
    text.append(h('p', 'story', 'La luna piena ha vegliato su tutti. Nessuno manca a colazione.'));
  } else if (!m.poisonDeath) {
    text.append(h('p', 'story', 'Nessuno manca a colazione. Strano.'));
  }
  // il veleno di ieri
  if (m.poisonDeath) {
    await sleep(500);
    const v = byId(game, m.poisonDeath);
    const c = makeFlipCard('morte', { title: v.name, subtitle: 'il veleno ha fatto effetto' });
    cardSlot.append(c.el);
    await sleep(300);
    c.flip();
    sfxBell(true);
    text.append(h('p', 'story red', `Il veleno ha fatto effetto: ${v.name} non si è più svegliato.`));
  }
  // il veleno di stanotte: la vittima vive un ultimo giorno
  if (m.poisoned) {
    await sleep(500);
    const v = byId(game, m.poisoned);
    cardSlot.append(makeCard('morte', { title: v.name, subtitle: 'avvelenato' }));
    flash('rgba(60,140,60,0.25)', 800);
    shake('soft');
    text.append(
      h('p', 'story red', icon('flask'), ` ${v.name} si sente male: è stato avvelenato. Morirà domattina, e nessuno Scudo può salvarlo.`),
      h('p', 'hint', `I Traditori avvelenano solo i Fedeli: ${v.name} è sicuramente Fedele. Ascoltatelo bene, oggi.`),
    );
  }
  // furto
  if (m.theft) {
    const v = byId(game, m.theft.victim);
    text.append(h('p', 'story', icon('key'), m.theft.item
      ? ` Qualcuno è entrato nella stanza di ${v.name} e le ha rubato qualcosa.`
      : ` La stanza di ${v.name} è stata messa a soqquadro… ma non c'era niente da rubare.`));
  }
  // indizi: veri o piazzati dai Traditori, non si sa
  for (const c of m.clues ?? []) {
    await sleep(400);
    const el = h('div', 'clue', icon('search', 'clue-ico'), h('span', '', c.text));
    text.append(el);
    burstAt(el, { colors: ['#f2d48a', '#fff3c4'], count: 14, speed: 2.5 });
    sfxFlip();
  }
  if (m.clues?.length) text.append(h('p', 'hint', 'Gli indizi possono essere veri… o piazzati dai Traditori.'));
  refit();
  if (game.event === 'nebbia') text.append(h('p', 'hint', 'La nebbia ha coperto ogni sussurro.'));
  if (whispers.ids.length === 1) {
    text.append(h('p', 'hint', WHISPER_LINE), h('p', 'big', byId(game, whispers.ids[0]).name));
  }
  const next = button('Continua');
  act(next);
  await clicked(next);
  if (m.murdered !== null) await lastWords(byId(game, m.murdered), 'ucciso');
  if (m.poisonDeath) await lastWords(byId(game, m.poisonDeath), 'ucciso');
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
  const votes: boolean[] = alive(game).filter((p) => p.isBot).map((p) => botEndVote(game, p, rng));
  setPhase('Il fuoco finale: decidi sul telefono');
  const got = await runTurns(alive(game).filter((p) => !p.isBot), 'Il fuoco finale.', (_p, io) => io.ask<string>({
    t: 'choice', title: 'Il fuoco finale', lines: [{ text: 'Credi che tra voi non ci siano più Traditori?' }],
    options: [{ value: 'end', label: 'Basta: chiudiamo qui' }, { value: 'more', label: 'Bandiamo ancora', cls: 'ghost' }],
  }));
  for (const v of got.values()) votes.push(v === 'end');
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
  if (winner === 'fedeli') coinRain(80);
  else flash('rgba(160,20,20,0.35)', 1200);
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

interface SavedRoom {
  code: string;
  kind: NetKind;
  members: { token: string; name: string; seat: number | null }[];
}

interface Save {
  v: 1;
  game: Game;
  phase: Phase;
  discussionSeconds: number;
  savedAt: number;
  room?: SavedRoom;
}

const SAVE_KEY = 'tavolo.save';

function saveGame(phase: Phase) {
  try {
    const data: Save = {
      v: 1, game, phase, discussionSeconds, savedAt: Date.now(),
      room: room ? { code: room.code, kind: room.kind, members: room.members.map((m) => ({ token: m.token, name: m.name, seat: m.seat })) } : undefined,
    };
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
      save.room ? h('p', 'hint', `Stanza ${save.room.code}: i telefoni si ricollegano da soli.`) : null,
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

// ---------- STANZA ONLINE ----------

/** Apre la stanza (riprovando se il codice è ancora occupato da una sessione precedente). */
async function openRoom(code: string, kind: NetKind, keepCode: boolean): Promise<Room | null> {
  render(heading('Apro la stanza…', keepCode ? `Codice ${code}` : ''), h('p', 'hint', 'Un attimo: preparo il collegamento con i telefoni.'));
  for (let attempt = 0; attempt < 6; attempt++) {
    const r = new Room(code, kind);
    r.stateFor = clientState;
    try {
      await r.open();
      return r;
    } catch (e) {
      r.close();
      const taken = String((e as { type?: string })?.type ?? e).includes('unavailable-id');
      if (taken && !keepCode) code = newRoomCode();
      else if (!taken && attempt >= 1) break;
      await sleep(2500);
    }
  }
  const ok = button('Gioca su questo telefono');
  render(
    heading('Stanza non disponibile', 'Niente collegamento con i telefoni'),
    h('p', 'story', 'Non riesco a raggiungere il servizio che mette in contatto i telefoni. Controlla la connessione a internet.'),
    h('p', 'hint', 'Intanto puoi giocare passandovi questo telefono.'),
    ok,
  );
  await clicked(ok);
  return null;
}

type MenuChoice = 'local' | 'host' | 'join';

async function mainMenu(): Promise<MenuChoice> {
  const local = button('Passa e gioca', 'btn');
  const host = button('Crea una stanza', 'btn');
  const join = button('Entra in una stanza', 'btn ghost');
  const rules = button('Come si gioca', 'btn small ghost');
  rules.addEventListener('click', showRules);
  render(
    h('div', 'title-card', makeCard('retro')),
    heading('Il Tavolo Rotondo', 'Fedeli contro Traditori'),
    h('div', 'menu-cards',
      h('div', 'panel', h('h2', '', icon('phone'), ' Ognuno col suo telefono'), h('p', 'hint', 'Questo schermo va al centro del tavolo; gli amici entrano con il loro telefono da QR o codice. Le scelte segrete si fanno in contemporanea.')),
      h('div', 'panel', h('h2', '', icon('rotate'), ' Un solo telefono'), h('p', 'hint', 'Vi passate questo telefono per le scelte segrete. Funziona anche senza internet, anche da soli contro i bot.')),
    ),
    rules,
    host,
    local,
    join,
  );
  return Promise.race([
    clicked(local).then(() => 'local' as const),
    clicked(host).then(() => 'host' as const),
    clicked(join).then(() => 'join' as const),
  ]);
}

/** A fine partita la stanza resta aperta: i telefoni tornano in sala d'attesa. */
function roomToLobby() {
  if (!room) return;
  room.started = false;
  for (const m of room.members) m.seat = null;
  room.pushAll();
}

// ---------- CICLO DI GIOCO ----------

async function playOnce() {
  bg.setNight(false);
  const nbBtn = document.getElementById('notebook')!;
  nbBtn.hidden = true;
  phaseMsg = '';

  let phase: Phase = { k: 'roles' };
  const saved = loadGame();
  if (saved && (await askResume(saved))) {
    game = saved.game;
    discussionSeconds = saved.discussionSeconds;
    phase = saved.phase;
    if (saved.room && !room) {
      room = await openRoom(saved.room.code, saved.room.kind, true);
      if (room) {
        room.members = saved.room.members.map((m) => ({ ...m, link: null, lastSeen: 0 }));
        room.started = true;
      } else for (const p of game.players) p.remote = false; // senza rete si continua passandosi il telefono
    }
    startDrone();
  } else {
    clearSave();
    game = undefined as unknown as Game;
    if (!room) {
      const choice = await mainMenu();
      if (choice === 'join') {
        await runClient(netKindFromUrl(), '');
        return new Promise<void>(() => undefined); // da qui in poi questo dispositivo è un telefono-giocatore
      }
      if (choice === 'host') room = await openRoom(newRoomCode(), netKindFromUrl(), false);
    }
    game = await setup();
  }
  nbBtn.hidden = false;
  humans = game.players.filter((p) => !p.isBot);
  room?.pushAll();

  const PHASE_MSG: Record<Phase['k'], string> = {
    roles: 'Guarda il tuo ruolo',
    mission: 'Missione: guardate lo schermo del tavolo',
    table: 'Tavolo Rotondo: parlate, accusate, difendetevi',
    fire: 'Il fuoco finale',
    night: 'È notte',
    morning: 'Colazione: chi manca?',
    end: 'Fine',
  };

  for (;;) {
    if (phase.k === 'end') {
      clearSave();
      nbBtn.hidden = true;
      phaseMsg = phase.winner === 'traditori' ? 'I Traditori vincono' : 'I Fedeli vincono';
      overMsg = phaseMsg;
      scheduleSync();
      await endScreen(phase.winner);
      overMsg = null;
      roomToLobby();
      return;
    }
    saveGame(phase);
    bg.setNight(phase.k === 'night');
    setPhase(PHASE_MSG[phase.k]);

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
        if (!isFinal(game)) {
          await eventPhase();
          if (game.event !== 'banchetto') await missionPhase();
        } else game.event = undefined;
        phase = { k: 'table' };
        break;
      }
      case 'table': {
        setPhase(PHASE_MSG.table);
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
        setPhase(PHASE_MSG.morning);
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
  const upd = () => mute.replaceChildren(icon(isMuted() ? 'mute' : 'sound'));
  document.getElementById('notebook')!.replaceChildren(icon('scroll'));
  mute.addEventListener('click', () => {
    setMuted(!isMuted());
    if (!isMuted()) startDrone();
    upd();
  });
  upd();
  document.getElementById('notebook')!.addEventListener('click', openNotebook);
  installCardFx();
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
const joinCode = new URLSearchParams(location.search).get('join');
if (joinCode) {
  // arrivati dal QR: questo dispositivo è il telefono di un giocatore
  void runClient(netKindFromUrl(), joinCode);
} else {
  (async () => {
    for (;;) await playOnce();
  })();
}

