import { describe, expect, it } from 'vitest';
import { METERS, PastBill } from '../../../core/config';
import { withSums } from '../../../core/meters.calc';
import { buildHistory, compareBills } from './utilities.calc';

describe('buildHistory', () => {
  const water = METERS.find((m) => m.id === 'wohnung:kaltwasser')!;
  const at = (y: number, m: number) => new Date(y, m - 1, 1, 12).getTime();

  it('zeigt die neueste Ablesung zuerst, mit Verbrauch', () => {
    const h = buildHistory(
      water,
      withSums([
        { t: at(2026, 1), state: 10, sum: 0 },
        { t: at(2026, 2), state: 11.55, sum: 0 },
      ]),
      {},
      null,
    );
    expect(h.rows[0].stand).toBe('11,550');
    expect(h.rows[0].used).toBe('1,550 m³');
    expect(h.rows[1].used).toBe('–');
  });
  it('kommt mit einer einzigen Ablesung zurecht', () => {
    const h = buildHistory(water, withSums([{ t: at(2026, 1), state: 10, sum: 0 }]), {}, null);
    expect(h.charts).toEqual([]);
  });
});

describe('compareBills', () => {
  const half: PastBill = { year: 2024, from: 7, to: 12, prepaid: 600, costs: [{ name: 'Wasser', cost: 60 }, { name: 'Alt', cost: 6 }], prices: [{ name: 'Wasser', unit: '€/m³', price: 2 }] };
  const full: PastBill = { year: 2025, from: 1, to: 12, prepaid: 100, costs: [{ name: 'Wasser', cost: 180 }], prices: [{ name: 'Wasser', unit: '€/m³', price: 1.5 }] };

  it('rechnet auf den Monat um, auch bei einem halben Jahr', () => {
    const c = compareBills([full, half])!;
    expect(c.costs[0]).toMatchObject({ name: 'Wasser', values: ['10,00', '15,00'], change: '+50 %', up: true });
    expect(c.costs.at(-1)).toMatchObject({ name: 'Gesamt', values: ['11,00', '15,00'] });
    expect(c.prices[0]).toMatchObject({ change: '−25 %', down: true });
  });
  it('zeigt Ergebnis und Zeitraum', () => {
    const [a, b] = compareBills([half, full])!.years;
    expect(a).toMatchObject({ year: 2024, result: '534,00 €', gain: true });
    expect(a.span).not.toBe('');
    expect(b).toMatchObject({ result: '80,00 €', gain: false, span: '' });
  });
  it('laesst die Veraenderung offen, wenn ein Posten fehlt', () => {
    expect(compareBills([half, full])!.costs[1]).toMatchObject({ values: ['1,00', '–'], change: '–' });
  });
  it('braucht zwei Abrechnungen', () => {
    expect(compareBills([full])).toBeNull();
  });
});
