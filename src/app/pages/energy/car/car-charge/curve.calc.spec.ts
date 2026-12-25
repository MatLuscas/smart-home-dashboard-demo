import { describe, expect, it } from 'vitest';
import { chargeCurve, lastCharge } from './curve.calc';

const MIN = 60_000;

describe('Ladekurve', () => {
  it('ist ohne Laden leer', () => {
    expect(lastCharge([], 0)).toBeNull();
    expect(lastCharge([{ t: 0, kw: 0 }], MIN)).toBeNull();
  });
  it('nimmt nur den letzten Vorgang und laeuft bis jetzt', () => {
    const c = lastCharge([{ t: 0, kw: 7 }, { t: 10 * MIN, kw: 0 }, { t: 20 * MIN, kw: 11 }], 50 * MIN)!;
    expect(c.points).toEqual([{ t: 20 * MIN, kw: 11 }]);
    expect(c.end).toBe(50 * MIN);
  });
  it('endet, wo die Leistung auf null fiel', () => {
    expect(lastCharge([{ t: 0, kw: 11 }, { t: 30 * MIN, kw: 0 }, { t: 40 * MIN, kw: 0 }], 90 * MIN)!.end).toBe(30 * MIN);
  });
  it('zeichnet Stufen und nennt Dauer, Spitze und Menge', () => {
    const c = chargeCurve({ points: [{ t: 0, kw: 11 }, { t: 45 * MIN, kw: 9 }], end: 90 * MIN });
    expect(c.time).toBe('1 h 30 min');
    expect(c.peak).toBe('11,0 kW');
    expect(c.kwh).toBe('15,0 kWh');
    expect(c.line).toContain('H100.0');
    expect(c.area.endsWith('V100 H0 Z')).toBe(true);
  });
});
