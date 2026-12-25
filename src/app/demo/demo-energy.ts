import { BASE_ID, carLoadId, lampLoadId } from '../core/power.model';
import { noise, seeded } from './demo-data';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

/** Das E-Auto laedt an der Wallbox hinter dem Hauszaehler, als Verbraucher unter seinem Namen */
export const CAR_NAME = 'Xpeng L03';
export const CAR_ID = carLoadId(CAR_NAME);
/** Der Golf (Hybrid) laedt an der Steckdose, immer morgens vor der Arbeit */
export const GOLF_NAME = 'Golf 8 GTE';
export const GOLF_ID = carLoadId(GOLF_NAME);

/** Verbraucher, die die Simulation kennt; Namen und Symbole wie in config/energy.ts */
export const DEMO_LOADS = [
  { id: CAR_ID, name: CAR_NAME, icon: 'car', room: 'Garage', entity: 'binary_sensor.xpeng_l03_laedt', maxW: 11_500, lo: 1400, hi: 11_500, timed: true },
  { id: GOLF_ID, name: GOLF_NAME, icon: 'car', room: 'Garage', entity: 'binary_sensor.golf_laedt', maxW: 4000, lo: 2000, hi: 4000, timed: true },
  { id: 'dryer', name: 'Trockner', icon: 'dryer', room: 'Keller', entity: 'sensor.trockner_zustand', maxW: 900, lo: 300, hi: 900, timed: true },
  { id: 'washer', name: 'Waschmaschine', icon: 'washer', room: 'Keller', entity: 'sensor.keller_waschmaschine_steckdose_derzeitiger_verbrauch', maxW: 3000, lo: 5, hi: 3000, timed: false },
  { id: 'dishwasher', name: 'Spülmaschine', icon: 'dishwasher', room: 'Küche', maxW: 2500, lo: 1700, hi: 2500, timed: false },
  { id: 'stove', name: 'Herd', icon: 'pot', room: 'Küche', maxW: 2600, lo: 700, hi: 2600, timed: false },
  { id: 'oven', name: 'Backofen', icon: 'oven', room: 'Küche', maxW: 3600, lo: 1800, hi: 3600, timed: false },
  { id: 'wasserkocher', name: 'Wasserkocher', icon: 'kettle', room: 'Küche', maxW: 2200, lo: 1800, hi: 2200, timed: false },
  { id: 'tv', name: 'Fernseher', icon: 'tv', room: 'Wohnzimmer', entity: 'media_player.wohnzimmer_fernseher', maxW: 70, lo: 40, hi: 70, timed: true },
  { id: 'vacuum', name: 'Station', icon: 'robot', room: 'Wohnzimmer', entity: 'sensor.robi_robot_status', maxW: 250, lo: 60, hi: 250, timed: true },
  { id: lampLoadId('light.stehlampe'), name: 'Stehlampe', icon: 'bulb', room: 'Wohnzimmer', entity: 'light.stehlampe', maxW: 12, lo: 0, hi: 12, timed: true, group: 'light' as const },
  { id: lampLoadId('light.tisch'), name: 'Tisch', icon: 'bulb', room: 'Esszimmer', entity: 'light.tisch', maxW: 18, lo: 0, hi: 18, timed: true, group: 'light' as const },
  { id: lampLoadId('light.kuche_licht'), name: 'Küche', icon: 'bulb', room: 'Küche', entity: 'light.kuche_licht', maxW: 24, lo: 0, hi: 24, timed: true, group: 'light' as const },
  { id: lampLoadId('switch.lichterkette'), name: 'Lichterkette', icon: 'bulb', room: 'Flur', entity: 'switch.lichterkette', maxW: 6, lo: 0, hi: 6, timed: true, group: 'light' as const },
];

/** Start der Sitzung: was davor liegt, kommt aus dem festen Tagesablauf, danach aus den aufgezeichneten Werten */
export const SESSION_START = Date.now();

const dayStart = (t: number) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };

/** Heute laeuft der Trockner seit 40 Minuten, die Waschmaschine ist vor gut zwei Stunden fertig geworden */
export const DRYER_RUN = { from: SESSION_START - 40 * MIN, to: SESSION_START + 65 * MIN };
export const WASHER_RUN = { from: SESSION_START - 4 * HOUR - 10 * MIN, to: SESSION_START - 2 * HOUR - 20 * MIN };

type Run = { id: string; from: number; to: number; w: (t: number) => number };

/** Was das Auto heute geladen hat: leer, bis jemand das Laden startet */
export const carLog: { t: number; w: number }[] = [];

/**
 * Ladevorgaenge an frueheren Tagen: etwa jede dritte Nacht 8 bis 26 kWh mit 11 kW, wenn der Strom guenstig ist. Die letzte
 * war gestern, heute hat das Auto noch nicht geladen.
 */
export function carSession(day: number) {
  const today = dayStart(SESSION_START);
  const last = day === dayStart(today - DAY / 2);
  if (day >= today || (!last && noise(day / DAY + 991) > 0.38)) return null;
  const kwh = 8 + noise(day / DAY + 17) * 18;
  const from = day + (45 + Math.floor(noise(day / DAY + 5) * 105)) * MIN;
  return { from, to: from + (kwh / 10.9) * HOUR, kwh };
}

/** Laden des Golfs: etwa jeden zweiten Tag ab 4 Uhr, 4 bis 9 kWh mit 3,6 kW, dazu auf jeden Fall gestern */
export function golfSession(day: number) {
  const today = dayStart(SESSION_START);
  if (day >= today || (day !== dayStart(today - DAY / 2) && noise(day / DAY + 611) > 0.5)) return null;
  const kwh = 4 + noise(day / DAY + 41) * 5;
  const from = day + 4 * HOUR + Math.floor(noise(day / DAY + 8) * 25) * MIN;
  return { from, to: from + (kwh / 3.6) * HOUR, kwh };
}
/** Was die Autos an einem Tag geladen haben */
const sessionOf = (id: string, day: number) => (id === GOLF_ID ? golfSession(day) : id === CAR_ID ? carSession(day) : null);

function carW(t: number) {
  if (t >= dayStart(SESSION_START)) {
    let w = 0;
    for (const x of carLog) { if (x.t > t) break; w = x.w; }
    return w;
  }
  const s = carSession(dayStart(t));
  return s && t >= s.from && t < s.to ? 10_900 : 0;
}

/** Feste Laeufe eines Tages (Beginn 0 Uhr), aus dem Datum als Startwert: jeder Tag etwas anders, aber immer gleich */
function runsOf(day: number): Run[] {
  const r = seeded(day / DAY);
  const at = (h: number, m: number) => day + h * HOUR + m * MIN;
  const today = day === dayStart(SESSION_START);
  const runs: Run[] = [];
  const kettle = at(6, 50 + Math.floor(r() * 40));
  runs.push({ id: 'wasserkocher', from: kettle, to: kettle + 3 * MIN, w: () => 2000 });
  if (r() < 0.6) { const k2 = at(15, Math.floor(r() * 90)); runs.push({ id: 'wasserkocher', from: k2, to: k2 + 3 * MIN, w: () => 2010 }); }
  // Mittags kocht nur manchmal jemand, am Wochenende oefter
  const weekend = [0, 6].includes(new Date(day).getDay());
  if (r() < (weekend ? 0.8 : 0.4)) {
    const lunch = at(12, 5 + Math.floor(r() * 40));
    runs.push({ id: 'stove', from: lunch, to: lunch + 21 * MIN, w: (t) => (t - lunch < 5 * MIN ? 1800 : Math.floor((t - lunch) / MIN) % 2 ? 900 : 300) });
  }
  const cook = at(18, Math.floor(r() * 45));
  runs.push({ id: 'stove', from: cook, to: cook + 32 * MIN, w: (t) => (t - cook < 7 * MIN ? 1900 : Math.floor((t - cook) / MIN) % 2 ? 1050 : 320) });
  if (r() < 0.45) {
    const oven = cook - 20 * MIN;
    runs.push({ id: 'oven', from: oven, to: oven + 55 * MIN, w: (t) => (t - oven < 12 * MIN ? 2200 : Math.floor((t - oven) / (2 * MIN)) % 2 ? 2100 : 0) });
  }
  const dish = at(21, 10 + Math.floor(r() * 40));
  runs.push({ id: 'dishwasher', from: dish, to: dish + 115 * MIN, w: (t) => {
    const m = (t - dish) / MIN;
    return m < 16 ? 2050 : m < 62 ? 90 : m < 75 ? 2000 : 60;
  } });
  const tv = at(19, 40 + Math.floor(r() * 30));
  runs.push({ id: 'tv', from: tv, to: tv + (150 + Math.floor(r() * 60)) * MIN, w: () => 58 });
  runs.push({ id: 'vacuum', from: at(8, 35), to: at(9, 50), w: (t) => (t - at(8, 35) < 2 * MIN ? 210 : 95) });
  const lights = at(16, 20 + Math.floor(r() * 30));
  runs.push({ id: lampLoadId('light.kuche_licht'), from: cook - 10 * MIN, to: cook + 50 * MIN, w: () => 22 });
  runs.push({ id: lampLoadId('light.stehlampe'), from: lights, to: at(23, 10), w: () => 9 });
  runs.push({ id: lampLoadId('light.tisch'), from: cook + 35 * MIN, to: cook + 95 * MIN, w: () => 16 });
  runs.push({ id: lampLoadId('switch.lichterkette'), from: lights - 30 * MIN, to: at(23, 30), w: () => 5 });
  const wash = today ? WASHER_RUN : (r() < 0.4 ? { from: at(9, 30), to: at(11, 20) } : null);
  if (wash) {
    runs.push({ id: 'washer', from: wash.from, to: wash.to, w: (t) => {
      const m = (t - wash.from) / MIN; const end = (wash.to - wash.from) / MIN;
      return m < 13 ? 2100 : m > end - 8 ? (Math.floor(m) % 2 ? 620 : 380) : Math.floor(m) % 3 ? 160 : 420;
    } });
    const dry = today ? DRYER_RUN : { from: wash.to + 20 * MIN, to: wash.to + 125 * MIN };
    runs.push({ id: 'dryer', from: dry.from, to: dry.to, w: (t) => (t - dry.from < 5 * MIN ? 820 : 560 + 60 * Math.sin((t - dry.from) / (7 * MIN))) });
  }
  return runs;
}

const runCache = new Map<number, Run[]>();
function runsAt(t: number) {
  const day = dayStart(t);
  let runs = runCache.get(day);
  if (!runs) { runs = runsOf(day); runCache.set(day, runs); }
  return runs.filter((x) => t >= x.from && t < x.to);
}

/** Grundlast: Router, Server, Standby, dazu der Kuehlschrank im Takt */
function baseAt(t: number) {
  const m = Math.floor(t / MIN);
  const fridge = (m % 46) < 13 ? 82 : 0;
  return 148 + fridge + Math.round((noise(m) - 0.5) * 14) + (noise(Math.floor(m / 7) + 1e6) < 0.04 ? 1150 : 0);
}

/** Leistung zum Zeitpunkt t nach dem festen Ablauf, mit dem Anteil je Verbraucher */
export function powerAt(t: number) {
  const parts = runsAt(t).map((x) => ({ id: x.id, w: Math.round(x.w(t)) }));
  const car = carW(t);
  if (car) parts.push({ id: CAR_ID, w: car });
  const golf = golfSession(dayStart(t));
  if (golf && t >= golf.from && t < golf.to) parts.push({ id: GOLF_ID, w: 3600 });
  const base = baseAt(t);
  return { w: base + parts.reduce((a, p) => a + p.w, 0), base, parts };
}

/** Aufgezeichnete Werte seit Beginn der Sitzung (die Simulation laeuft live weiter) */
export const liveSamples: { t: number; w: number }[] = [];

/** Leistungsverlauf von `from` bis jetzt, eine Zeile je Minute wie history/history_during_period (minimal_response) */
export function powerHistory(from: number) {
  const rows: { s: string; lu: number }[] = [];
  const now = Date.now();
  for (let t = Math.floor(from / MIN) * MIN; t < Math.min(now, SESSION_START); t += MIN) rows.push({ s: String(powerAt(t).w), lu: Math.max(from, t) / 1000 });
  for (const x of liveSamples) if (x.t >= from) rows.push({ s: String(x.w), lu: x.t / 1000 });
  return rows;
}

/** Ergebnis wie von der HA-Integration wohnung_strom: Verbraucher, kWh je Stunde heute, Laeufe und Watt je Minute */
export function stromResult() {
  const now = Date.now();
  const day = dayStart(now);
  const from = day - DAY;
  const hours: Record<string, number[]> = {};
  const spans: Record<string, { from: number; to: number; kwh: number; peak: number }[]> = {};
  const parts: Record<string, Record<string, [number, number, number][]>> = {};
  const open = new Map<string, { from: number; kwh: number; peak: number }>();
  let quiet = Infinity;
  for (let t = from; t < now; t += MIN) {
    // Die laufende Minute zaehlt mit dem Stand von jetzt, sonst fehlte ein eben gestartetes Laden bis zur naechsten
    const p = powerAt(t + MIN > now ? now : t);
    quiet = Math.min(quiet, p.base);
    const hourKey = String(Math.floor(t / HOUR));
    for (const x of p.parts) {
      const kwh = x.w / 60_000;
      if (t >= day) (hours[x.id] ??= Array(24).fill(0))[new Date(t).getHours()] += kwh;
      const list = ((parts[hourKey] ??= {})[x.id] ??= []);
      const last = list.at(-1);
      if (last && last[1] === t && last[2] === x.w) last[1] = t + MIN; else list.push([t, t + MIN, x.w]);
      const o = open.get(x.id);
      if (o) { o.kwh += kwh; o.peak = Math.max(o.peak, x.w); } else open.set(x.id, { from: t, kwh, peak: x.w });
    }
    for (const [id, o] of [...open]) {
      if (!p.parts.some((x) => x.id === id)) { (spans[id] ??= []).push({ from: o.from, to: t, kwh: o.kwh, peak: o.peak }); open.delete(id); }
    }
  }
  for (const [id, o] of open) (spans[id] ??= []).push({ from: o.from, to: now, kwh: o.kwh, peak: o.peak });
  const partHours = Object.keys(parts);
  return {
    now, day, base: Math.round(quiet === Infinity ? 150 : quiet + 6), shadow: false, pending: null,
    known: DEMO_LOADS.map(({ id, name, icon, room, maxW, group, ...rest }) => ({ id, name, icon, room, maxW, ...(group ? { group } : {}), ...('entity' in rest ? { entity: rest.entity } : {}) })),
    limits: Object.fromEntries(DEMO_LOADS.map((l) => [l.id, { lo: l.lo, hi: l.hi, timed: l.timed }])),
    hours, spans, parts, partHours,
  };
}

/**
 * Boersenpreis netto in €/kWh je Viertelstunde: nachts mittel, morgens und abends teuer, mittags durch die Sonne billiger.
 * Jeder Tag liegt etwas anders, ist aber immer gleich.
 */
export function spotAt(t: number) {
  const q = Math.floor(t / (15 * MIN));
  const d = new Date(q * 15 * MIN);
  const h = d.getHours() + d.getMinutes() / 60;
  const day = dayStart(t) / DAY;
  const level = 0.082 + (noise(day + 501) - 0.5) * 0.04;
  const bump = (at: number, width: number) => Math.exp(-((h - at) ** 2) / width);
  const sun = 0.02 + 0.05 * noise(day + 907);
  const v = level + 0.04 * bump(8, 2) + 0.07 * bump(18.5, 3) - sun * bump(13, 4) - 0.025 * bump(3, 5) + (noise(q) - 0.5) * 0.01;
  return Math.round(v * 10_000) / 10_000;
}

/** Abschnitte wie die EPEX-Spot-Integration: heute, ab 13 Uhr auch morgen (dann stehen die Preise fest) */
export function spotData(now: number) {
  const from = dayStart(now);
  const until = new Date(now).getHours() >= 13 ? dayStart(from + 36 * HOUR) + DAY : dayStart(from + 36 * HOUR);
  const out: { start_time: string; end_time: string; price_per_kwh: number }[] = [];
  for (let t = from; t < until; t += 15 * MIN) {
    out.push({ start_time: new Date(t).toISOString(), end_time: new Date(t + 15 * MIN).toISOString(), price_per_kwh: spotAt(t) });
  }
  return out;
}

/** kWh eines Tages fuer die Jahresstatistik: im Winter mehr als im Sommer, am Wochenende etwas mehr */
function dayKwh(dayStartMs: number) {
  const d = new Date(dayStartMs);
  const season = Math.cos(((d.getMonth() + d.getDate() / 31) / 12) * 2 * Math.PI);
  const weekend = d.getDay() === 0 || d.getDay() === 6 ? 0.8 : 0;
  return 6.2 + 1.3 * season + weekend + (noise(dayStartMs / DAY + 77) - 0.5) * 1.6;
}

/** Zaehlerstand jetzt (kWh) */
export const METER_NOW = 18_342.6;

/** Zeilen wie recorder/statistics_during_period fuer den Stromzaehler: Stunden aus dem Ablauf, Tage aus dem Jahresmodell */
export function meterRows(start: number, end: number, period: 'hour' | 'day' | 'month', price: (from: number, to: number) => number) {
  const now = Date.now();
  const energy: { start: number; end: number; change: number; state: number }[] = [];
  const step = period === 'hour' ? HOUR : DAY;
  for (let t = period === 'hour' ? Math.floor(start / HOUR) * HOUR : dayStart(start); t < Math.min(end, now); t += step) {
    let kwh = 0;
    if (period === 'hour' || t >= dayStart(now) - DAY) {
      const stop = Math.min(t + step, now);
      for (let m = t; m < stop; m += MIN) kwh += (m < SESSION_START ? powerAt(m).w : (liveSamples.at(-1)?.w ?? powerAt(m).w)) / 60_000;
    } else kwh = dayKwh(t) + (carSession(t)?.kwh ?? 0) + (golfSession(t)?.kwh ?? 0);
    energy.push({ start: t, end: t + step, change: kwh, state: 0 });
  }
  let state = METER_NOW - energy.filter((r) => r.start >= now).reduce((a, r) => a + r.change, 0);
  for (let i = energy.length - 1; i >= 0; i--) { energy[i].state = state; state -= energy[i].change; }
  let sum = 0;
  const cost = energy.map((r) => ({ ...r, change: r.change * price(r.start, r.end), state: 0 }));
  for (const r of cost) r.state = sum += r.change;
  return { energy, cost };
}

/** Tage je Verbraucher (kWh), fuer Woche, Monat und Jahr in der Energie-Ansicht */
export function loadDayRows(id: string, start: number) {
  const out: { start: number; end: number; change: number; state: number }[] = [];
  const share: Record<string, [number, number]> = {
    dryer: [0.4, 0.9], washer: [0.4, 0.6], dishwasher: [1, 0.9], stove: [1, 0.7], oven: [0.45, 1.1], wasserkocher: [1, 0.15],
    tv: [1, 0.17], vacuum: [1, 0.2], [BASE_ID]: [1, 4.1],
  };
  for (let t = dayStart(start); t < dayStart(Date.now()); t += DAY) {
    if (id === CAR_ID || id === GOLF_ID) { out.push({ start: t, end: t + DAY, change: sessionOf(id, t)?.kwh ?? 0, state: 0 }); continue; }
    const [chance, kwh] = share[id] ?? [1, 0.05];
    const n = noise(t / DAY + id.length * 13);
    out.push({ start: t, end: t + DAY, change: n < chance ? kwh * (0.8 + n * 0.4) : 0, state: 0 });
  }
  return out;
}

/** Stunden eines Autos vor heute (kWh je Stunde), fuer die Ladevorgaenge in der Auto-Ansicht */
export function carHourRows(id: string, start: number) {
  const out: { start: number; end: number; change: number; state: number }[] = [];
  for (let t = Math.floor(start / HOUR) * HOUR; t < dayStart(Date.now()); t += HOUR) {
    const s = sessionOf(id, dayStart(t));
    const kwh = s ? (Math.max(0, Math.min(t + HOUR, s.to) - Math.max(t, s.from)) / HOUR) * (id === GOLF_ID ? 3.6 : 10.9) : 0;
    out.push({ start: t, end: t + HOUR, change: kwh, state: 0 });
  }
  return out;
}

/** Ladeleistung des Autos in kW als Verlauf wie history/history_during_period, fuer die Ladekurve */
export function carPowerHistory(from: number) {
  const rows = carLog.filter((x) => x.t >= from).map((x) => ({ s: (x.w / 1000).toFixed(1), lu: x.t / 1000 }));
  // Fruehere Naechte: leichte Schwankung, kurz vor dem Ziel weniger
  const past: { s: string; lu: number }[] = [];
  for (let day = dayStart(from); day < dayStart(SESSION_START); day = dayStart(day + 1.1 * DAY)) {
    const s = carSession(day);
    if (!s || s.from < from) continue;
    for (let t = s.from; t < s.to; t += 10 * 60_000) past.push({ s: (s.to - t <= 20 * 60_000 ? 9.1 : 11 - noise(t / 600_000) * 0.4).toFixed(1), lu: t / 1000 });
    past.push({ s: '0.0', lu: s.to / 1000 });
  }
  return [...past, ...rows];
}

/** Gefahrene Kilometer je Tag: unter der Woche Pendeln, am Wochenende mal nichts, mal ein Ausflug */
export function carKm(day: number) {
  const d = new Date(day).getDay();
  const r = noise(day / DAY + 313);
  if (d === 0 || d === 6) return r < 0.4 ? 0 : Math.round(40 + r * 120);
  return Math.round(28 + r * 26);
}

/** Der Golf faehrt kuerzere Wege, jeden siebten Tag gar nicht */
export function golfKm(day: number) {
  const r = noise(day / DAY + 727);
  return r < 0.15 ? 0 : Math.round(9 + r * 34);
}

export const ODOMETER = { xpeng: 8412, golf: 31_268 };

/** Tageszeilen des Kilometerstands (state_class total_increasing): `change` sind die km des Tages, heute bis jetzt */
export function odometerRows(from: number, now: number, state = ODOMETER.xpeng, kmOf = carKm) {
  const out: { start: number; end: number; change: number; state: number }[] = [];
  const today = dayStart(now);
  const todayKm = Math.round(kmOf(today) * 0.6);
  for (let t = today; t >= dayStart(from); t -= DAY) {
    const km = t === today ? todayKm : kmOf(t);
    out.unshift({ start: t, end: t + DAY, change: km, state });
    state -= km;
    // Sommerzeit: der Tag davor kann 23 oder 25 Stunden haben
    t = dayStart(t - HOUR) + DAY;
  }
  return out;
}

/** Fahrten des Golfs, je Tag eine: Startkilometer, Strecke und Verbrauch je 100 km, wie das Auto sie nach der Fahrt meldet */
export function golfTrips(from: number, now: number) {
  const rows: Record<'start' | 'km' | 'kwh' | 'fuel', { s: string; lu: number }[]> = { start: [], km: [], kwh: [], fuel: [] };
  for (const d of odometerRows(from, now, ODOMETER.golf, golfKm)) {
    // Heute endet die Fahrt spaetestens jetzt
    const at = Math.min(d.start + 17.5 * HOUR, now - MIN);
    if (!d.change || at <= from || at <= d.start) continue;
    // Kurze Strecken fast nur mit Strom, ab etwa 25 km hilft der Benziner
    const electric = Math.min(1, 25 / d.change);
    const values = { start: d.state - d.change, km: d.change, kwh: 18.5 * electric, fuel: 5.8 * (1 - electric) };
    for (const k of ['start', 'km', 'kwh', 'fuel'] as const) rows[k].push({ s: String(Math.round(values[k] * 10) / 10), lu: at / 1000 });
  }
  return rows;
}
