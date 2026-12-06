import type { Mission } from './game';

export const MISSIONS: Mission[] = [
  // lancetta: precisione, risultato anonimo
  { id: 'torre', kind: 'lancetta', name: "La Torre dell'Orologio", flavor: 'Fermate gli ingranaggi al momento giusto. Ognuno la sua lancetta.', gold: 1000, sabotage: 1800, maxSabotage: 0, reward: 'pugnale' },
  { id: 'faro', kind: 'lancetta', name: 'Il Faro Spento', flavor: "Versate l'olio nella lampada senza sprecarne una goccia.", gold: 1300, sabotage: 2000, maxSabotage: 1, reward: 'lanterna' },
  // catena: in ordine, il tratto spezzato restringe i sospetti
  { id: 'ponte', kind: 'catena', name: 'Il Ponte di Corda', flavor: "Attraversate la gola uno dopo l'altro. Se qualcuno taglia la corda, si spezza in quel tratto.", gold: 1000, sabotage: 1500, maxSabotage: 0, reward: 'scudo' },
  { id: 'scacchi', kind: 'catena', name: 'Gli Scacchi Viventi', flavor: "Muovete in fila sulla scacchiera. La prima mossa sbagliata fa crollare tutto da lì in poi.", gold: 1100, sabotage: 1600, maxSabotage: 0, reward: 'lanterna' },
  // coppie: barche separate
  { id: 'lago', kind: 'coppie', name: 'Le Barche sul Lago', flavor: 'Remate a coppie fino all\'isola. Si saprà quale barca è affondata.', gold: 1200, sabotage: 1800, maxSabotage: 0, reward: 'scudo' },
  { id: 'sepolti', kind: 'coppie', name: 'I Sepolti Vivi', flavor: 'Chiusi in bara a due a due, guidati da fuori. Quale coppia ha mentito?', gold: 1400, sabotage: 2200, maxSabotage: 0, reward: 'pugnale' },
  // enigma: risposte pubbliche
  { id: 'sfinge', kind: 'enigma', name: 'La Sfinge del Giardino', flavor: 'Un indovinello a testa. Le risposte saranno lette ad alta voce.', gold: 900, sabotage: 0, maxSabotage: 1, reward: 'lanterna' },
  { id: 'biblioteca', kind: 'enigma', name: 'La Biblioteca Proibita', flavor: 'Ogni libro custodisce un indovinello. Chi sbaglia lo fa davanti a tutti.', gold: 1000, sabotage: 0, maxSabotage: 1, reward: 'scudo' },
  // memoria: punteggi pubblici
  { id: 'cripta', kind: 'memoria', name: 'La Cripta dei Simboli', flavor: 'Guardate i simboli sulla tomba, poi ripeteteli. I punteggi resteranno incisi.', gold: 900, sabotage: 0, maxSabotage: 1, reward: 'pugnale' },
  { id: 'bosco', kind: 'memoria', name: 'Il Bosco delle Lanterne', flavor: "Ricordate l'ordine in cui si accendono le lanterne.", gold: 1000, sabotage: 0, maxSabotage: 1, reward: 'lanterna' },
  // testimoni: ognuno vede la carta di un altro
  { id: 'cantina', kind: 'testimoni', name: 'La Cantina del Laird', flavor: 'Al buio, ognuno assaggia il bicchiere di un compagno. Saprete chi ha avvelenato il suo?', gold: 800, sabotage: 1500, maxSabotage: 1, reward: 'scudo' },
  { id: 'mercato', kind: 'testimoni', name: 'Il Mercato di Mezzanotte', flavor: 'Ognuno pedina un compagno tra le bancarelle e vede cosa ha messo nella borsa.', gold: 1100, sabotage: 1500, maxSabotage: 1, reward: 'scudo' },
];

export const MISSION_KIND_LABEL: Record<string, string> = {
  lancetta: 'Prova di precisione · risultato anonimo',
  catena: 'Prova a catena · si saprà dove si è spezzata',
  coppie: 'Prova a coppie · si saprà quale barca è affondata',
  enigma: 'Indovinelli · le risposte sono pubbliche',
  memoria: 'Prova di memoria · i punteggi sono pubblici',
  testimoni: 'Testimoni · ognuno vede in segreto la carta di un compagno',
};

/** Indovinelli popolari: [domanda, risposta giusta, due sbagliate] */
export const RIDDLES: [string, string, string, string][] = [
  ['Più ne togli, più diventa grande.', 'Il buco', "L'ombra", 'Il fuoco'],
  ['Ha i denti ma non morde.', 'Il pettine', 'Il cane', 'Il lupo'],
  ['Ha le lancette ma non cammina.', "L'orologio", 'La bussola', 'Il calendario'],
  ['Ha un occhio solo ma non vede.', "L'ago", 'Il ciclope', 'La serratura'],
  ['Basta nominarlo e si rompe.', 'Il silenzio', 'Il segreto', 'Lo specchio'],
  ['Ha i tasti ma non apre porte.', 'Il pianoforte', 'La chiave', 'Il forziere'],
  ['Ti segue di giorno e sparisce col buio.', "L'ombra", 'Il gatto', 'Il sole'],
  ['Più asciuga, più si bagna.', "L'asciugamano", 'Il sole', 'Il vento'],
  ['Ha il collo ma non ha la testa.', 'La bottiglia', 'Il cigno', 'La giraffa'],
  ['Ha le foglie ma non è un albero.', 'Il libro', 'La quercia', 'Il bosco'],
  ['Corre sempre ma non ha gambe.', 'Il fiume', 'La lumaca', 'Il sasso'],
  ['Ha la testa e la coda ma non il corpo.', 'La moneta', 'La lucertola', 'Il serpente'],
  ['Più è fresco, più è caldo.', 'Il pane', 'Il tè', 'Il fuoco'],
  ['Cade sempre ma non si fa mai male.', 'La pioggia', 'Il vaso', 'Il cavaliere'],
  ['Ha le ali ma non vola.', 'Il mulino', 'Il falco', 'Il pipistrello'],
];

/** simboli della prova di memoria (icone disegnate) */
export const RUNES = ['sword', 'shield', 'candle', 'key', 'crown', 'paw'];


export const MURDER_LINES = [
  'Al posto della colazione, un biglietto sul cuscino: «Ci dispiace».',
  'La sua tazza è rimasta vuota. Il suo posto al tavolo, anche.',
  'Una candela spenta davanti alla sua porta. Nessuno l\'ha vista uscire.',
  'Il mantello dei Traditori è passato nella notte. E l\'ha avvolto.',
  'Ha bussato qualcuno, verso le tre. Poi silenzio.',
];

export const SHIELD_LINES = [
  'I Traditori hanno colpito… ma uno scudo ha retto. Nessuno è morto stanotte.',
];

export const WHISPER_LINE = 'Nei corridoi, stanotte, un nome è stato sussurrato più di altri:';

export const BOT_NAMES = [
  'Ottavia', 'Brando', 'Ginevra', 'Corrado', 'Isotta', 'Tancredi', 'Morgana',
  'Ruggero', 'Viola', 'Ettore', 'Beatrice', 'Lancillotto', 'Selvaggia', 'Guido',
];

export const BOT_TALK = {
  accuse: [
    'Io non mi fido di {t}. Troppo calmo.',
    '{t}, dov\'eri ieri notte?',
    'Il mio voto va a {t}, e lo sapete perché.',
    'Ho osservato {t} a colazione. Troppo tranquillo per uno innocente.',
    'Non è personale, {t}. È istinto.',
  ],
  defend: [
    'Io sono Fedele, ve lo giuro sul castello.',
    'Guardate chi sta spingendo il gruppo, non me.',
    'Se mi bandite, lo rimpiangerete domani mattina.',
  ],
};

import type { EventId } from './game';

export interface CastleEvent {
  id: EventId;
  name: string;
  text: string;
}

export const EVENTS: CastleEvent[] = [
  { id: 'calma', name: 'Il primo giorno', text: 'Il castello vi osserva. Nessuna regola speciale, per ora.' },
  { id: 'tempesta', name: 'La Tempesta', text: 'Oggi la missione vale doppio: ogni oro e ogni sabotaggio pesano il doppio.' },
  { id: 'banchetto', name: 'Il Banchetto', text: 'Niente missione: si mangia e si beve. Il vino scioglie le lingue: più domande ai bot, e i Traditori si tradiscono più spesso.' },
  { id: 'catena', name: 'Il Voto a Catena', text: 'Al Tavolo si vota uno alla volta, e chi vota vede i voti già dati. Le valanghe sono servite.' },
  { id: 'luna', name: 'La Luna Piena', text: 'Stanotte la luna è troppo chiara: i Traditori non possono uccidere né reclutare.' },
  { id: 'testimone', name: 'Il Testimone', text: 'Qualcuno ha visto qualcosa. Un Fedele ha ricevuto in segreto una Lanterna.' },
  { id: 'nebbia', name: 'La Nebbia', text: 'Il capo missione si perde nella nebbia: la squadra la sceglie il caso. E stanotte nessun sussurro.' },
  { id: 'specchio', name: 'Lo Specchio', text: 'Lo specchio antico mostra la carta che qualcuno ha giocato nell\'ultima missione.' },
];

export const LAST_WORDS_BOT = [
  'Prima di andare: guardate {t}. {e}',
  'Avete sbagliato persona. Il prossimo dev\'essere {t}. {e}',
  'Ricordatevi di me quando scoprirete {t}. {e}',
];

export const DIARY_LINES = [
  'Nel diario trovato sul comodino, l\'ultima riga: «Domani dico a tutti che {t} mente.»',
  'Sul diario, un nome cerchiato due volte: {t}.',
  'L\'ultima pagina del diario: «{t} mi guarda in modo strano.»',
];

export const BOT_REPLY = [
  '{a}, ma come ti permetti?',
  'Sentite {a}: accusa per coprire qualcuno.',
  'Io non ho niente da nascondere, {a}.',
  'Interessante, {a}. E tu dov\'eri durante la missione?',
];

export const VOTE_REACTIONS = ['Tradimento!', 'Ma davvero?', 'Ve ne pentirete.', 'Lo sapevo.', 'Anche tu?', 'Ridicolo.'];
