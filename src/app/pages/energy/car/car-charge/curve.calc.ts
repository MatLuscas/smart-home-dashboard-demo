import { decimal } from '../../../../shared/utils/format';

export interface ChargePoint { t: number; kw: number }

/** Darunter gilt es nicht als Laden, sondern als Bereitschaft der Wallbox */
const MIN_KW = 0.2;
const HOUR = 3_600_000;

/** Der letzte Ladevorgang im Verlauf der Leistung: seine Punkte und das Ende (`now`, solange er laeuft); null ohne */
export function lastCharge(points: ChargePoint[], now: number) {
  let end = now;
  let to = points.length;
  while (to > 0 && points[to - 1].kw < MIN_KW) end = points[--to].t;
  let from = to;
  while (from > 0 && points[from - 1].kw >= MIN_KW) from--;
  return from === to ? null : { points: points.slice(from, to), end };
}

/** Ladekurve als Linie und Flaeche (Breite 200, Hoehe 100) mit Dauer, Spitze und Menge */
export function chargeCurve({ points, end }: { points: ChargePoint[]; end: number }) {
  const from = points[0].t;
  const span = Math.max(60_000, end - from);
  const peak = Math.max(...points.map((p) => p.kw));
  const x = (t: number) => ((Math.min(t, end) - from) / span) * 200;
  const y = (kw: number) => 100 - (kw / (peak * 1.1)) * 100;
  // Stufen: die Leistung gilt bis zum naechsten Wert
  let line = `M0 ${y(points[0].kw).toFixed(1)}`;
  for (const p of points.slice(1)) line += ` H${x(p.t).toFixed(1)} V${y(p.kw).toFixed(1)}`;
  line += ' H200';
  const kwh = points.reduce((a, p, i) => a + (p.kw * Math.max(0, (points[i + 1]?.t ?? end) - p.t)) / HOUR, 0);
  const mins = Math.round((end - from) / 60_000);
  return {
    from, end, line, area: `${line} V100 H0 Z`, peak: `${decimal(peak, 1)} kW`, kwh: `${decimal(kwh, 1)} kWh`,
    time: mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`,
  };
}
