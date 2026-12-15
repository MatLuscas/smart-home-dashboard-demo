import { describe, expect, it } from 'vitest';
import { conditionOf } from './place-weather';

describe('conditionOf', () => {
  it('Klar je nach Tageszeit', () => {
    expect(conditionOf(0, true)).toBe('sunny');
    expect(conditionOf(0, false)).toBe('clear-night');
  });
  it('ordnet Regen, Schnee und Gewitter zu', () => {
    expect(conditionOf(61, true)).toBe('rainy');
    expect(conditionOf(75, true)).toBe('snowy');
    expect(conditionOf(95, true)).toBe('lightning-rainy');
    expect(conditionOf(3, true)).toBe('cloudy');
  });
});
