import type { PowerPoint } from './power.calc';

/** Markierung „kein Geraet“: der Bereich gehoert niemandem, auch keiner Regel */
export const NO_LOAD = 'none';

/** Ein Heizblock oder sonst ein Stueck am Stueck mit deutlich mehr Leistung: Dauer in Minuten, Leistung ueber der Grundlast */
export interface Block { min: number; w: number }

/**
 * Ein von Hand zugeordneter Bereich. `load` ist die Verbraucher-ID oder NO_LOAD. Die Bloecke werden beim Markieren
 * aus dem Verlauf gerechnet und mitgespeichert, denn HA loescht die einzelnen Messwerte nach ein paar Tagen; so bleibt
 * die Markierung als Beispiel fuer die Erkennung, auch wenn ihr Verlauf schon weg ist.
 */
export interface LoadMark { from: number; to: number; load: string; blocks: Block[]; gapMin: number; kwh: number; at: number }

/** Ab dieser Leistung ueber der Grundlast zaehlt ein Stueck als Block */
export const BLOCK_W = 300;
/** Kuerzere Pausen gehoeren zum Block (die Spuelmaschine setzt 80 s aus) */
const BLOCK_GAP_MS = 120_000;
/** Kuerzere Bloecke sind Spitzen, kein Muster */
const BLOCK_MIN_MS = 2 * 60_000;

/** Bloecke ueber `BLOCK_W` von `from` bis `to`, mit der Leistung `left(i)` ueber der Grundlast fuer den Abschnitt i */
export function findBlocks(spans: { from: number; to: number; left: number }[], from = -Infinity, to = Infinity) {
  const out: { from: number; to: number; parts: number[] }[] = [];
  let cur: { from: number; to: number; parts: number[] } | null = null;
  spans.forEach((s, i) => {
    if (s.to <= from || s.from >= to) return;
    if (s.left >= BLOCK_W) {
      if (cur && s.from - cur.to <= BLOCK_GAP_MS) { cur.to = s.to; cur.parts.push(i); } else {
        if (cur) out.push(cur);
        cur = { from: s.from, to: s.to, parts: [i] };
      }
    }
  });
  if (cur) out.push(cur);
  return out.filter((b) => b.to - b.from >= BLOCK_MIN_MS);
}

/** Zeitlich gewichteter Median der Leistung in einem Block */
export function blockLevel(spans: { from: number; to: number; left: number }[], parts: number[]) {
  const xs = parts.map((i) => ({ w: spans[i].left, d: spans[i].to - spans[i].from })).sort((a, b) => a.w - b.w);
  const total = xs.reduce((a, x) => a + x.d, 0);
  let acc = 0;
  for (const x of xs) if ((acc += x.d) >= total / 2) return x.w;
  return 0;
}

/** Markierung aus dem Verlauf rechnen: Bloecke, laengste Pause dazwischen und kWh ueber der Grundlast `baseW` */
export function makeMark(points: PowerPoint[], from: number, to: number, baseW: number, load: string): LoadMark {
  const spans = points.map((p, i) => ({ from: Math.max(p.t, from), to: Math.min(points[i + 1]?.t ?? to, to), left: Math.max(0, p.w - baseW) }))
    .filter((s) => s.to > s.from);
  const found = findBlocks(spans);
  const blocks = found.map((b) => ({ min: Math.round((b.to - b.from) / 6_000) / 10, w: Math.round(blockLevel(spans, b.parts)) }));
  const gapMin = found.slice(1).reduce((m, b, i) => Math.max(m, (b.from - found[i].to) / 60_000), 0);
  const kwh = spans.reduce((a, s) => a + (s.left * (s.to - s.from)) / 3_600_000 / 1000, 0);
  return { from, to, load, blocks, gapMin: Math.round(gapMin), kwh: Math.round(kwh * 1000) / 1000, at: Date.now() };
}

/** Ein gelernter Lauf eines Geraets: Hoehe ueber dem, was vorher lief, Dauer und Verbrauch */
export interface RunSample { at: number; w: number; min: number; kwh: number }
/** Ein gelernter Schaltvorgang einer Lampe: Sprung der Leistung und die Helligkeit dabei (0 bis 1, ohne Dimmer 1) */
export interface SwitchSample { at: number; w: number; b: number }

/** So viele Beispiele zaehlen, die aelteren fallen heraus; erst ab `LEARN_MIN` gilt der gelernte Wert (wie in HA, power.py) */
export const LEARN_LAST = 15;
export const LEARN_MIN = 5;

/** Median der letzten `LEARN_LAST` Werte, null unter `LEARN_MIN` */
export function learnedMedian(xs: number[]) {
  const last = xs.slice(-LEARN_LAST).sort((a, b) => a - b);
  if (last.length < LEARN_MIN) return null;
  const m = last.length >> 1;
  return last.length % 2 ? last[m] : (last[m - 1] + last[m]) / 2;
}

/**
 * Neue Beispiele anhaengen, hoechstens `keep` behalten. Liegt schon eines naeher als `near` ms, ist es derselbe Lauf
 * (sein Anfang kann sich zwischen zwei Rechnungen um Minuten verschieben) und kommt nicht doppelt.
 */
export function addSamples<T extends { at: number }>(list: T[], add: T[], keep = 20, near = 0) {
  const fresh = add.filter((x) => !list.some((y) => Math.abs(y.at - x.at) <= near));
  return [...list, ...fresh].sort((a, b) => a.at - b.at).slice(-keep);
}

/**
 * Hoehe eines Laufs ueber dem, was in der halben Stunde davor mindestens lief: der Median der Leistung, und zwar nur in
 * den Abschnitten ab `coreW` (bei der Waschmaschine der Heizblock, nicht die zwei Stunden Nachlauf). Dazu Dauer und
 * Verbrauch des ganzen Laufs ueber diesem Stand.
 */
export function runSample(points: PowerPoint[], from: number, to: number, coreW = 0): RunSample | null {
  const piece = (a: number, b: number) => points.map((p, i) => ({ w: p.w, d: Math.min(points[i + 1]?.t ?? b, b) - Math.max(p.t, a) })).filter((x) => x.d > 0);
  const before = piece(from - 30 * 60_000, from);
  const inside = piece(from, to);
  if (!before.length || !inside.length) return null;
  const q = (xs: { w: number; d: number }[], f: number) => {
    const s = [...xs].sort((a, b) => a.w - b.w); const total = s.reduce((a, x) => a + x.d, 0);
    let acc = 0;
    for (const x of s) if ((acc += x.d) >= total * f) return x.w;
    return 0;
  };
  const local = q(before, 0.1);
  const core = inside.filter((x) => x.w - local >= coreW);
  if (!core.length) return null;
  const w = q(core, 0.5) - local;
  const kwh = inside.reduce((a, x) => a + (Math.max(0, x.w - local) * x.d) / 3_600_000 / 1000, 0);
  return w > 0 ? { at: from, w: Math.round(w), min: Math.round((to - from) / 6_000) / 10, kwh: Math.round(kwh * 1000) / 1000 } : null;
}
