import type { Gap, PowerPoint } from './power.calc';
import { RunSample, SwitchSample, learnedMedian } from './power.learn';

/**
 * Was das Dashboard ueber die Strom-Zuordnung wissen muss. Gerechnet wird sie in HA (tools/ha/custom_components/wohnung_strom):
 * Grundverbrauch, Aufteilung auf die Verbraucher, Lernen und die Statistik je Verbraucher.
 */

/**
 * Leistungsverlauf seit gestern 0 Uhr; `day` ist heute 0 Uhr, `upTo` der Beginn der letzten Anfrage. `gaps`: Zeiten ohne
 * Zaehler, in `points` gilt dort sonst der letzte Wert weiter. `rows` ist der Verlauf wie aus HA, nicht erreichbar als NaN.
 */
export interface Trace { day: number; upTo: number; points: PowerPoint[]; gaps: Gap[]; rows: PowerPoint[] }

/**
 * Gelerntes: Laeufe je Verbraucher, Schaltvorgaenge je Lampe. `skip` merkt sich von Hand entfernte (Beginn je ID), damit
 * das naechste Lernen sie nicht wieder aufnimmt, solange ihr Verlauf noch da ist.
 */
export interface Learned { loads: Record<string, RunSample[]>; lamps: Record<string, SwitchSample[]>; skip?: Record<string, number[]> }

/** Grundverbrauch als eigene Statistik, damit Woche und Monat ihn auch zeigen */
export const BASE_ID = 'grundverbrauch';
/** Statistik je Verbraucher in HA, kWh je Stunde */
export const statId = (id: string) => `wohnung:strom_${id}`;
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
/** Verbraucher-ID eines Autos, auch Teil seiner Statistik */
export const carLoadId = (name: string) => `auto_${slug(name)}`;
/** Verbraucher-ID einer Lampe oder des Rollladens */
export const lampLoadId = (entity: string) => `licht_${slug(entity)}`;
/** Gelernte Wattzahl einer Lampe bei voller Helligkeit, null solange zu wenig Schaltvorgaenge */
export const lampWatts = (samples: SwitchSample[] = []) => learnedMedian(samples.filter((x) => x.b >= 0.2).map((x) => x.w / x.b));
/** Gelernte Hoehe eines Verbrauchers, null solange zu wenig saubere Laeufe */
export const runWatts = (samples: RunSample[] = []) => learnedMedian(samples.map((x) => x.w));
