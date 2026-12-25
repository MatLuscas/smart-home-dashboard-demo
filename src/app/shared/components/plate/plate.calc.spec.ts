import { describe, expect, it } from 'vitest';
import { PLATE, huBadge, plateLayout } from './plate.calc';

describe('plateLayout', () => {
  it('teilt Ort, Buchstaben und Ziffern und bleibt auf dem Schild', () => {
    const p = plateLayout('AB CD 1234');
    expect([p.town.text, p.letters.text, p.digits.text]).toEqual(['AB', 'CD', '1234']);
    const one = plateLayout('A CD 1234');
    expect(one.town.x).toBeGreaterThan(PLATE.euro);
    expect(one.digits.x + 4 * PLATE.digit).toBeLessThan(PLATE.width);
  });
});

describe('huBadge', () => {
  it('waehlt die Farbe nach dem Jahr', () => {
    expect(['2026-01', '2027-01', '2028-01', '2029-01', '2030-01', '2031-01'].map((d) => huBadge(d)?.color))
      .toEqual(['blue', 'yellow', 'brown', 'pink', 'green', 'orange']);
  });
  it('dreht den Monat nach oben und bleibt ohne Datum leer', () => {
    expect(huBadge('2027-12')?.turn).toBe(0);
    expect(huBadge('2027-03')).toEqual({ color: 'yellow', year: '27', turn: 90 });
    expect(huBadge('')).toBeNull();
  });
});
