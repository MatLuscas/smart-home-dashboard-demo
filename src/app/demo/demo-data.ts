import { PrivateConfig } from '../core/config';

/**
 * Erfundene Beispieldaten der Demo: ein Haushalt mit zwei Personen in einer Beispielwohnung. Nichts davon gehoert zu echten
 * Personen oder Orten; der Wetterort ist eine Stadtmitte, damit Open-Meteo echte Werte liefert.
 */
export const DEMO_USER = { id: 'demo-user-alex', name: 'Alex' };
export const DEMO_USERS = [DEMO_USER, { id: 'demo-user-sam', name: 'Sam' }, { id: 'demo-user-tablet', name: 'Wandtablet' }];

/** Stadtmitte Frankfurt am Main, auf 0,01 Grad gerundet */
export const DEMO_LOCATION = { latitude: 50.11, longitude: 8.68 };

/** Erster des Vormonats als JJJJ-MM-TT */
function lastMonth() {
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
}

export const DEMO_PRIVATE: PrivateConfig = {
  floorplan: { portrait: 'floorplan/floorplan.svg', landscape: 'floorplan/floorplan_quer.svg' },
  people: [
    { entity: 'person.alex', name: 'Alex' },
    { entity: 'person.sam', name: 'Sam' },
  ],
  phones: [
    { name: 'Alex', service: 'mobile_app_telefon_alex' },
    { name: 'Sam', service: 'mobile_app_telefon_sam' },
  ],
  bedroomLights: ['light.bett_links', 'light.bett_rechts'],
  bedroomLamps: [
    { entity: 'light.bett_links', label: 'Bett links', x: 532, y: 670 },
    { entity: 'light.bett_rechts', label: 'Bett rechts', x: 768, y: 670 },
  ],
  calendar: { entity: 'calendar.familie', label: 'Familie' },
  bringLists: [
    { entity: 'todo.einkauf', name: 'Einkauf' },
    { entity: 'todo.baumarkt', name: 'Baumarkt' },
  ],
  weatherWarnings: ['sensor.musterkreis_warnstufe', 'sensor.musterkreis_vorwarnstufe'],
  location: DEMO_LOCATION,
  vacuum: { cloudMessage: 'sensor.robi_nachricht', mapObject: 'demo/robi/0' },
  cars: [{
    name: 'Xpeng L03', owner: 'Alex', soc: 'sensor.xpeng_l03_ladestand', range: 'sensor.xpeng_l03_reichweite', charging: 'binary_sensor.xpeng_l03_laedt',
    climate: 'climate.xpeng_l03', lock: 'lock.xpeng_l03', location: 'device_tracker.xpeng_l03', doors: 'binary_sensor.xpeng_l03_tueren',
    image: 'cars/xpeng-l03.webp',
    actions: [
      { name: 'Scheiben enteisen', icon: 'wind', entity: 'switch.xpeng_l03_enteisen' },
      { name: 'Sitzheizung', icon: 'sofa', entity: 'switch.xpeng_l03_sitzheizung' },
      { name: 'Fenster schließen', icon: 'window', entity: 'button.xpeng_l03_fenster_schliessen' },
      { name: 'Kofferraum öffnen', icon: 'car', entity: 'button.xpeng_l03_kofferraum_offnen' },
      { name: 'Hupen und blinken', icon: 'bell', entity: 'button.xpeng_l03_hupen' },
    ], odometer: 'sensor.xpeng_l03_kilometerstand', chargeW: 11_000, chargePower: 'sensor.xpeng_l03_ladeleistung', chargeEnd: 'sensor.xpeng_l03_voll_um', chargeLimit: 'number.xpeng_l03_ladeziel', chargeSwitch: 'switch.xpeng_l03_laden',
  }],
  wallbox: { power: 'sensor.wallbox_leistung', energyToday: 'sensor.wallbox_heute', energyTotal: 'sensor.wallbox_gesamt', status: 'sensor.wallbox_status' },
  costs: {
    basis: 'Abrechnung 2025 (Beispiel)',
    waterPrice: 2.1,
    sewagePrice: 2.6,
    heatPrice: 0.13,
    persons: 2,
    fixed: [
      { name: 'Grundsteuer', perYear: 190 },
      { name: 'Müllabfuhr', perYear: 240 },
      { name: 'Hausreinigung', perYear: 310 },
      { name: 'Versicherungen', perYear: 160 },
    ],
    prepayments: [{ from: '2025-01', amount: 210 }],
    // Bis zum Vormonat fest, seitdem dynamisch: Boersenpreis plus Netzentgelt, Abgaben und Aufschlag
    power: {
      tariffs: [
        { from: '', price: 0.32, base: 150, prepayment: 140 },
        { from: lastMonth(), price: 0, base: 156, prepayment: 140, dynamic: true, markup: 0.205 },
      ],
    },
  },
  logUsers: { 'demo-user-tablet': 'Wandtablet' },
  tasksFor: ['Alex'],
  spotify: { Alex: 'media_player.spotify_alex' },
  workplaces: [
    { name: 'Alex', place: 'Büro', latitude: 50.12, longitude: 8.65 },
    { name: 'Sam', place: 'Campus', latitude: 50.13, longitude: 8.67 },
  ],
  commutes: [
    { name: 'Alex', entity: 'sensor.fahrzeit_alex', home: 'sensor.fahrzeit_heim_alex' },
    { name: 'Sam', entity: 'sensor.fahrzeit_sam', home: 'sensor.fahrzeit_heim_sam' },
  ],
};

export interface DemoTodo { uid: string; summary: string; status: 'needs_action' | 'completed'; description?: string; due?: string }

/** Aufgabe wie in tasks.calc.ts: Rhythmus, zuletzt erledigt und Verlauf in der Beschreibung */
const task = (n: number, summary: string, due: number, every: number, who: string, last: number): DemoTodo => ({
  uid: `task-${n}`, summary, status: 'needs_action', due: day(due),
  description: `Alle ${every} Tage\nZuletzt: ${who}, ${day(last)}\nVerlauf: ${who} ${day(last)}; ${who === 'Sam' ? 'Alex' : 'Sam'} ${day(last - every)}`,
});

const day = (offset: number) => {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
};

export function demoTodos(): Record<string, DemoTodo[]> {
  let n = 0;
  const item = (summary: string, description = '', status: DemoTodo['status'] = 'needs_action'): DemoTodo =>
    ({ uid: `demo-${++n}`, summary, status, ...(description ? { description } : {}) });
  return {
    'todo.einkauf': [
      item('Hafermilch', '2 Liter'), item('Äpfel'), item('Brot'), item('Kaffeebohnen', '1 kg'), item('Tomaten'),
      item('Spülmaschinentabs'), item('Käse', '', 'completed'), item('Joghurt', '', 'completed'), item('Nudeln', '', 'completed'),
    ],
    'todo.baumarkt': [item('Glühbirne E27', 'warmweiß'), item('Dübel 6 mm'), item('Blumenerde', '', 'completed')],
    // Wiederkehrende Aufgaben: Faelligkeit als Datum, Rhythmus und zuletzt erledigt in der Beschreibung (tasks.calc.ts)
    'todo.aufgaben': [
      task(1, 'Pflanzen gießen', 0, 7, 'Sam', -7),
      task(2, 'Filter der Dunstabzugshaube reinigen', -2, 30, 'Alex', -32),
      task(3, 'Bettwäsche wechseln', 3, 14, 'Sam', -11),
      task(4, 'Kaffeemaschine entkalken', 12, 30, 'Alex', -18),
      task(5, 'Rauchmelder testen', 40, 90, 'Sam', -50),
    ],
  };
}

/** Termine relativ zu heute, damit die Demo immer etwas zeigt */
export function demoEvents() {
  const at = (offset: number, h: number, m: number) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };
  return [
    { summary: 'Yoga', start: { dateTime: at(0, 19, 0) }, end: { dateTime: at(0, 20, 15) } },
    { summary: 'Zahnarzt Alex', start: { dateTime: at(1, 8, 30) }, end: { dateTime: at(1, 9, 15) } },
    { summary: 'Abendessen mit Freunden', start: { dateTime: at(2, 19, 30) }, end: { dateTime: at(2, 22, 30) } },
    { summary: 'Wochenmarkt', start: { date: at(4, 0, 0).slice(0, 10) }, end: { date: at(5, 0, 0).slice(0, 10) } },
    { summary: 'Heizungsableser', start: { dateTime: at(6, 10, 0) }, end: { dateTime: at(6, 12, 0) } },
    { summary: 'Kino', start: { dateTime: at(9, 20, 0) }, end: { dateTime: at(9, 22, 30) } },
  ];
}

/** Gleichbleibende Zufallszahlen aus einem Startwert: Verlauf und Statistik sehen bei jedem Laden gleich aus */
export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Zahl zwischen 0 und 1, fest fuer jeden Schluessel */
export function noise(key: number) {
  return seeded(Math.floor(key) * 2654435761)();
}
