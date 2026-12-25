import { chargeSessions } from '../../../core/power.calc';
import { isoDay } from '../../household/tasks-card/tasks.calc';

/** kWh in einem Zeitraum, wie aus der Statistik */
export interface ChargeRow { start: number; end: number; change: number | null }
export interface ChargeMonth { month: number; from: number; to: number; kwh: number; cost: number; /** Ganz erfasst und vorbei: nur solche zaehlen im Durchschnitt */ full: boolean; /** Was vom Monat fehlt: "Bis heute" oder "Ab 9.11." */ note: string }

/** Monate eines Jahres, der neueste zuerst; Monate vor der ersten Zeile fehlen */
export function chargeMonths(rows: ChargeRow[], year: number, now: number, priceAt: (t: number) => number): ChargeMonth[] {
  if (!rows.length) return [];
  const first = Math.min(...rows.map((r) => r.start));
  const out: ChargeMonth[] = [];
  for (let month = 0; month < 12; month++) {
    const from = new Date(year, month, 1).getTime(); const to = new Date(year, month + 1, 1).getTime();
    if (to <= first || from > now) continue;
    const mine = rows.filter((r) => r.start >= from && r.start < to);
    out.unshift({
      month, from, to, full: first <= from && to <= now,
      note: to > now ? 'Bis heute' : first > from ? `Ab ${new Date(first).getDate()}.${month + 1}.` : '',
      kwh: mine.reduce((a, r) => a + Math.max(0, r.change ?? 0), 0),
      cost: mine.reduce((a, r) => a + Math.max(0, r.change ?? 0) * priceAt(r.start), 0),
    });
  }
  return out;
}

/** Summe des Jahres und Durchschnitt je ganzem Monat, null solange es keinen gibt */
export function chargeYear(months: ChargeMonth[]) {
  const sum = (list: ChargeMonth[]) => ({ kwh: list.reduce((a, m) => a + m.kwh, 0), cost: list.reduce((a, m) => a + m.cost, 0) });
  const full = months.filter((m) => m.full);
  const f = sum(full);
  return { total: sum(months), average: full.length ? { kwh: f.kwh / full.length, cost: f.cost / full.length } : null };
}

/** Ladevorgaenge, die im Zeitraum begonnen haben, mit Kosten zum Preis von damals */
export function sessionsIn(rows: ChargeRow[], from: number, to: number, priceAt: (t: number) => number) {
  return chargeSessions(rows).filter((s) => s.from >= from && s.from < to).map((s) => ({ ...s, cost: s.kwh * priceAt(s.from) }));
}

export interface TripRow extends ChargeRow { state: number | null }
export interface TripDay { start: number; km: number; /** Beginn der Aufzeichnung, wenn der Tag nicht ganz erfasst ist */ since: number | null }

/**
 * Gefahrene km je Tag aus dem Kilometerstand, heute zuerst und hoechstens `count` Tage; Tage vor der Aufzeichnung fehlen.
 * Die Statistik endet mit der letzten vollen Stunde, bis zum Stand von jetzt zaehlt der Rest zu heute
 */
export function tripDays(rows: TripRow[], odometer: number | null, now: Date, count: number): TripDay[] {
  if (!rows.length) return [];
  const first = rows[0].start;
  const lastState = rows[rows.length - 1].state;
  const out: TripDay[] = [];
  for (let back = 0; back < count; back++) {
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back).getTime();
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() - back + 1).getTime();
    if (end <= first) break;
    const km = rows.filter((r) => r.start >= start && r.start < end).reduce((a, r) => a + Math.max(0, r.change ?? 0), 0);
    const rest = back || odometer === null || lastState === null ? 0 : Math.max(0, odometer - lastState);
    out.push({ start, km: Math.round(km + rest), since: first > start ? first : null });
  }
  return out;
}

/** Strecke der letzten 7 Tage, der Unterschied zur Woche davor (null, solange sie nicht ganz erfasst ist) und der Schnitt ganzer Tage */
export function tripWeek(days: TripDay[]) {
  const sum = (list: TripDay[]) => list.reduce((a, d) => a + d.km, 0);
  const week = days.slice(0, 7); const before = days.slice(7, 14);
  const full = days.slice(1, 8).filter((d) => d.since === null);
  return {
    km: sum(week), average: full.length ? sum(full) / full.length : null,
    change: before.length === 7 && before.every((d) => d.since === null) ? sum(week) - sum(before) : null,
  };
}

export interface TripUse { kwh: number; fuel: number }

/**
 * Verbrauch je Tag (Tagesbeginn als Schluessel) aus den Werten der laufenden Fahrt. Das Auto meldet Strecke und Schnitt je
 * 100 km seit dem Start und setzt sie nach laengerem Stehen zurueck; der Startkilometer kennzeichnet die Fahrt, ihr letzter
 * Stand zaehlt zu dem Tag, an dem er kam. Zeilen vom Beginn des Zeitraums sind alte Staende und zaehlen nicht
 */
export function tripUse(rows: Record<'start' | 'km' | 'kwh' | 'fuel', { s: string; lu: number }[]>, from: number): Map<number, TripUse> {
  const events = (['start', 'km', 'kwh', 'fuel'] as const)
    .flatMap((key) => rows[key].map((r) => ({ key, t: r.lu * 1000, v: Number(r.s) })))
    .filter((e) => !isNaN(e.v)).sort((a, b) => a.t - b.t);
  const cur = { start: 0, km: 0, kwh: 0, fuel: 0 };
  const trips = new Map<number, TripUse & { t: number }>();
  events.forEach((e, i) => {
    cur[e.key] = e.v;
    // Ein Datensatz aendert mehrere Werte kurz nacheinander; erst wenn alle da sind, passt die Rechnung
    if (events[i + 1]?.t - e.t < 10_000 || e.t <= from || !cur.km) return;
    trips.set(cur.start, { t: e.t, kwh: (cur.km * cur.kwh) / 100, fuel: (cur.km * cur.fuel) / 100 });
  });
  const out = new Map<number, TripUse>();
  for (const x of trips.values()) {
    const day = new Date(x.t).setHours(0, 0, 0, 0);
    const d = out.get(day) ?? { kwh: 0, fuel: 0 };
    out.set(day, { kwh: d.kwh + x.kwh, fuel: d.fuel + x.fuel });
  }
  return out;
}

/** Ab wann ein passender, noch nicht zugeordneter Verbrauch als Laden gilt; Wasserkocher und Foehn sind dann vorbei */
const CHARGE_SURE = 10 * 60_000;

/** Beginn des Ladens, das die Strom-Erkennung erst nach 40 Minuten dem Auto zuordnet; der Akku darf nicht voll sein */
export function earlyCharge(pending: { from: number; loads: { id: string }[] } | null, id: string, soc: number | null, now: number): number | null {
  if (!pending || soc === null || soc >= 100 || !pending.loads.some((l) => l.id === id)) return null;
  return now - pending.from >= CHARGE_SURE ? pending.from : null;
}

/** Vom Strom aus der Steckdose kommt so viel im Akku an */
const CHARGE_YIELD = 0.88;

/**
 * Wann der Akku voll ist: gerechnet ab dem letzten gemeldeten Stand, bei einem aelteren ab Ladebeginn. null, wenn etwas fehlt
 * oder die Zeit schon vorbei ist
 */
export function chargeEnd(c: { soc: number | null; socAt: number; from: number; watts: number; batteryKwh: number | undefined }, now: number): number | null {
  if (c.soc === null || c.soc >= 100 || !c.batteryKwh || !c.watts) return null;
  const need = (((100 - c.soc) / 100) * c.batteryKwh) / CHARGE_YIELD;
  const end = Math.max(c.from, c.socAt) + (need / (c.watts / 1000)) * 3_600_000;
  return end > now ? end : null;
}

/** Fuellstand wie ueberall: gut gruen, knapp bernstein, fast leer rot */
export const levelTone = (percent: number) => (percent < 10 ? 'red' : percent < 20 ? 'amber' : 'green');

/** Ein Termin in der Aufgabenliste von HA; die erste Zeile der Beschreibung nennt das Auto */
export interface CarDateItem { uid: string; summary: string; due?: string; description?: string; status?: string }
/** Was im Formular steht: Datum und km gleichwertig, was fehlt, zaehlt nicht. Tage als JJJJ-MM-TT, '' ohne Angabe */
export interface CarDateRule {
  due: string; dueKm: number | null;
  /** Intervall in Monaten und km, 0 ohne */ every: number; everyKm: number;
  last: string; lastKm: number | null;
}
export interface CarDate extends CarDateRule {
  uid: string; name: string;
  /** Tag, an dem dueKm nach dem bisherigen Schnitt erreicht ist */ forecast: Date | null;
  /** Tage bis zum frueheren aus Datum und Hochrechnung, null ohne beides oder wenn es vorbei ist */ days: number | null;
  /** Die Hochrechnung aus den km kommt vor dem Datum */ byKm: boolean;
  /** Monate bis dahin, negativ ist ueberfaellig, unendlich ohne Datum und Hochrechnung */ left: number;
}

const DAY = 86_400_000;
/** Erst nach so vielen Tagen seit dem letzten Mal taugt der Schnitt zum Hochrechnen */
const MIN_DAYS = 14;
const MONTH = new Intl.DateTimeFormat('de-DE', { month: 'long' });
export const monthName = (month: number) => MONTH.format(new Date(2026, month, 1));
export interface RunLeft { /** Rest in Prozent fuer den Ring, null ohne bekanntes Ende */ left: number | null; text: string }
/** Restzeit von etwas, das seit `since` laeuft: "Noch 12 min", ohne bekanntes Ende "Seit 8 min" */
export function runLeft(since: number, now: number, minutes?: number, endsAt?: number): RunLeft | null {
  if (!Number.isFinite(since)) return null;
  // Die Uhr der Oberflaeche geht in Schritten, gerade Eingeschaltetes liegt sonst in der Zukunft
  const at = Math.max(since, now);
  const end = endsAt && endsAt > since ? endsAt : minutes ? since + minutes * 60_000 : null;
  if (end === null) return { left: null, text: at - since < 60_000 ? 'Gerade gestartet' : `Seit ${Math.floor((at - since) / 60_000)} min` };
  // Laeuft es laenger als gedacht, ist das Ende unbekannt
  if (at >= end) return { left: null, text: `Seit ${Math.floor((at - since) / 60_000)} min` };
  return { left: ((end - at) / (end - since)) * 100, text: `Noch ${Math.ceil((end - at) / 60_000)} min` };
}

export const kmText = (km: number) => `${Math.round(km).toLocaleString('de-DE')} km`;
const noon = (day: string) => new Date(`${day}T12:00`);
export const dayText = (day: string) => noon(day).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
/** So viele Monate vorher steht ein Termin auf der Karte, die Nachricht aus HA (auto_termine) rechnet genauso */
export const SOON_MONTHS = 2;

/** Wann dueKm erreicht ist: weiter im Schnitt seit dem letzten Mal. Null, wenn sich das nicht sagen laesst */
export function reachedAt(r: CarDateRule, odometer: number | null, now: Date): Date | null {
  if (r.dueKm === null || odometer === null) return null;
  const rest = r.dueKm - odometer;
  if (rest <= 0) return now;
  if (r.lastKm === null || !r.last) return null;
  const days = (now.getTime() - noon(r.last).getTime()) / DAY;
  const driven = odometer - r.lastKm;
  return days < MIN_DAYS || driven <= 0 ? null : new Date(now.getTime() + (rest / driven) * days * DAY);
}

export function carDates(items: CarDateItem[], car: string, now: Date, odometer: number | null = null): CarDate[] {
  const monthsTo = (d: Date) => (d.getFullYear() - now.getFullYear()) * 12 + (d.getMonth() - now.getMonth());
  return items
    .filter((i) => i.status !== 'completed' && (i.description ?? '').split('\n')[0] === `Auto: ${car}`)
    .map((i) => {
      const text = i.description ?? '';
      const km = (label: string) => { const m = new RegExp(`${label} (\\d+) km`).exec(text); return m ? Number(m[1]) : null; };
      const rule: CarDateRule = {
        due: i.due?.slice(0, 10) ?? '', dueKm: km('Fällig bei:'),
        every: Number(/Alle (\d+) Monate/.exec(text)?.[1] ?? 0), everyKm: km('Alle') ?? 0,
        last: /Zuletzt: (\d{4}-\d{2}-\d{2})/.exec(text)?.[1] ?? '', lastKm: km('Zuletzt bei:'),
      };
      const forecast = reachedAt(rule, odometer, now);
      const reached = rule.dueKm !== null && odometer !== null && odometer >= rule.dueKm;
      const byDate = !rule.due ? Infinity : noon(rule.due).getTime() < new Date(now).setHours(0, 0, 0, 0) ? -1 : monthsTo(noon(rule.due));
      const byKm = reached ? -1 : forecast ? monthsTo(forecast) : Infinity;
      const left = Math.min(byDate, byKm);
      const today = new Date(now).setHours(12, 0, 0, 0);
      const dueAt = rule.due ? noon(rule.due).getTime() : Infinity;
      const kmAt = !reached && forecast ? forecast.getTime() : Infinity;
      const next = Math.min(dueAt, kmAt);
      return {
        uid: i.uid, name: i.summary, ...rule, left, forecast: reached ? null : forecast,
        days: left < 0 || next === Infinity ? null : Math.max(0, Math.round((next - today) / DAY)), byKm: kmAt < dueAt,
      };
    })
    .sort((a, b) => (a.left === b.left ? (a.days ?? 0) - (b.days ?? 0) || a.name.localeCompare(b.name) : a.left - b.left));
}

/** "Auch im Urlaub": sonst schoebe HA den Termin nach dem Urlaub nach hinten wie eine Haushaltsaufgabe */
export const describeDate = (car: string, r: Omit<CarDateRule, 'due'>) => [
  `Auto: ${car}`, ...(r.dueKm !== null ? [`Fällig bei: ${r.dueKm} km`] : []),
  ...(r.every ? [`Alle ${r.every} Monate`] : []), ...(r.everyKm ? [`Alle ${r.everyKm} km`] : []), 'Auch im Urlaub',
  ...(r.last ? [`Zuletzt: ${r.last}`] : []), ...(r.lastKm !== null ? [`Zuletzt bei: ${r.lastKm} km`] : []),
].join('\n');

/** `day` plus Monate; der 31. wird im kuerzeren Monat zum letzten Tag */
function addMonths(day: Date, months: number) {
  const last = new Date(day.getFullYear(), day.getMonth() + months + 1, 0).getDate();
  return new Date(day.getFullYear(), day.getMonth() + months, Math.min(day.getDate(), last));
}

/**
 * Der Termin nach dem Erledigen, null wenn kein Intervall ihn wiederholt. TÜV und Inspektion zaehlen ab dem Tag, an dem sie
 * gemacht wurden, auch wenn das frueher war als noetig; Reifen bleiben in ihrer Jahreszeit
 */
export function afterDone(d: CarDateRule & { name: string }, now: Date, odometer: number | null): CarDateRule | null {
  let due = '';
  if (d.every) {
    let next = addMonths(now, d.every);
    if (d.due && /reifen/i.test(d.name)) for (let n = d.every; (next = addMonths(noon(d.due), n)) <= now; n += d.every);
    due = isoDay(next);
  }
  const at = odometer === null ? null : Math.round(odometer);
  const from = at ?? d.dueKm;
  const dueKm = d.everyKm && from !== null ? from + d.everyKm : null;
  return due || dueKm !== null ? { ...d, due, dueKm, last: isoDay(now), lastKm: at } : null;
}

/** "30.09.2027 / 45.000 km", nur was angegeben ist */
export const pairText = (day: string, km: number | null) => [day && dayText(day), km === null ? '' : kmText(km)].filter(Boolean).join(' / ');
/** "In 10 Tagen", bei der Hochrechnung aus den km mit "≈"; '' ohne Datum und Hochrechnung */
export function daysText(d: Pick<CarDate, 'left' | 'days' | 'byKm'>): string {
  if (d.left < 0) return 'Überfällig';
  if (d.days === null) return '';
  if (d.byKm) return `In ≈ ${d.days} ${d.days === 1 ? 'Tag' : 'Tagen'}`;
  return d.days === 0 ? 'Heute' : d.days === 1 ? 'Morgen' : `In ${d.days} Tagen`;
}
