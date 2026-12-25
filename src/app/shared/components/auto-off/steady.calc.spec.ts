import { describe, expect, it } from 'vitest';
import { HassEntity } from '../../../core/hass.types';
import { steadyEnd, steadyFoot, steadyHours } from './steady.calc';

const set = new Date(2026, 11, 22, 14, 0);
const until = (d: Date) => ({ attributes: { timestamp: d.getTime() / 1000 }, last_changed: set.toISOString() }) as unknown as HassEntity;

describe('Dauerlicht mit Ablauf', () => {
  it('kennt Ende und gewaehlte Stunden', () => {
    const e = until(new Date(2026, 11, 22, 17, 0));
    expect(steadyEnd(e)).toBe(new Date(2026, 11, 22, 17, 0).getTime());
    expect(steadyHours(e)).toBe(3);
    expect(steadyFoot(e)).toBe('Bis 17:00');
  });
  it('laeuft ohne Ende bis Gute Nacht', () => {
    for (const e of [undefined, until(new Date(2000, 0, 1))]) {
      expect(steadyEnd(e)).toBeNull();
      expect(steadyHours(e)).toBe(0);
      expect(steadyFoot(e)).toBe('Bis Gute Nacht');
    }
  });
});
