import { describe, expect, it } from 'vitest';
import {
  StatRow,
  derivedPrice,
  hourBars,
  joinRows,
  lastReading,
  meanSteps,
  meterGaps,
  powerBill,
  chargeSessions,
  powerTariffs,
  powerUsage,
  spotHours,
  spotPrice,
  spotSlots,
  statPrices,
  tariffAt,
  usageCost,
  wattLevel,
} from './power.calc';

const H = 3_600_000;
const at = (d: number, h = 0) => new Date(2026, 10, d, h).getTime();
const row = (start: number, len: number, state: number, change: number): StatRow => ({
  start,
  end: start + len,
  state,
  change,
});

describe('powerUsage', () => {
  const days = [row(at(8), 24 * H, 100, 4), row(at(9), 24 * H, 106, 6)];
  const now = new Date(2026, 10, 10, 12);

  it('rechnet heute ab dem Stand von Mitternacht', () => {
    const u = powerUsage(days, 109, now);
    expect(u.today).toBeCloseTo(3);
  });
  it('nimmt ohne Stand vor dem Monat den ersten bekannten', () => {
    expect(powerUsage(days, 109, now).month).toBeCloseTo(13);
  });
  it('rechnet aufs Jahr hoch, erst ab einem Tag', () => {
    const u = powerUsage(days, 109, now);
    expect(u.days).toBe(1);
    expect(u.perYear).toBeCloseTo((9 / 1.5) * 365);
    expect(powerUsage([row(at(10), H, 100, 1)], 101, now).perYear).toBeNull();
  });
});

describe('hourBars', () => {
  it('fuellt die laufende Stunde aus dem Zaehlerstand', () => {
    const now = new Date(2026, 10, 10, 2, 30);
    const b = hourBars([row(at(10, 0), H, 10, 0.5), row(at(10, 1), H, 10.3, 0.3)], 10.5, now);
    expect(b.slice(0, 4).map((v) => (v === null ? null : Math.round(v * 10) / 10))).toEqual([
      0.5,
      0.3,
      0.2,
      null,
    ]);
  });
});

describe('joinRows', () => {
  const p = (t: number, w = t) => ({ t, w });
  it('haengt das Neue an und ersetzt, was sich ueberschneidet', () => {
    expect(joinRows([p(1), p(5), p(8)], [p(6, 60), p(9)], 0)).toEqual([p(1), p(5), p(6, 60), p(9)]);
  });
  it('laesst weg, was vor dem Beginn liegt, und behaelt alles, wenn nichts Neues kam', () => {
    expect(joinRows([p(1), p(5)], [], 3)).toEqual([p(5)]);
  });
});

describe('derivedPrice', () => {
  it('teilt Kosten durch Verbrauch', () => {
    expect(derivedPrice([row(1, H, 5, 10)], [row(1, H, 3, 3)])).toBeCloseTo(0.3);
  });
  it('braucht mindestens eine kWh', () => {
    expect(derivedPrice([row(1, H, 5, 0.5)], [row(1, H, 1, 0.2)])).toBeNull();
  });
});

describe('powerBill', () => {
  it('stellt Kosten dem Abschlag gegenueber', () => {
    const b = powerBill(2000, 0.3, 120, 70);
    expect(b.cost).toBeCloseTo(720);
    expect(b.balance).toBeCloseTo(120);
    expect(b.fit).toBe(60);
  });
});

describe('meanSteps', () => {
  it('mittelt je Abschnitt nach Zeit und laesst Abschnitte ohne Messwert weg', () => {
    const t0 = at(10);
    const M = 60_000;
    const out = meanSteps(
      [
        { t: t0 + 5 * M, w: 100 },
        { t: t0 + 7 * M, w: 400 },
      ],
      t0,
      t0 + 15 * M,
      5 * M,
    );
    expect(out.map((p) => p.w)).toEqual([280, 400]);
    expect(out[0].t).toBe(t0 + 7.5 * M);
  });
});

describe('meterGaps', () => {
  it('macht aus nicht erreichbar eine Luecke, in der der letzte Wert nicht weiter gilt', () => {
    const t0 = at(10);
    const M = 60_000;
    const { points, gaps } = meterGaps([
      { t: t0, w: 393 },
      { t: t0 + 5 * M, w: NaN },
      { t: t0 + 20 * M, w: 120 },
      { t: t0 + 25 * M, w: NaN },
    ]);
    expect(points.map((p) => p.w)).toEqual([393, 120]);
    expect(gaps).toEqual([
      { from: t0 + 5 * M, to: t0 + 20 * M },
      { from: t0 + 25 * M, to: Infinity },
    ]);
    expect(meanSteps(points, t0, t0 + 30 * M, 5 * M, gaps).map((p) => p.w)).toEqual([393, 120]);
  });
});

describe('chargeSessions', () => {
  it('fasst Stunden mit Laden zusammen, eine Stunde Pause eingeschlossen, neueste zuerst', () => {
    const t0 = at(9, 21);
    const row = (h: number, change: number) => ({
      start: t0 + h * H,
      end: t0 + (h + 1) * H,
      change,
    });
    const s = chargeSessions([
      row(0, 1.5),
      row(1, 2.3),
      row(2, 0),
      row(3, 2.0),
      row(10, 0.05),
      row(20, 2.2),
    ]);
    expect(s).toHaveLength(2);
    expect(s[1]).toEqual({ from: t0, to: t0 + 4 * H, kwh: 5.8 });
    expect(s[0].kwh).toBeCloseTo(2.2);
  });
});

describe('wattLevel', () => {
  it('Stufen wie auf der Energie-Seite', () => {
    expect(wattLevel(169)).toBe('low');
    expect(wattLevel(300)).toBe('mid');
    expect(wattLevel(1500)).toBe('high');
    expect(wattLevel(2400)).toBe('peak');
  });
});

describe('Tarife', () => {
  const tariffs = powerTariffs({
    tariffs: [
      { from: '2026-11-10', price: 0.3, base: 150, prepayment: 70 },
      { from: '2020-01-01', price: 0.2, base: 120, prepayment: 60 },
    ],
  });

  it('liest den alten einzelnen Tarif als einen seit jeher', () => {
    expect(powerTariffs({ price: 0.25, base: 100, prepayment: 50 })).toEqual([
      { from: '', price: 0.25, base: 100, prepayment: 50 },
    ]);
    expect(powerTariffs(undefined)).toEqual([{ from: '', price: 0, base: 0, prepayment: 0 }]);
  });

  it('sortiert nach Beginn, der erste gilt seit jeher', () => {
    expect(tariffs.map((t) => t.from)).toEqual(['', '2026-11-10']);
  });

  it('nimmt den Tarif, der an dem Tag galt, ab 0 Uhr', () => {
    expect(tariffAt(tariffs, at(9, 23))?.price).toBe(0.2);
    expect(tariffAt(tariffs, at(10, 0))?.price).toBe(0.3);
  });

  it('teilt die Kosten am Tarifbeginn', () => {
    const days = [
      row(at(8), 24 * H, 100, 4),
      row(at(9), 24 * H, 106, 6),
      row(at(10), 24 * H, 110, 4),
    ];
    const price = (t: number) => tariffAt(tariffs, t)!.price;
    // 8. bis 10.: 10 kWh zu 20 ct, danach bis jetzt 4 + 2 kWh zu 30 ct
    expect(usageCost(days, 112, at(8), at(11, 12), tariffs, price)).toBeCloseTo(10 * 0.2 + 6 * 0.3);
  });
});

describe('lastReading', () => {
  it('nimmt den Stand der spaetesten Zeile, ob Tag oder Stunde', () => {
    const rows: StatRow[] = [
      { start: 0, end: 10, state: 100, change: 1 },
      { start: 20, end: 30, state: null, change: 0 },
      { start: 5, end: 25, state: 104, change: 4 },
    ];
    expect(lastReading(rows)).toBe(104);
  });
  it('ohne Stand null', () => {
    expect(lastReading([])).toBeNull();
  });
});

describe('dynamischer Tarif', () => {
  it('rechnet jede Stunde zu ihrem Preis, aeltere Tage je Tag, den Rest bis jetzt zum Preis jetzt', () => {
    const tariffs = powerTariffs({
      tariffs: [
        { from: '', price: 0.3, base: 0, prepayment: 0 },
        { from: '2026-11-10', price: 0, base: 0, prepayment: 0, dynamic: true, markup: 0.2 },
      ],
    });
    expect(tariffs[1].dynamic).toBe(true);
    const rows = [
      row(at(9), 24 * H, 100, 5),
      row(at(10), 24 * H, 103, 3),
      row(at(10, 0), H, 101, 1),
      row(at(10, 1), H, 103, 2),
    ];
    const price = (t: number) =>
      t < at(10) ? 0.3 : t === at(10, 0) ? 0.1 : t === at(10, 1) ? 0.5 : 0.4;
    // 9.: fest 2 kWh bis Mitternacht nicht im Zeitraum; ab 10.: Stunde 0 zu 0,10, Stunde 1 zu 0,50, danach 1 kWh zu 0,40
    expect(usageCost(rows, 104, at(10), at(10, 3), tariffs, price)).toBeCloseTo(0.1 + 1 + 0.4);
  });

  it('liest EPEX Spot und Nordpool und mittelt je Stunde', () => {
    const iso = (h: number, m = 0) => new Date(at(10, h) + m * 60_000).toISOString();
    const epex = spotSlots({
      data: [0, 15, 30, 45].map((m) => ({
        start_time: iso(1, m),
        end_time: iso(1, m + 15),
        price_per_kwh: m / 100,
      })),
    });
    expect(epex).toHaveLength(4);
    expect(spotHours(epex).get(at(10, 1))).toBeCloseTo(0.225);
    const nordpool = spotSlots({
      raw_today: [{ start: iso(2), end: iso(3), value: 0.1 }],
      raw_tomorrow: [],
    });
    expect(nordpool).toEqual([{ from: at(10, 2), to: at(10, 3), eur: 0.1 }]);
    expect(spotSlots(undefined)).toEqual([]);
  });

  it('Endpreis ist Boersenpreis mit Mehrwertsteuer plus Aufschlag', () => {
    expect(spotPrice(0.1, 0.2, 0.19)).toBeCloseTo(0.319);
  });

  it('Preis aus der Kostenstatistik nur mit genug Verbrauch', () => {
    const p = statPrices(
      [row(1, H, 0, 2), row(2, H, 0, 0.01)],
      [row(1, H, 0, 0.6), row(2, H, 0, 0.01)],
    );
    expect(p.get(1)).toBeCloseTo(0.3);
    expect(p.has(2)).toBe(false);
  });
});
