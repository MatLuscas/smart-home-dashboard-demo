import { DRYER, VACUUM, WASHER } from './devices';
import { COVER, LAMPS, ROOMS } from './home';
import { TV } from './tv';

/**
 * Energie. `spot` ist der Boersenpreis fuer einen dynamischen Tarif: eine Entitaet mit den Preisen je Zeitabschnitt fuer
 * heute und morgen (EPEX-Spot-Integration: `data` mit start_time, end_time, price_per_kwh in €/kWh netto), darauf die
 * Mehrwertsteuer `vat`. Aufschlaege und Grundpreis stehen im Tarif. Auto- und Wallbox-Entitaeten werden ab Januar eingetragen.
 * `chargeW` ist die Ladeleistung ohne Wallbox (Ladegeraet an der Steckdose); damit erkennt die Strom-Ansicht das Laden im Verlauf.
 * Optional je Auto: `doors` (binary_sensor, an = etwas offen), `chargePower` (kW), `chargeEnd` (Zeitpunkt voll),
 * `chargeLimit` (number in %), `chargeSwitch` (Laden starten und stoppen), `odometer` (km) und `image` (Seitenansicht, Front
 * rechts, viewBox wie public/cars). `climate` ist eine climate-Entitaet mit Zieltemperatur.
 */
/**
 * Wie lange etwas laeuft: `minutes` ist die feste Dauer ab dem Einschalten, `end` ein Sensor mit dem Endzeitpunkt, falls das
 * Auto ihn meldet (er geht vor). Ohne beides steht da, seit wann es laeuft.
 */
export interface CarRun { minutes?: number; end?: string }
/**
 * Eine Kachel am Auto. `entity`: switch schaltet um, button drueckt, select geht die Stufen durch (die erste ist aus).
 * `sensor` meldet offen oder zu; `opens`: der Taster oeffnet auch, sonst schliesst er nur
 */
export interface CarAction { name: string; icon: string; entity: string; sensor?: string; opens?: boolean; /** Steht als Icon beim Klima statt als Kachel */ climate?: boolean; /** Geht aus, wenn das hier angeht: Sitzheizung oder Lueftung */ not?: string; run?: CarRun }

export interface CarConfig {
  name: string; owner: string; soc: string; range: string; charging: string; climate: string; climateRun?: CarRun; lock: string; location: string;
  chargeW?: number; odometer?: string;
  /** Foto unter public/, z. B. cars/golf-8-gte-v3.webp */ image?: string;
  /** Nutzbarer Akku in kWh, fuer das Ladeende */ batteryKwh?: number;
  /** Verbrauch in kWh je 100 km, wenn das Auto keine Fahrten meldet */ kwhPer100?: number;
  /** Markenzeichen, siehe wd-brand */ brand?: string;
  /** Tank in Prozent und Reichweite mit Benzin */ fuel?: string; fuelRange?: string;
  /** Laufende Fahrt: Startkilometer, Strecke, Verbrauch je 100 km (Strom, Benzin) */ trip?: { start: string; km: string; kwh: string; fuel: string };
  /** Kennzeichen, Teile mit Leerzeichen getrennt */ plate?: string;
  /** Das Foto zeigt vorne ein leeres Schild, auf dem das Kennzeichen liegt */ frontPlate?: boolean;
  /** Naechste Hauptuntersuchung, JJJJ-MM */ hu?: string;
  /** Schnellaktionen unter dem Klima: switch schaltet um, button wird gedrueckt */
  actions?: CarAction[]; doors?: string; chargePower?: string; chargeEnd?: string; chargeLimit?: string; chargeSwitch?: string;
}

export const ENERGY = {
  pricePerKwh: 0.23,
  spot: { entity: 'sensor.epex_spot_data_market_price', vat: 0.19 },
  cars: [] as CarConfig[],
  wallbox: { power: '', energyToday: '', energyTotal: '', status: '' },
};

/**
 * Verbraucher ohne eigenen Zaehler, deren Laufzeit HA kennt: ihr Mehrverbrauch zaehlt, solange einer der Zustaende in
 * `running` gilt, hoechstens `maxW`. Mit `ticker` endet der Lauf, wenn dieser Sensor (die Restzeit) fuenf Minuten nicht mehr
 * weiterzaehlt: Home Connect meldet das Ende manchmal erst, wenn jemand die Tuer oeffnet. Der Trockner (Waermepumpe) zieht gemessen 400 bis 800 W; mit `measured` bekommt er je halbe Stunde nur, was er dort am Zaehler braucht (measured_runs in wohnung_strom). Gemessen am IOmeter: Station beim Mops-Waschen kaum etwas (11.11.: 5 W), beim Absaugen eine Minute 200 W, Fernseher 50 bis 65 W.
 * Das Trocknen der Mops danach (HotDry) laeuft stundenlang, am 11.11. erst 130 W, dann um 80 W, zwischendurch wieder 110 W.
 */
export const TIMED_LOADS: { id: string; name: string; icon: string; room: string; entity: string; running: string[]; maxW: number; measured?: boolean; ticker?: string }[] = [
  { id: 'dryer', name: 'Trockner', icon: 'dryer', room: 'Keller', entity: DRYER.state, running: ['device_state_running'], maxW: 900, measured: true, ticker: DRYER.remaining },
  { id: 'vacuum', name: 'Station', icon: 'robot', room: 'Wohnzimmer', entity: VACUUM.robotStatus, running: ['WashMop', 'BackWashMop', 'HotDry'], maxW: 250 },
  { id: 'tv', name: 'Fernseher', icon: 'tv', room: 'Wohnzimmer', entity: TV.media, running: ['on', 'playing', 'paused', 'idle'], maxW: 70 },
];

/**
 * Verbraucher an einer Steckdose mit Messung: sie bekommen genau, was die Steckdose misst, solange es mindestens `minW` sind
 * (darunter ist es Bereitschaft). `maxW` ist die Grenze fuer die Einstellungen. Die Waschmaschine haengt seit 4.12.2026 an
 * einer Tapo P110; vorher wurde sie am Heizblock im IOmeter erkannt (40 °C: 2,1 kW fuer 13 Minuten, danach bis gut zwei
 * Stunden Waschen, Spuelen und Schleudern mit Spitzen bis 650 W).
 */
export const METERED_LOADS: { id: string; name: string; icon: string; room: string; entity: string; minW: number; maxW: number }[] = [
  { id: 'washer', name: 'Waschmaschine', icon: 'washer', room: 'Keller', entity: WASHER.power, minW: 5, maxW: 3000 },
];

/**
 * Verbraucher, die nur ihre Leistung verraet: `minMinutes` bis `maxMinutes` am Stueck zwischen `minW` und `maxW` ueber der
 * Grundlast, danach optional ein Nachlauf. Gemessen am IOmeter. Die Heissluftfritteuse
 * (180 °C) zieht 1,8 kW, erst etwa drei Minuten am Stueck, dann im Takt von 30 Sekunden. Die Spuelmaschine (Lauf vom
 * 10.11.2026, 23:47 bis 01:30) heizte dreimal: 17, 10 und 14 Minuten, zusammen 1,36 kWh.
 */
export const BAND_LOADS = [
  // Heizt zwei- bis dreimal 10 bis 17 Minuten mit 2,0 kW, dazwischen pumpt sie mit 20 bis 130 W, ohne Schleudern
  {
    id: 'dishwasher', name: 'Spülmaschine', icon: 'dishwasher', room: 'Küche', minW: 1700, maxW: 2500, minMinutes: 8, maxMinutes: 25, gapSeconds: 120,
    repeat: { min: 2, gapMinutes: 60, spanMinutes: 180, betweenW: 300 },
  },
  // Heizt erst ein paar Minuten durch, dann im Takt von etwa 30 s an und aus; die Kaffeemaschine pulst aehnlich, aber kuerzer
  {
    id: 'fryer', name: 'Heißluftfritteuse', icon: 'fork', room: 'Küche', minW: 1600, maxW: 2100, minMinutes: 7, maxMinutes: 60,
    gapSeconds: 60, minGaps: 3, minGapSeconds: 20,
  },
  // Kochfeld: eine Platte auf voller Stufe 2,4 kW am Stueck, heruntergestellt taktet sie alle 8 s (3 s an mit 1 kW)
  // Backofen: heizt erst 8 bis 15 Minuten mit 2,0 bis 2,3 kW durch, dann haelt er die Temperatur, 1 bis 2 Minuten an und 1 bis
  // 3 Minuten aus (29.11.2026 ab 17:18). Die Pausen sind laenger als bei Fritteuse (um 30 s) und Herd (Sekunden); ohne die
  // Regel landeten die Takte einzeln bei Foehn, Wasserkocher und Siebtraeger. Vor dem Herd, weil laenger
  {
    id: 'oven', name: 'Backofen', icon: 'oven', room: 'Küche', minW: 1800, maxW: 3600, minMinutes: 10, maxMinutes: 240,
    gapSeconds: 240, minGaps: 4, minGapSeconds: 45,
  },
  { id: 'stove', name: 'Herd', icon: 'pot', room: 'Küche', minW: 700, maxW: 2600, minMinutes: 5, maxMinutes: 240, gapSeconds: 120, minGaps: 10, minGapSeconds: 2 },
];

/**
 * Verbraucher ohne Regel: sie kommen nur ueber Markierungen in die Erkennung, deren Bloecke sind ihre Beispiele.
 * `maxW` begrenzt, was ihnen in einem erkannten Block zusteht.
 */
export const LEARNED_LOADS: { id: string; name: string; icon: string; room: string; maxW: number }[] = [];

/**
 * Freie Profile: Geraete ohne HA-Zustand, nur an Hoehe und Dauer erkannt, in den Einstellungen anlegbar. Das hier sind
 * die Startwerte, solange in HA noch keine eigenen gespeichert sind. `w` ist die Leistung ueber der Grundlast.
 */
export interface FreeLoad { id: string; name: string; icon: string; w: number; minMinutes: number; maxMinutes: number; room?: string }
export const FREE_LOAD_DEFAULTS: FreeLoad[] = [
  { id: 'wasserkocher', name: 'Wasserkocher', icon: 'kettle', w: 2000, minMinutes: 1.5, maxMinutes: 6, room: 'Küche' },
];
/** Raeume fuer Geraete ausserhalb der Wohnung, nach den Raeumen der Wohnung; Autos stehen in der Garage */
export const LOAD_ROOMS_EXTRA = ['Keller', 'Garage'];
export const CAR_ROOM = 'Garage';
/** Reihenfolge der Raeume in Listen: die der Wohnung, dann Keller und Garage, dann alles andere */
export const loadRooms = () => [...new Set([...ROOMS.map((r) => r.name), ...outsideLamps().map((l) => l.room), ...LOAD_ROOMS_EXTRA])];
export const FREE_LOAD_ICONS = ['kettle', 'bolt', 'plug', 'fork', 'pot', 'drop', 'bulb', 'door', 'tv', 'desk'];

/**
 * Lampen und Rollladen, deren Verbrauch aus den Schaltvorgaengen gelernt wird: alle Lampen der Raeume (auch die, die nicht
 * im Raumlicht sind) und der Rollladen, solange er faehrt. Erst nach der Anmeldung vollstaendig (Lampen im Schlafzimmer).
 */
export const lamps = () => [
  ...ROOMS.flatMap((r) => [...r.members, ...(r.extras ?? [])]
    .filter((e) => e.startsWith('light.') || e.startsWith('switch.'))
    .map((entity) => ({ entity, room: r.name, kind: 'light' as const }))),
  ...outsideLamps().map((l) => ({ ...l, kind: 'light' as const })),
  { entity: COVER.entity, room: 'Schlafzimmer', kind: 'cover' as const },
];

/** Lampen auf dem Grundriss, die in keinem Raum stehen (Balkon): sie zaehlen ohne Zutun mit, Raum aus `room` */
export const outsideLamps = () => {
  // Das Raumlicht (toggle) schaltet nur die Lampen des Raums, es selbst verbraucht nichts
  const inRooms = new Set(ROOMS.flatMap((r) => [r.toggle, ...r.members, ...(r.extras ?? [])]));
  return LAMPS.filter((l) => !inRooms.has(l.entity) && (l.entity.startsWith('light.') || l.entity.startsWith('switch.')))
    .map((l) => ({ entity: l.entity, room: l.room ?? 'Wohnung' }));
};

/** Eine Deckenlampe ohne HA: Watt, Melder und hoechstens so lange an; mit `fan` ein Luefter, der nachlaeuft; `lo`/`hi` bei Stufen */
export interface CeilingLamp {
  id: string; name: string; room: string; w: number; motion: string; maxMinutes: number;
  fan?: { w: number; minMinutes: number; maxMinutes: number };
  lo?: number; hi?: number; near?: string[];
}

/**
 * Deckenlampen ohne HA, nur am Sprung der Leistung am IOmeter erkannt (HA-Integration wohnung_deckenlicht, ceiling.py), mit dem Melder am Lichtschalter.
 * Gemessen am 12.11.2026: Bad 56 bis 60 W, der Luefter laeuft mit 7 bis 9 W mit und nach dem Ausschalten vier bis fuenf
 * Minuten nach; Flur 21 W. Die Buero-Decke (8 bis 10 W) geht im Rauschen des Zaehlers unter und fehlt deshalb.
 * Das Ergebnis steht in HA als `entity` (nur lesen, Geraeteklasse Licht), gesetzt von der HA-Integration
 * tools/ha/custom_components/wohnung_deckenlicht mit derselben Rechnung; ihre lamps.json muss hierzu passen (Test in power.model.spec).
 * Karte und Widget lesen nur diesen Sensor.
 * `x`, `y`: Platz auf dem Grundriss wie bei LAMPS; `glow`: der Raum leuchtet auf der Karte, solange sie an ist.
 */
export const CEILING_LAMPS: (CeilingLamp & { entity: string; x: number; y: number; glow?: boolean })[] = [
  { id: 'decke_bad', entity: 'binary_sensor.deckenlicht_bad', name: 'Deckenlicht Bad', room: 'Bad', w: 58, motion: 'binary_sensor.presence_45',
    maxMinutes: 120, fan: { w: 8, minMinutes: 2.5, maxMinutes: 7 }, x: 680, y: 470, glow: true },
];

/**
 * IOmeter am Stromzaehler: Leistung jetzt, Gesamtbezug (Zaehlerstand) und die Kosten, die das HA-Energie-Dashboard daraus rechnet.
 * Die IDs nicht umbenennen, die Energie-Einstellungen in HA haengen an ihnen.
 */
export const POWER_METER = {
  power: 'sensor.stromzaehler_leistung',
  total: 'sensor.stromzaehler_gesamtbezug',
  cost: 'sensor.stromzaehler_verbrauch_im_tarif_t1_cost',
};

/**
 * Nebenkosten-Zaehler, die von Hand abgelesen werden. Die Staende liegen als externe Statistik in HA
 * (Quelle `wohnung`), damit sie auch im HA-Energie-Dashboard nutzbar sind.
 */
export interface Meter { id: string; name: string; unit: 'm³' | 'kWh'; kind: 'water' | 'heat'; icon: string; decimals: number; /** Nur ab und zu abgelesen, zaehlt nicht fuer „abgelesen vor x Tagen“. */ rare?: boolean }

export const METERS: Meter[] = [
  { id: 'wohnung:kaltwasser', name: 'Kaltwasser', unit: 'm³', kind: 'water', icon: 'drop', decimals: 3 },
  { id: 'wohnung:warmwasser', name: 'Warmwasser', unit: 'm³', kind: 'water', icon: 'drop', decimals: 3 },
  { id: 'wohnung:heizung', name: 'Heizung', unit: 'kWh', kind: 'heat', icon: 'thermo', decimals: 0, rare: true },
  { id: 'wohnung:keller', name: 'Keller', unit: 'm³', kind: 'water', icon: 'drop', decimals: 3, rare: true },
  { id: 'wohnung:garage', name: 'Garage', unit: 'm³', kind: 'water', icon: 'drop', decimals: 3, rare: true },
];

/** Preise, feste Posten (pro Jahr) und Vorauszahlungen (ab Monat JJJJ-MM). Im Dashboard aenderbar. */
export interface CostSettings {
  /** Woher die Preise stammen, z. B. „Abrechnung 2024“. */
  basis: string;
  waterPrice: number;
  sewagePrice: number;
  heatPrice: number;
  persons: number;
  fixed: { name: string; perYear: number; perPerson?: boolean }[];
  prepayments: { from: string; amount: number }[];
  /** Strom: Tarife nach Beginn sortiert, der erste gilt seit jeher. */
  power: { tariffs: PowerTariff[] };
}

/**
 * Ein Stromtarif ab `from` (JJJJ-MM-TT, leer: seit jeher): Preis je kWh (0 = aus der Kostenstatistik von HA), Grundpreis pro
 * Jahr und monatlicher Abschlag. `dynamic`: der Preis folgt dem Boersenpreis (ENERGY.spot), brutto plus `markup` je kWh
 * (Netzentgelt, Abgaben und Aufschlag des Anbieters, brutto); `price` gilt dann nicht.
 */
export interface PowerTariff { from: string; price: number; base: number; prepayment: number; dynamic?: boolean; markup?: number }

/** Eine erhaltene Abrechnung: `from` und `to` sind die Monate (1 bis 12), die sie abdeckt. Gleiche Namen werden verglichen. */
export interface PastBill { year: number; from: number; to: number; prepaid: number; costs: { name: string; cost: number }[]; prices: { name: string; unit: string; price: number }[] }

/** Erhaltene Abrechnungen aus der privaten Konfiguration, aelteste zuerst. */
export const PAST_BILLS: PastBill[] = [];

/** Startwerte aus der privaten Konfiguration, bis im Dashboard eigene Preise gespeichert sind. */
export const DEFAULT_COSTS: CostSettings = { basis: '', waterPrice: 0, sewagePrice: 0, heatPrice: 0, persons: 2, fixed: [], prepayments: [],
  power: { tariffs: [{ from: '', price: 0, base: 0, prepayment: 0 }] } };
