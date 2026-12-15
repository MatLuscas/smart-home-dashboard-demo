export interface Point { t: number; v: number }
export interface Range { t: number; lo: number; hi: number }

/** Zwei Sensoren im selben Raum: Linie in der Mitte, Flaeche dazwischen. Der letzte Wert gilt jeweils, bis der naechste kommt. */
export function combine(first: Point[], second: Point[]): { points: Point[]; ranges: Range[] } {
  if (!second.length) return { points: first, ranges: [] };
  const times = [...new Set([...first, ...second].map((p) => p.t))].sort((a, b) => a - b);
  const points: Point[] = []; const ranges: Range[] = [];
  let i = 0; let j = 0; let a: number | undefined; let b: number | undefined;
  for (const t of times) {
    while (i < first.length && first[i].t <= t) a = first[i++].v;
    while (j < second.length && second[j].t <= t) b = second[j++].v;
    if (a !== undefined && b !== undefined) {
      points.push({ t, v: (a + b) / 2 });
      ranges.push({ t, lo: Math.min(a, b), hi: Math.max(a, b) });
    } else if (a !== undefined) points.push({ t, v: a });
  }
  return { points, ranges };
}

/** Ein Sensor meldet nur Aenderungen: der letzte Wert gilt bis jetzt, sonst endet eine Kurve frueher als die andere */
export function untilNow(c: { points: Point[]; ranges: Range[] }) {
  const t = Date.now();
  const p = c.points.at(-1); const r = c.ranges.at(-1);
  return { points: p ? [...c.points, { t, v: p.v }] : c.points, ranges: r ? [...c.ranges, { ...r, t }] : c.ranges };
}

export interface Tick { t: number; label: string; major: boolean }

const HOUR = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const WEEKDAY = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const DATE = new Intl.DateTimeFormat('de-DE', { day: '2-digit', month: '2-digit' });

/**
 * Marken auf der Zeitachse an vollen Stunden und Tagen, nach Ortszeit gerechnet, damit die Zeitumstellung sie nicht verschiebt.
 * 3 Stunden jede Stunde, 6 Stunden alle 2 Stunden, 24 Stunden alle 6 Stunden, Mitternacht dabei mit dem Wochentag. 7 Tage jede Mitternacht, 30 Tage jeder Montag.
 */
export function timeTicks(from: number, to: number, days: number): Tick[] {
  const ticks: Tick[] = [];
  const d = new Date(from);
  d.setHours(0, 0, 0, 0);
  const hours = days * 24 <= 3 ? 1 : days * 24 <= 6 ? 2 : days === 1 ? 6 : 24;
  for (; d.getTime() <= to; d.setHours(d.getHours() + hours, 0, 0, 0)) {
    const t = d.getTime();
    if (t < from) continue;
    const midnight = d.getHours() === 0;
    if (days <= 1) ticks.push({ t, label: midnight ? WEEKDAY.format(t).replace('.', '') : HOUR.format(t), major: midnight });
    else if (days <= 7) ticks.push({ t, label: WEEKDAY.format(t).replace('.', ''), major: true });
    else if (d.getDay() === 1) ticks.push({ t, label: DATE.format(t), major: true });
  }
  return ticks;
}
