import { describe, expect, it } from 'vitest';
import { CostSettings, Meter } from './config';
import { bill, fixedTotal, implausible, monthly, perYear, prepaidIn, prepayRates, withSums } from './meters.calc';

const DAY = 86_400_000;
const at = (y: number, m: number, d: number) => new Date(y, m - 1, d, 12).getTime();
const costs = { persons: 2, fixed: [{ name: 'a', perYear: 10 }, { name: 'b', perYear: 5, perPerson: true }], prepayments: [{ from: '2024-08', amount: 180 }, { from: '2026-05', amount: 230 }] } as CostSettings;

describe('withSums', () => {
  it('summiert den Verbrauch und sortiert nach Zeit', () => {
    const r = withSums([{ t: 2, state: 15, sum: 0 }, { t: 1, state: 10, sum: 0 }]);
    expect(r.map((p) => p.sum)).toEqual([0, 5]);
  });
  it('zaehlt nach einem kleineren Stand ab 0 weiter (Zaehlertausch)', () => {
    const r = withSums([{ t: 1, state: 100, sum: 0 }, { t: 2, state: 3, sum: 0 }, { t: 3, state: 5, sum: 0 }]);
    expect(r.map((p) => p.sum)).toEqual([0, 3, 5]);
  });
});

describe('perYear', () => {
  it('rechnet aufs Jahr hoch', () => {
    const r = withSums([{ t: 0, state: 0, sum: 0 }, { t: 73 * DAY, state: 10, sum: 0 }]);
    expect(perYear(r)?.value).toBeCloseTo(50);
  });
  it('braucht mindestens eine Woche', () => {
    expect(perYear(withSums([{ t: 0, state: 0, sum: 0 }, { t: 3 * DAY, state: 1, sum: 0 }]))).toBeNull();
  });
});

describe('implausible', () => {
  const list = withSums(Array.from({ length: 13 }, (_, i) => ({ t: at(2025, i + 1, 1), state: 100 + i * 10, sum: 0 })));
  it('meldet einen kleineren Stand', () => {
    expect(implausible(list, at(2026, 2, 1), 12)).toBe('lower');
  });
  it('meldet einen Zahlendreher nach oben', () => {
    expect(implausible(list, at(2026, 2, 1), 2200)).toBe('jump');
  });
  it('laesst normale Werte durch', () => {
    expect(implausible(list, at(2026, 2, 1), 230)).toBeNull();
  });
  it('prueft eine erste Ablesung nicht', () => {
    expect(implausible([], at(2026, 1, 1), 1)).toBeNull();
  });
});

describe('Kosten', () => {
  it('rechnet Posten pro Person', () => {
    expect(fixedTotal(costs)).toBe(20);
  });
  it('wechselt die Vorauszahlung im richtigen Monat', () => {
    expect(prepaidIn(2026, costs)).toBe(4 * 180 + 8 * 230);
    expect(prepaidIn(2024, costs)).toBe(5 * 180);
  });
});

describe('monthly', () => {
  it('verteilt zwischen zwei Ablesungen gleichmaessig und markiert grobe Monate', () => {
    const list = withSums([{ t: at(2026, 1, 1), state: 0, sum: 0 }, { t: at(2026, 3, 31), state: 89, sum: 0 }]);
    const m = monthly(list, 3);
    expect(m.reduce((a, x) => a + x.value, 0)).toBeGreaterThan(50);
    expect(m.every((x) => x.rough)).toBe(true);
  });
  it('liefert ohne zwei Ablesungen nichts', () => {
    expect(monthly([])).toEqual([]);
  });
});

describe('bill', () => {
  const meters: Meter[] = [
    { id: 'w', name: 'Wasser', unit: 'm³', kind: 'water', icon: 'drop', decimals: 3 },
    { id: 'h', name: 'Heizung', unit: 'kWh', kind: 'heat', icon: 'thermo', decimals: 0 },
  ];
  const c = { waterPrice: 5, sewagePrice: 2, heatPrice: 0.2, persons: 2, fixed: [{ name: 'Muell', perYear: 120 }],
    prepayments: [{ from: '2025-01', amount: 100 }, { from: '2026-04', amount: 150 }] } as CostSettings;
  const year = (value: number) => withSums([{ t: 0, state: 0, sum: 0 }, { t: 365 * DAY, state: value, sum: 0 }]);

  it('stellt Kosten und Vorauszahlung gegenueber', () => {
    const b = bill(meters, { w: year(40), h: year(5000) }, c, 2026, 11)!;
    expect(b.lines.map((l) => Math.round(l.cost))).toEqual([280, 1000]);
    expect(b.cost).toBeCloseTo(1400);
    expect(b.prepaid).toBe(3 * 100 + 9 * 150);
    expect(b.balance).toBeCloseTo(250);
    expect(b.paid).toBe(3 * 100 + 8 * 150);
    expect(b.fit).toBe(117);
  });
  it('laesst Zaehler ohne Verlauf weg und gibt ohne Verbrauch nichts', () => {
    expect(bill(meters, { w: year(40) }, c, 2026, 1)!.lines).toHaveLength(1);
    expect(bill(meters, {}, c, 2026, 1)).toBeNull();
  });
  it('prepayRates nimmt je Monat die zuletzt gueltige Rate', () => {
    expect(prepayRates(2026, c).slice(2, 4)).toEqual([100, 150]);
  });
});
