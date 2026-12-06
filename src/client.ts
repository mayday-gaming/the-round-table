// L'app sul telefono di ogni giocatore: entra nella stanza, mostra ruolo e
// oggetto, e risponde alle scelte segrete che arrivano dallo schermo del tavolo.
import { Client, ClientState, NetKind, ToClient } from './net';
import { renderRequest, Req } from './requests';
import { h, render, button, heading, setStatusHook } from './ui';
import { makeCard } from './cards';
import { startDrone } from './audio';

const TOKEN_KEY = 'trt.token';
const NAME_KEY = 'trt.name';
const ROOM_KEY = 'trt.room';

// in modalità test (più schede nello stesso browser) ogni scheda è un telefono diverso
const box = () => (new URLSearchParams(location.search).get('net') === 'local' ? sessionStorage : localStorage);

function store(k: string, v?: string): string {
  try {
    if (v !== undefined) box().setItem(k, v);
    return box().getItem(k) ?? '';
  } catch {
    return v ?? '';
  }
}

function token(): string {
  let t = store(TOKEN_KEY);
  if (!t) t = store(TOKEN_KEY, crypto.randomUUID?.() ?? Math.random().toString(36).slice(2));
  return t;
}

const ITEM_LABEL: Record<string, string> = { scudo: 'Scudo', pugnale: 'Pugnale', lanterna: 'Lanterna' };

export async function runClient(kind: NetKind, presetCode: string) {
  let state: ClientState | null = null;
  let status: 'connecting' | 'online' | 'offline' = 'connecting';
  let current: number | null = null; // richiesta mostrata ora
  let lobby: string[] = [];
  let seated = false;

  setStatusHook(() => {
    const el = document.getElementById('status');
    if (!el) return;
    const dot = h('span', `net-dot ${status}`, '●');
    if (!state) {
      el.replaceChildren(dot, h('span', '', status === 'online' ? ' Connesso' : status === 'offline' ? ' Riconnessione…' : ' Connessione…'));
      return;
    }
    el.replaceChildren(
      dot,
      h('span', '', ` Giorno ${state.day}`),
      h('span', 'dot', '·'),
      h('span', 'gold', `${state.pot.toLocaleString('it-IT')} €`),
    );
  });

  // ---------- ingresso ----------
  const joined = await new Promise<Client>((resolve) => {
    const codeIn = h('input', 'name-input code-input');
    codeIn.value = (presetCode || store(ROOM_KEY)).toUpperCase();
    codeIn.placeholder = 'CODICE';
    codeIn.maxLength = 4;
    codeIn.autocapitalize = 'characters';
    const nameIn = h('input', 'name-input');
    nameIn.value = store(NAME_KEY);
    nameIn.placeholder = 'Il tuo nome';
    nameIn.maxLength = 14;
    const err = h('p', 'error');
    const go = button('Entra');
    const tryJoin = async () => {
      const code = codeIn.value.trim().toUpperCase();
      const name = nameIn.value.trim();
      if (code.length !== 4) return void (err.textContent = 'Il codice ha 4 lettere: lo trovi sullo schermo del tavolo.');
      if (!name) return void (err.textContent = 'Scrivi il tuo nome.');
      go.disabled = true;
      err.textContent = '';
      go.textContent = 'Mi collego…';
      const c = new Client(kind, code, name, token());
      try {
        await c.connect();
        store(ROOM_KEY, code);
        store(NAME_KEY, name);
        startDrone();
        resolve(c);
      } catch {
        go.disabled = false;
        go.textContent = 'Entra';
        err.textContent = 'Stanza non trovata. Controlla il codice e che lo schermo del tavolo sia acceso.';
      }
    };
    go.addEventListener('click', tryJoin);
    render(
      h('div', 'title-card', makeCard('retro')),
      heading('Entra nella stanza', 'Il codice è sullo schermo del tavolo'),
      h('div', 'panel join-panel',
        h('label', 'field', h('span', '', 'Codice stanza'), codeIn),
        h('label', 'field', h('span', '', 'Il tuo nome'), nameIn),
      ),
      err,
      go,
    );
    // arrivati dal QR con nome già salvato: si entra da soli
    if (presetCode && nameIn.value) void tryJoin();
  });

  status = 'online';

  // ---------- schermata di attesa ----------
  const idle = () => {
    if (current !== null) return;
    if (!seated) {
      render(
        heading('Sei nella stanza', `Codice ${joined.code}`),
        h('p', 'story', 'Aspetta che lo schermo del tavolo faccia iniziare la partita.'),
        h('div', 'alive-list', ...lobby.map((n) => h('span', `chip ${n === joined.name ? 'squad' : ''}`, n))),
        h('p', 'hint', 'Tieni questa pagina aperta. Se si chiude, riaprila: rientri da solo.'),
      );
      return;
    }
    if (!state) return;
    const s = state;
    const roleSlot = h('div', 'role-slot');
    const back = makeCard('retro');
    const front = s.role ? makeCard(s.role, { subtitle: s.mates?.length ? `con ${s.mates.join(', ')}` : undefined }) : back;
    roleSlot.append(back);
    const show = () => roleSlot.replaceChildren(front);
    const hide = () => roleSlot.replaceChildren(back);
    roleSlot.addEventListener('pointerdown', show);
    roleSlot.addEventListener('pointerup', hide);
    roleSlot.addEventListener('pointerleave', hide);
    roleSlot.addEventListener('pointercancel', hide);
    render(
      heading(s.name, s.over ?? s.phase),
      s.out ? h('p', 'story red', s.out) : null,
      roleSlot,
      h('p', 'hint', 'Tieni premuta la carta per vedere il tuo ruolo.'),
      s.item ? h('div', 'dagger', makeCard(s.item as 'scudo' | 'pugnale' | 'lanterna'), h('p', 'story', `Hai: ${ITEM_LABEL[s.item] ?? s.item}`)) : null,
      h('p', 'story', s.over ? 'Guardate lo schermo del tavolo per la rivelazione finale.' : 'Guardate lo schermo del tavolo. Quando tocca a te, qui comparirà la tua scelta.'),
    );
  };

  const show = async (rid: number, req: Req) => {
    current = rid;
    try {
      navigator.vibrate?.(60);
    } catch { /* niente */ }
    const value = await renderRequest(state?.name ?? joined.name, req);
    if (current !== rid) return; // annullata nel frattempo (l'host ha giocato al posto tuo)
    joined.send({ k: 'res', rid, value });
    current = null;
    idle();
  };

  joined.onStatus = (s) => {
    status = s;
    if (current === null) idle();
    else {
      // aggiorna solo la barra in alto
      const el = document.getElementById('status');
      if (el) el.dataset.s = s;
    }
  };
  joined.onMsg = (m: ToClient) => {
    switch (m.k) {
      case 'welcome':
        lobby = m.lobby;
        seated = m.seat !== null;
        idle();
        break;
      case 'reject':
        joined.close();
        render(heading('Non puoi entrare', joined.code), h('p', 'story', m.reason), button('Riprova', 'btn'));
        document.querySelector('.actions .btn')?.addEventListener('click', () => location.reload());
        break;
      case 'state':
        state = m.s;
        seated = true;
        if (current === null) idle();
        break;
      case 'req':
        if (current === m.rid) return; // già mostrata
        void show(m.rid, m.req);
        break;
      case 'cancel':
        if (current === m.rid) {
          current = null;
          idle();
        }
        break;
    }
  };
  idle();
}
