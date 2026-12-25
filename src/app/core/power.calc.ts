/**
 * Anzeige des Stroms: Verbrauch, Stunden, Preis und Abschlag. Die Aufteilung auf die Verbraucher rechnet HA
 * (tools/ha/custom_components/wohnung_strom).
 */

/** Eine Zeile aus recorder/statistics_during_period: `state` ist der Zaehlerstand am Ende, `change` der Verbrauch im Zeitraum. */
export interface StatRow { start: number; end: number; state: number | null; change: number | null }

import type { PowerTariff } from './config';

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** Zaehlerstand zu einem Zeitpunkt: Stand am Ende der letzten Zeile davor, sonst der erste bekannte Stand. */
export function stateAt(rows: StatRow[], t: number) {
  let base: number | null = null;
  for (const r of rows) if (r.end <= t && r.state !== null) base = r.state;
  if (base !== null) return base;
  const first = rows.find((r) => r.state !== null);
  return first ? first.state! - (first.change ?? 0) : null;
}

/** Letzter Zaehlerstand der Statistik (Stunden- und Tageszeilen gemischt), null ohne Stand */
export function lastReading(rows: StatRow[]) {
  let best: StatRow | null = null;
  for (const r of rows) if (r.state !== null && (!best || r.end > best.end)) best = r;
  return best?.state ?? null;
}

/**
 * Verbrauch heute, im Monat und im Jahr bis jetzt, dazu die Hochrechnung aufs Jahr aus allem, was da ist
 * (erst ab einem Tag Verlauf, kuerzer waere nur die Tageszeit hochgerechnet). `rows` sind Tages- und Stundenzeilen gemischt.
 */
/** Leistung jetzt in Stufen fuer die Farbe: bis 300 W gruen, bis 1 kW gelb, bis 2 kW orange, darueber rot (Klassen watt-* in _shared.scss) */
export function wattLevel(w: number): 'low' | 'mid' | 'high' | 'peak' {
  return w < 300 ? 'low' : w < 1000 ? 'mid' : w < 2000 ? 'high' : 'peak';
}

export function powerUsage(rows: StatRow[], reading: number, now: Date) {
  const sorted = [...rows].sort((a, b) => a.end - b.end);
  const since = (t: number) => {
    const base = stateAt(sorted, t);
    return base === null ? null : Math.max(0, reading - base);
  };
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const month = new Date(day); month.setDate(1);
  const year = new Date(month); year.setMonth(0);
  const first = sorted.find((r) => r.state !== null);
  const days = first ? (now.getTime() - first.end) / DAY : 0;
  return {
    today: since(day.getTime()), month: since(month.getTime()), year: since(year.getTime()),
    perYear: first && days >= 1 ? ((reading - first.state!) / days) * 365 : null,
    days: Math.floor(days),
  };
}

/** Verbrauch je Stunde heute; die laufende Stunde aus dem aktuellen Zaehlerstand, spaetere bleiben null. */
export function hourBars(hours: StatRow[], reading: number, now: Date): (number | null)[] {
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const out: (number | null)[] = new Array(24).fill(null);
  for (const r of hours) if (r.start >= day.getTime()) out[new Date(r.start).getHours()] = Math.max(0, r.change ?? 0);
  const last = [...hours].reverse().find((r) => r.state !== null);
  const h = now.getHours();
  if (last && out[h] === null) out[h] = Math.max(0, reading - last.state!);
  return out;
}

/** Preis je kWh aus der Kostenstatistik des HA-Energie-Dashboards, nur wenn genug Verbrauch dahintersteht. */
export function derivedPrice(energy: StatRow[], cost: StatRow[]) {
  const costs = new Map(cost.map((r) => [r.start, r.change ?? 0]));
  let kwh = 0; let eur = 0;
  for (const r of energy) {
    const c = costs.get(r.start);
    if (c === undefined || r.change === null) continue;
    kwh += r.change; eur += c;
  }
  return kwh >= 1 && eur > 0 ? eur / kwh : null;
}

/** Tag eines Zeitpunkts als JJJJ-MM-TT in Ortszeit, wie `from` der Tarife */
export function dayKey(t: number) {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Beginn eines Tarifs in ms (0 Uhr Ortszeit); leer: seit jeher */
export function tariffStart(from: string) {
  if (!from) return -Infinity;
  const [y, m, d] = from.split('-').map(Number);
  return new Date(y, m - 1, d).getTime();
}

/**
 * Tarife aus der Speicherung: frueher ein einzelner `{ price, base, prepayment }`, jetzt `tariffs` nach Beginn sortiert.
 * Der frueheste gilt immer seit jeher, damit jeder Zeitpunkt einen Tarif hat.
 */
export function powerTariffs(raw: unknown): PowerTariff[] {
  const r = (raw ?? {}) as Partial<{ tariffs: PowerTariff[]; price: number; base: number; prepayment: number }>;
  const list = r.tariffs?.length
    ? r.tariffs.map((t): PowerTariff => ({
      from: t.from ?? '', price: t.price ?? 0, base: t.base ?? 0, prepayment: t.prepayment ?? 0,
      ...(t.dynamic ? { dynamic: true, markup: t.markup ?? 0 } : {}),
    }))
    : [{ from: '', price: r.price ?? 0, base: r.base ?? 0, prepayment: r.prepayment ?? 0 }];
  list.sort((a, b) => a.from.localeCompare(b.from));
  list[0] = { ...list[0], from: '' };
  return list;
}

/** Tarif, der zum Zeitpunkt `t` gilt: der letzte, der bis dahin begonnen hat */
export function tariffAt(tariffs: PowerTariff[], t: number): PowerTariff | null {
  let hit: PowerTariff | null = null;
  for (const x of tariffs) if (tariffStart(x.from) <= t) hit = x;
  return hit ?? tariffs[0] ?? null;
}

/**
 * Kosten des Verbrauchs von `from` bis jetzt aus den Zaehlerstaenden, Stueck fuer Stueck zum Preis, der jeweils galt:
 * an jedem Tarifbeginn dazwischen wird geteilt. Bei einem dynamischen Tarif zaehlt jede Stunde (aeltere Tage je Tag) zu
 * ihrem eigenen Preis.
 */
export function usageCost(rows: StatRow[], reading: number, from: number, now: number, tariffs: PowerTariff[], price: (t: number) => number) {
  const sorted = [...rows].sort((a, b) => a.end - b.end);
  const cuts = [from, ...tariffs.map((x) => tariffStart(x.from)).filter((t) => t > from && t < now), now];
  let eur = 0; let any = false;
  for (let i = 0; i < cuts.length - 1; i++) {
    if (tariffAt(tariffs, cuts[i])?.dynamic) {
      const v = rowsCost(sorted, reading, cuts[i], cuts[i + 1], now, price);
      if (v !== null) { any = true; eur += v; }
      continue;
    }
    const a = stateAt(sorted, cuts[i]);
    const b = i === cuts.length - 2 ? reading : stateAt(sorted, cuts[i + 1]);
    if (a === null || b === null) continue;
    any = true;
    eur += Math.max(0, b - a) * price(cuts[i]);
  }
  return any ? eur : null;
}

/**
 * Kosten von `a` bis `b` aus den feinsten Zeilen (Stunden, Tage nur, wo keine Stunden sind), jede zum Preis ihres Beginns;
 * was nach der letzten Zeile bis jetzt dazukam, aus dem Zaehlerstand zum Preis jetzt. Null ohne Zeilen.
 */
export function rowsCost(rows: StatRow[], reading: number, a: number, b: number, now: number, price: (t: number) => number) {
  const hours = rows.filter((r) => r.end - r.start <= HOUR);
  const fine = [...hours, ...rows.filter((r) => r.end - r.start > HOUR && !hours.some((h) => h.start >= r.start && h.start < r.end))];
  let eur = 0; let any = false; let last = -Infinity;
  for (const r of fine) {
    if (r.change === null) continue;
    const end = Math.min(r.end, now);
    last = Math.max(last, end);
    const lo = Math.max(a, r.start); const hi = Math.min(b, end);
    if (hi <= lo || end <= r.start) continue;
    any = true;
    eur += Math.max(0, r.change) * ((hi - lo) / (end - r.start)) * price(r.start);
  }
  if (b >= now && last > -Infinity && last < now) {
    const s = stateAt([...rows].sort((x, y) => x.end - y.end), Math.max(a, last));
    if (s !== null) { any = true; eur += Math.max(0, reading - s) * price(now); }
  }
  return any ? eur : null;
}

/** Ein Abschnitt des Boersenpreises: von, bis (ms) und Preis in €/kWh netto */
export interface SpotSlot { from: number; to: number; eur: number }

/**
 * Abschnitte aus den Attributen der Preis-Entitaet: EPEX Spot (`data` mit start_time, end_time, price_per_kwh) oder
 * Nordpool (`raw_today` und `raw_tomorrow` mit start, end, value), nach Beginn sortiert
 */
export function spotSlots(attrs: Record<string, unknown> | undefined): SpotSlot[] {
  if (!attrs) return [];
  type Raw = Record<string, unknown>;
  const list = (k: string) => (Array.isArray(attrs[k]) ? (attrs[k] as Raw[]) : []);
  const slot = (from: unknown, to: unknown, eur: unknown) => ({ from: Date.parse(String(from)), to: Date.parse(String(to)), eur: Number(eur) });
  const out = list('data').length
    ? list('data').map((x) => slot(x['start_time'], x['end_time'], x['price_per_kwh']))
    : [...list('raw_today'), ...list('raw_tomorrow')].map((x) => slot(x['start'], x['end'], x['value']));
  return out.filter((x) => !isNaN(x.from) && !isNaN(x.to) && x.to > x.from && !isNaN(x.eur)).sort((a, b) => a.from - b.from);
}

/** Endpreis je kWh aus dem Boersenpreis: Mehrwertsteuer darauf, dazu der Aufschlag (brutto) */
export const spotPrice = (eur: number, markup: number, vat: number) => eur * (1 + vat) + markup;

/** Mittlerer Boersenpreis je Stunde (Schluessel: Beginn in ms), aus Viertelstunden nach ihrer Dauer gewichtet */
export function spotHours(slots: SpotSlot[]) {
  const sums = new Map<number, { eur: number; d: number }>();
  for (const s of slots) {
    for (let t = s.from; t < s.to; ) {
      const h = Math.floor(t / HOUR) * HOUR; const end = Math.min(s.to, h + HOUR);
      const x = sums.get(h) ?? { eur: 0, d: 0 };
      sums.set(h, { eur: x.eur + s.eur * (end - t), d: x.d + end - t });
      t = end;
    }
  }
  return new Map([...sums].map(([h, x]) => [h, x.eur / x.d]));
}

/** Preis je kWh aus der Kostenstatistik je Zeile (Schluessel: Beginn), nur wo genug Verbrauch dahintersteht */
export function statPrices(energy: StatRow[], cost: StatRow[]) {
  const kwh = new Map(energy.map((r) => [r.start, r.change ?? 0]));
  const out = new Map<number, number>();
  for (const c of cost) {
    const v = kwh.get(c.start);
    if (v !== undefined && v >= 0.05 && (c.change ?? 0) > 0) out.set(c.start, c.change! / v);
  }
  return out;
}

/** Hochrechnung gegen den Abschlag: Verbrauch mal Preis plus Grundpreis, gegen zwoelf Abschlaege. */
export function powerBill(perYear: number, price: number, base: number, prepayment: number) {
  const cost = perYear * price + base;
  const prepaid = prepayment * 12;
  return { energy: perYear * price, cost, prepaid, balance: prepaid - cost, fit: Math.ceil(cost / 12) };
}

/** Ein Messpunkt der Leistung: ab `t` (ms) gilt `w` Watt bis zum naechsten Punkt. */
export interface PowerPoint { t: number; w: number }

/** Zeit, in der der Zaehler nicht erreichbar war; eine offene bis `Infinity` */
export interface Gap { from: number; to: number }

/** Verlauf ab `start`: `old`, ab der ersten Zeile von `next` deren Zeilen. Beide nach Zeit geordnet */
export function joinRows(old: PowerPoint[], next: PowerPoint[], start: number) {
  const cut = next[0]?.t ?? Infinity;
  return [...old.filter((x) => x.t >= start && x.t < cut), ...next];
}

/**
 * Messwerte und Luecken aus dem Verlauf, wie meter_gaps in wohnung_strom: ein Wert NaN (nicht erreichbar) beginnt eine
 * Luecke, der naechste Wert beendet sie. Sonst hielte sich der letzte Wert bis dahin.
 */
export function meterGaps(rows: PowerPoint[]) {
  const points: PowerPoint[] = []; const gaps: Gap[] = [];
  let start: number | null = null;
  for (const r of rows) {
    if (isNaN(r.w)) { start ??= r.t; continue; }
    if (start !== null && r.t > start) gaps.push({ from: start, to: r.t });
    start = null;
    points.push(r);
  }
  if (start !== null) gaps.push({ from: start, to: Infinity });
  return { points, gaps };
}

/** Wie lange `from` bis `to` in Luecken liegt */
export function gapTime(gaps: Gap[], from: number, to: number) {
  return gaps.reduce((a, g) => a + Math.max(0, Math.min(to, g.to) - Math.max(from, g.from)), 0);
}

/** Zeitlich gewichtetes Mittel der Leistung je `step` ms von `from` bis `end`; Abschnitte ohne Messwert fehlen, die Zeit in `gaps` zaehlt nicht. */
export function meanSteps(points: PowerPoint[], from: number, end: number, step: number, gaps: Gap[] = []) {
  const out: PowerPoint[] = [];
  let i = 0;
  for (let t = from; t < end; t += step) {
    const to = Math.min(end, t + step);
    while (i + 1 < points.length && points[i + 1].t <= t) i++;
    let ws = 0; let d = 0;
    for (let k = i; k < points.length && points[k].t < to; k++) {
      const a = Math.max(t, points[k].t); const b = Math.min(to, points[k + 1]?.t ?? to);
      const x = b - a - (gaps.length ? gapTime(gaps, a, b) : 0);
      if (x > 0) { ws += points[k].w * x; d += x; }
    }
    if (d > 0) out.push({ t: (t + to) / 2, w: ws / d });
  }
  return out;
}

/** Grundlast: die Leistung, unter der das Zehntel der Zeit mit dem geringsten Verbrauch liegt. */
export function baseLoad(points: PowerPoint[], end: number) {
  const spans = points.map((p, i) => ({ w: p.w, d: (points[i + 1]?.t ?? end) - p.t })).filter((s) => s.d > 0).sort((a, b) => a.w - b.w);
  const total = spans.reduce((s, x) => s + x.d, 0);
  let acc = 0;
  for (const s of spans) if ((acc += s.d) >= total * 0.1) return s.w;
  return 0;
}

/**
 * Ladevorgaenge aus kWh je Stunde: aufeinanderfolgende Stunden mit mindestens `minKwh`, eine Stunde Pause gehoert noch dazu.
 * Neueste zuerst.
 */
export function chargeSessions(rows: { start: number; end: number; change: number | null }[], minKwh = 0.1) {
  const out: { from: number; to: number; kwh: number }[] = [];
  for (const r of [...rows].sort((a, b) => a.start - b.start)) {
    const v = r.change ?? 0;
    if (v < minKwh) continue;
    const last = out[out.length - 1];
    if (last && r.start - last.to <= 3_600_000) { last.to = r.end; last.kwh += v; } else out.push({ from: r.start, to: r.end, kwh: v });
  }
  return out.reverse();
}
