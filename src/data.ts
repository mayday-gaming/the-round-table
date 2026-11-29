import type { Mission } from './game';

export const MISSIONS: Mission[] = [
  { id: 'ponte', name: 'Il Ponte di Corda', flavor: 'Attraversate la gola trasportando lo scrigno. Ogni mano conta.', gold: 1000, sabotage: 1500, maxSabotage: 0, reward: 'scudo' },
  { id: 'cripta', name: 'La Cripta dei Conti', flavor: 'Nel buio, contate le monete senza perderne una.', gold: 800, sabotage: 1200, maxSabotage: 1, reward: 'pugnale' },
  { id: 'lago', name: 'Le Barche sul Lago', flavor: 'Remate insieme nella nebbia fino all\'isola.', gold: 1200, sabotage: 2000, maxSabotage: 0, reward: 'scudo' },
  { id: 'bosco', name: 'Il Bosco delle Lanterne', flavor: 'Accendete le lanterne prima che si alzi il vento.', gold: 900, sabotage: 1000, maxSabotage: 1, reward: 'lanterna' },
  { id: 'torre', name: 'La Torre dell\'Orologio', flavor: 'Rimettete in moto gli ingranaggi prima del rintocco.', gold: 1000, sabotage: 1800, maxSabotage: 0, reward: 'pugnale' },
  { id: 'cantina', name: 'La Cantina del Laird', flavor: 'Scegliete le botti giuste. Una sola sbagliata e il vino è aceto.', gold: 700, sabotage: 1400, maxSabotage: 1, reward: 'lanterna' },
  { id: 'sepolti', name: 'I Sepolti Vivi', flavor: 'Le bare sono chiuse. Fidatevi di chi vi guida da fuori.', gold: 1500, sabotage: 2500, maxSabotage: 0, reward: 'scudo' },
  { id: 'mercato', name: 'Il Mercato di Mezzanotte', flavor: 'Contrattate col mercante cieco. Lui sente le bugie.', gold: 1100, sabotage: 1500, maxSabotage: 1, reward: 'pugnale' },
  { id: 'scacchi', name: 'Gli Scacchi Viventi', flavor: 'Siete i pezzi sulla scacchiera. Chi muove contro di voi?', gold: 1000, sabotage: 1600, maxSabotage: 0, reward: 'scudo' },
  { id: 'faro', name: 'Il Faro Spento', flavor: 'Portate l\'olio fino in cima prima che la nave si schianti.', gold: 1300, sabotage: 2000, maxSabotage: 1, reward: 'lanterna' },
];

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
