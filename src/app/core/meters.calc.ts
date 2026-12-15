import { CostSettings, Meter } from './config';

export interface Reading { t: number; state: number; sum: number }

const DAY = 86_400_000;

export function withSums(points: Reading[]): Reading[] {
  const s = [...points].sort((a, b) => a.t - b.t);
  let sum = 0;
  return s.map((p, i) => {
    if (i) sum += p.state >= s[i - 1].state ? p.state - s[i - 1].state : p.state;
    return { ...p, sum: Math.round(sum * 1000) / 1000 };
  });
}

/** Verbrauch pro Jahr aus den letzten rund 12 Monaten (bei kuerzerem Verlauf aus allem, was da ist). */
export function perYear(list: Reading[]): { value: number; days: number } | null {
  if (list.length < 2) return null;
  const last = list[list.length - 1];
  let base = list[0];
  for (const p of list) if (p.t <= last.t - 365 * DAY) base = p;
  const days = (last.t - base.t) / DAY;
  if (days < 7) return null;
  return { value: ((last.sum - base.sum) / days) * 365, days: Math.round(days) };
}

export const daysSince = (t: number) => Math.floor((Date.now() - t) / DAY);

/** Preis pro Einheit eines Zaehlers. */
export const unitPrice = (m: Meter, c: CostSettings) => (m.kind === 'heat' ? c.heatPrice : c.waterPrice + c.sewagePrice);

export const fixedTotal = (c: CostSettings) => c.fixed.reduce((a, f) => a + f.perYear * (f.perPerson ? c.persons : 1), 0);

/** Vorauszahlung je Monat eines Kalenderjahrs, Januar zuerst. */
export function prepayRates(year: number, c: CostSettings) {
  const plan = [...c.prepayments].sort((a, b) => a.from.localeCompare(b.from));
  return Array.from({ length: 12 }, (_, i) => {
    const key = `${year}-${String(i + 1).padStart(2, '0')}`;
    return plan.filter((p) => p.from <= key).pop()?.amount ?? 0;
  });
}

/** Summe der Vorauszahlungen eines Kalenderjahrs. */
export const prepaidIn = (year: number, c: CostSettings) => prepayRates(year, c).reduce((a, b) => a + b, 0);

export interface BillLine { name: string; kind: Meter['kind']; unit: Meter['unit']; amount: number; price: number; cost: number }

/**
 * Erwartete Abrechnung eines Jahres: der Verbrauch der letzten zwoelf Monate zu den aktuellen Preisen, dazu die festen Posten,
 * gegen die Vorauszahlungen des Jahres. `paid` ist, was bis einschliesslich `month` (1 bis 12) schon bezahlt ist.
 */
export function bill(meters: Meter[], readings: Record<string, Reading[]>, c: CostSettings, year: number, month: number) {
  const lines: BillLine[] = meters.flatMap((m) => {
    const y = perYear(readings[m.id] ?? []);
    const price = unitPrice(m, c);
    return y && y.value > 0 ? [{ name: m.name, kind: m.kind, unit: m.unit, amount: y.value, price, cost: y.value * price }] : [];
  });
  const usage = lines.reduce((a, l) => a + l.cost, 0);
  if (!usage) return null;
  const fixed = fixedTotal(c);
  const rates = prepayRates(year, c);
  const prepaid = rates.reduce((a, b) => a + b, 0);
  const cost = usage + fixed;
  return {
    lines, usage, fixed, rates, prepaid, cost, balance: prepaid - cost,
    paid: rates.slice(0, month).reduce((a, b) => a + b, 0),
    /** Monatliche Vorauszahlung, die die erwarteten Kosten genau deckt */
    fit: Math.ceil(cost / 12),
  };
}

export interface MonthWeather { mean: number; hdd: number }
export interface MonthBar { key: string; label: string; title: string; value: number; days: number; rough: boolean }

/**
 * Verbrauch der letzten vollen Monate bis zur letzten Ablesung (ein angefangener Monat waere nur ein Stummel).
 * Zwischen zwei Ablesungen wird gleichmaessig pro Tag verteilt; `rough` markiert Monate aus Abstaenden ueber 45 Tage.
 */
export function monthly(list: Reading[], count = 12): MonthBar[] {
  if (list.length < 2) return [];
  const lastT = list[list.length - 1].t;
  const last = new Date(lastT);
  // Volle Monate: eine Ablesung am Monatsletzten zaehlt als Ende
  const anchor = new Date(last.getFullYear(), last.getMonth() + 1, 1).getTime() - lastT <= DAY ? 0 : -1;
  const months: { start: number; end: number; value: number; rough: boolean }[] = [];
  for (let i = count - 1; i >= 0; i--) {
    const start = new Date(last.getFullYear(), last.getMonth() + anchor - i, 1).getTime();
    const end = new Date(last.getFullYear(), last.getMonth() + anchor - i + 1, 1).getTime();
    if (start >= list[0].t - DAY) months.push({ start, end, value: 0, rough: false });
  }
  // Ablesungen liegen auf 12 Uhr; ein Stand vom Monatsletzten zaehlt als Monatsende, sonst rutscht ein halber Tag in den Folgemonat
  const end = (t: number) => {
    const d = new Date(t);
    const next = new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime();
    return next - t <= DAY ? next : t;
  };
  const points = list.map((r) => ({ ...r, t: end(r.t) }));
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i];
    const rate = (b.sum - a.sum) / (b.t - a.t);
    for (const m of months) {
      const overlap = Math.min(b.t, m.end) - Math.max(a.t, m.start);
      if (overlap <= 0) continue;
      m.value += rate * overlap;
      if (b.t - a.t > 45 * DAY) m.rough = true;
    }
  }
  return months.map((m) => {
    const d = new Date(m.start);
    return {
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`,
      label: d.toLocaleDateString('de-DE', { month: 'narrow' }),
      title: d.toLocaleDateString('de-DE', { month: 'long', year: 'numeric' }),
      value: m.value, days: Math.round((m.end - m.start) / DAY), rough: m.rough,
    };
  });
}

/**
 * Prueft eine neue Ablesung gegen die Reihe: `lower` gaelte als Zaehlertausch, `jump` waere mehr als
 * der dreifache Verbrauch, den die Zeit seit dem letzten Stand erwarten laesst.
 */
export function implausible(list: Reading[], t: number, state: number): 'lower' | 'jump' | null {
  const before = list.filter((r) => r.t < t).at(-1);
  if (!before) return null;
  if (state < before.state) return 'lower';
  const year = perYear(list);
  if (!year) return null;
  const expected = (year.value / 365) * Math.max(1, (t - before.t) / DAY);
  return state - before.state > expected * 3 && state - before.state > year.value / 12 ? 'jump' : null;
}
