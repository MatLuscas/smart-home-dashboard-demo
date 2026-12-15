import { describe, expect, it } from 'vitest';
import { sunTimes } from './sun';

const minutesUtc = (d: Date) => d.getUTCHours() * 60 + d.getUTCMinutes();

describe('sunTimes', () => {
  it('Frankfurt im November: Tag von gut 9 Stunden, Mittag gegen 11:09 UTC', () => {
    const t = sunTimes(new Date('2026-11-10T12:00:00Z'), 50.11, 8.68)!;
    const hours = (t.set.getTime() - t.rise.getTime()) / 3_600_000;
    expect(hours).toBeGreaterThan(9);
    expect(hours).toBeLessThan(9.5);
    const noon = minutesUtc(new Date((t.rise.getTime() + t.set.getTime()) / 2));
    expect(Math.abs(noon - (11 * 60 + 9))).toBeLessThanOrEqual(6);
  });
  it('im Sommer laenger Tag als im Winter', () => {
    const len = (s: string) => { const t = sunTimes(new Date(s), 51, 7)!; return t.set.getTime() - t.rise.getTime(); };
    expect(len('2026-06-21T12:00:00Z')).toBeGreaterThan(len('2026-12-21T12:00:00Z') * 1.8);
  });
  it('Polarnacht hat keinen Aufgang', () => {
    expect(sunTimes(new Date('2026-12-21T12:00:00Z'), 80, 10)).toBeNull();
  });
});
