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
