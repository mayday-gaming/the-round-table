// Stanza online: lo schermo del tavolo (host) tiene la partita, ogni telefono
// (client) mostra solo le scelte segrete del suo giocatore.
//
// Trasporti:
// - PeerJS (WebRTC): telefoni e host si parlano direttamente, nessun server di gioco.
// - BroadcastChannel ("?net=local"): schede dello stesso browser, per i test.
import type { Req } from './requests';

// ---------- protocollo ----------

/** Stato che ogni telefono riceve: pubblico + solo i segreti di quel giocatore. */
export interface ClientState {
  phase: string;
  day: number;
  pot: number;
  alive: string[];
  name: string;
  role?: 'fedele' | 'traditore';
  mates?: string[];
  item?: string | null;
  out?: string | null;
  over?: string | null;
}

export type ToHost =
  | { k: 'hello'; name: string; token: string }
  | { k: 'res'; rid: number; value: unknown }
  | { k: 'ping' };

export type ToClient =
  | { k: 'welcome'; seat: number | null; lobby: string[]; started: boolean }
  | { k: 'reject'; reason: string }
  | { k: 'req'; rid: number; req: Req }
  | { k: 'cancel'; rid: number }
  | { k: 'state'; s: ClientState }
  | { k: 'pong' };

// ---------- trasporti ----------

export interface Link {
  send(msg: unknown): void;
  onData(cb: (msg: unknown) => void): void;
  onClose(cb: () => void): void;
  close(): void;
}

export interface HostTransport {
  ready: Promise<void>;
  onConnection(cb: (link: Link) => void): void;
  close(): void;
}

export type NetKind = 'peer' | 'local';

const PEER_PREFIX = 'mayday-trt-';

/** Codice stanza: 4 lettere facili da leggere ad alta voce. */
export function newRoomCode(): string {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  return Array.from({ length: 4 }, () => A[Math.floor(Math.random() * A.length)]).join('');
}

// --- BroadcastChannel ---

function localHost(code: string): HostTransport {
  const ch = new BroadcastChannel(`trt-${code}`);
  const links = new Map<string, { data: (m: unknown) => void; close: () => void }>();
  let onConn: (l: Link) => void = () => undefined;
  ch.onmessage = (e) => {
    const { from, to, data, type } = e.data ?? {};
    if (to !== 'host') return;
    if (type === 'open') {
      let dataCb: (m: unknown) => void = () => undefined;
      let closeCb: () => void = () => undefined;
      links.set(from, { data: (m) => dataCb(m), close: () => closeCb() });
      onConn({
        send: (msg) => ch.postMessage({ from: 'host', to: from, data: msg }),
        onData: (cb) => (dataCb = cb),
        onClose: (cb) => (closeCb = cb),
        close: () => ch.postMessage({ from: 'host', to: from, type: 'close' }),
      });
      ch.postMessage({ from: 'host', to: from, type: 'opened' });
    } else if (type === 'close') {
      links.get(from)?.close();
      links.delete(from);
    } else {
      links.get(from)?.data(data);
    }
  };
  return { ready: Promise.resolve(), onConnection: (cb) => (onConn = cb), close: () => ch.close() };
}

function localConnect(code: string): Promise<Link> {
  return new Promise((resolve, reject) => {
    const ch = new BroadcastChannel(`trt-${code}`);
    const me = Math.random().toString(36).slice(2);
    let dataCb: (m: unknown) => void = () => undefined;
    let closeCb: () => void = () => undefined;
    const t = setTimeout(() => reject(new Error('stanza non trovata')), 4000);
    ch.onmessage = (e) => {
      const { from, to, data, type } = e.data ?? {};
      if (from !== 'host' || to !== me) return;
      if (type === 'opened') {
        clearTimeout(t);
        resolve({
          send: (msg) => ch.postMessage({ from: me, to: 'host', data: msg }),
          onData: (cb) => (dataCb = cb),
          onClose: (cb) => (closeCb = cb),
          close: () => {
            ch.postMessage({ from: me, to: 'host', type: 'close' });
            ch.close();
          },
        });
      } else if (type === 'close') closeCb();
      else dataCb(data);
    };
    ch.postMessage({ from: me, to: 'host', type: 'open' });
  });
}

// --- PeerJS (caricato solo quando serve) ---

async function peerHost(code: string): Promise<HostTransport> {
  const { Peer } = await import('peerjs');
  const peer = new Peer(PEER_PREFIX + code, { debug: 0 });
  let onConn: (l: Link) => void = () => undefined;
  const ready = new Promise<void>((res, rej) => {
    peer.on('open', () => res());
    peer.on('error', (e) => rej(e));
  });
  peer.on('connection', (conn) => {
    let dataCb: (m: unknown) => void = () => undefined;
    let closeCb: () => void = () => undefined;
    conn.on('data', (d) => dataCb(d));
    conn.on('close', () => closeCb());
    conn.on('error', () => closeCb());
    conn.on('open', () =>
      onConn({
        send: (m) => conn.open && conn.send(m),
        onData: (cb) => (dataCb = cb),
        onClose: (cb) => (closeCb = cb),
        close: () => conn.close(),
      }));
  });
  // se il server di segnalazione cade (telefono in standby), ci si riaggancia
  peer.on('disconnected', () => setTimeout(() => !peer.destroyed && peer.reconnect(), 1000));
  return { ready, onConnection: (cb) => (onConn = cb), close: () => peer.destroy() };
}

async function peerConnect(code: string): Promise<Link> {
  const { Peer } = await import('peerjs');
  const peer = new Peer({ debug: 0 });
  await new Promise<void>((res, rej) => {
    peer.on('open', () => res());
    peer.on('error', (e) => rej(e));
  });
  return new Promise((resolve, reject) => {
    const conn = peer.connect(PEER_PREFIX + code, { reliable: true });
    let dataCb: (m: unknown) => void = () => undefined;
    let closeCb: () => void = () => undefined;
    const t = setTimeout(() => {
      peer.destroy();
      reject(new Error('stanza non trovata'));
    }, 9000);
    peer.on('error', (e) => {
      clearTimeout(t);
      peer.destroy();
      reject(e);
    });
    conn.on('open', () => {
      clearTimeout(t);
      resolve({
        send: (m) => conn.open && conn.send(m),
        onData: (cb) => (dataCb = cb),
        onClose: (cb) => (closeCb = cb),
        close: () => peer.destroy(),
      });
    });
    conn.on('data', (d) => dataCb(d));
    conn.on('close', () => closeCb());
  });
}

export function hostTransport(kind: NetKind, code: string): Promise<HostTransport> {
  return kind === 'local' ? Promise.resolve(localHost(code)) : peerHost(code);
}

export function connectTo(kind: NetKind, code: string): Promise<Link> {
  return kind === 'local' ? localConnect(code) : peerConnect(code);
}

export function netKindFromUrl(): NetKind {
  return new URLSearchParams(location.search).get('net') === 'local' ? 'local' : 'peer';
}

// ---------- host: la stanza ----------

export interface Member {
  token: string;
  name: string;
  seat: number | null;
  link: Link | null;
  lastSeen: number;
}

export interface Ask<T> {
  promise: Promise<T>;
  cancel: () => void;
}

/**
 * Stanza lato host: accoglie i telefoni, li associa ai posti, inoltra le
 * richieste segrete e rimanda quelle in sospeso a chi si riconnette.
 */
export class Room {
  members: Member[] = [];
  started = false;
  private rid = 1;
  private pending = new Map<number, { token: string; req: Req; resolve: (v: unknown) => void }>();
  private listeners = new Set<() => void>();
  private transport: HostTransport | null = null;
  /** stato da mandare a ogni posto (calcolato dall'host) */
  stateFor: (seat: number) => ClientState | null = () => null;

  constructor(public code: string, public kind: NetKind) {}

  async open(): Promise<void> {
    this.transport = await hostTransport(this.kind, this.code);
    this.transport.onConnection((link) => this.accept(link));
    await this.transport.ready;
    // chi non si fa sentire da 9 secondi è offline
    setInterval(() => {
      const now = Date.now();
      let changed = false;
      for (const m of this.members) {
        if (m.link && now - m.lastSeen > 9000) {
          m.link = null;
          changed = true;
        }
      }
      if (changed) this.emit();
    }, 3000);
  }

  close() {
    this.transport?.close();
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private emit() {
    for (const l of [...this.listeners]) l();
  }

  online(seat: number): boolean {
    return !!this.members.find((m) => m.seat === seat)?.link;
  }

  memberOf(seat: number): Member | undefined {
    return this.members.find((m) => m.seat === seat);
  }

  private accept(link: Link) {
    let me: Member | null = null;
    link.onData((raw) => {
      const msg = raw as ToHost;
      if (msg.k === 'ping') {
        if (me) me.lastSeen = Date.now();
        link.send({ k: 'pong' } satisfies ToClient);
        return;
      }
      if (msg.k === 'hello') {
        const name = String(msg.name ?? '').trim().slice(0, 14);
        // stesso telefono (token) o stesso nome di un posto rimasto vuoto: riconnessione
        me = this.members.find((m) => m.token === msg.token)
          ?? this.members.find((m) => m.name.toLowerCase() === name.toLowerCase() && !m.link) ?? null;
        if (!me) {
          if (this.started) {
            link.send({ k: 'reject', reason: 'La partita è già iniziata. Entra col nome di un giocatore rimasto senza telefono.' } satisfies ToClient);
            return;
          }
          if (!name) return;
          if (this.members.some((m) => m.name.toLowerCase() === name.toLowerCase())) {
            link.send({ k: 'reject', reason: `Il nome ${name} è già preso.` } satisfies ToClient);
            return;
          }
          me = { token: msg.token, name, seat: null, link, lastSeen: Date.now() };
          this.members.push(me);
        }
        me.token = msg.token;
        me.link = link;
        me.lastSeen = Date.now();
        link.send({ k: 'welcome', seat: me.seat, lobby: this.members.map((m) => m.name), started: this.started } satisfies ToClient);
        this.pushState(me);
        // le richieste rimaste in sospeso ripartono
        for (const [rid, p] of this.pending) if (p.token === me.token) link.send({ k: 'req', rid, req: p.req } satisfies ToClient);
        this.emit();
        return;
      }
      if (msg.k === 'res') {
        const p = this.pending.get(msg.rid);
        if (p && me && p.token === me.token) {
          this.pending.delete(msg.rid);
          p.resolve(msg.value);
          this.emit();
        }
      }
    });
    link.onClose(() => {
      if (me && me.link === link) {
        me.link = null;
        this.emit();
      }
    });
  }

  /** Togli un telefono dalla sala d'attesa. */
  kick(token: string) {
    const m = this.members.find((x) => x.token === token);
    if (!m) return;
    m.link?.send({ k: 'reject', reason: 'L\'host ti ha tolto dalla stanza.' } satisfies ToClient);
    this.members = this.members.filter((x) => x !== m);
    this.emit();
  }

  /** Chiedi qualcosa al telefono di quel posto. */
  ask<T>(seat: number, req: Req): Ask<T> {
    const m = this.memberOf(seat);
    const rid = this.rid++;
    let resolve!: (v: unknown) => void;
    const promise = new Promise<T>((r) => (resolve = r as (v: unknown) => void));
    if (!m) return { promise, cancel: () => undefined };
    this.pending.set(rid, { token: m.token, req, resolve });
    m.link?.send({ k: 'req', rid, req } satisfies ToClient);
    this.emit();
    return {
      promise,
      cancel: () => {
        this.pending.delete(rid);
        this.memberOf(seat)?.link?.send({ k: 'cancel', rid } satisfies ToClient);
        this.emit();
      },
    };
  }

  waitingSeats(): number[] {
    const seats = new Set<number>();
    for (const p of this.pending.values()) {
      const m = this.members.find((x) => x.token === p.token);
      if (m?.seat !== null && m?.seat !== undefined) seats.add(m.seat);
    }
    return [...seats];
  }

  pushState(m: Member) {
    if (!m.link) return;
    if (m.seat === null) {
      m.link.send({ k: 'welcome', seat: null, lobby: this.members.map((x) => x.name), started: this.started } satisfies ToClient);
      return;
    }
    const s = this.stateFor(m.seat);
    if (s) m.link.send({ k: 'state', s } satisfies ToClient);
  }

  pushAll() {
    for (const m of this.members) this.pushState(m);
  }
}

// ---------- client: il telefono ----------

export class Client {
  link: Link | null = null;
  private handler: ((m: ToClient) => void) | null = null;
  private buffer: ToClient[] = [];
  /** messaggi arrivati prima che l'app fosse pronta vengono tenuti da parte */
  set onMsg(cb: (m: ToClient) => void) {
    this.handler = cb;
    for (const m of this.buffer.splice(0)) cb(m);
  }
  private deliver(m: ToClient) {
    if (this.handler) this.handler(m);
    else this.buffer.push(m);
  }
  onStatus: (s: 'connecting' | 'online' | 'offline') => void = () => undefined;
  private timer: number | undefined;
  private lastPong = 0;
  private closed = false;

  constructor(public kind: NetKind, public code: string, public name: string, public token: string) {}

  async connect(): Promise<void> {
    this.onStatus('connecting');
    const link = await connectTo(this.kind, this.code);
    this.link = link;
    this.lastPong = Date.now();
    link.onData((m) => {
      const msg = m as ToClient;
      if (msg.k === 'pong') {
        this.lastPong = Date.now();
        return;
      }
      this.deliver(msg);
    });
    link.onClose(() => this.drop());
    link.send({ k: 'hello', name: this.name, token: this.token } satisfies ToHost);
    this.onStatus('online');
    clearInterval(this.timer);
    this.timer = window.setInterval(() => {
      if (!this.link) return;
      this.link.send({ k: 'ping' } satisfies ToHost);
      if (Date.now() - this.lastPong > 10000) this.drop();
    }, 3000);
  }

  private drop() {
    if (!this.link) return;
    this.link = null;
    this.onStatus('offline');
    if (!this.closed) this.retry();
  }

  /** Riprova finché lo schermo del tavolo non torna raggiungibile. */
  private async retry() {
    while (!this.closed && !this.link) {
      await new Promise((r) => setTimeout(r, 3000));
      try {
        await this.connect();
      } catch {
        this.onStatus('offline');
      }
    }
  }

  send(msg: ToHost) {
    this.link?.send(msg);
  }

  close() {
    this.closed = true;
    clearInterval(this.timer);
    this.link?.close();
  }
}
