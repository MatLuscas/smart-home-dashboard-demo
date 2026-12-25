import { describe, expect, it } from 'vitest';
import { fromToday, sameItems } from './data.service';

const day = (d: number) => ({ datetime: new Date(2026, 11, d, 12).toISOString(), condition: 'rainy', temperature: 10 });

describe('Vorhersage', () => {
  it('faengt nach Mitternacht mit dem neuen Tag an', () => {
    const list = [day(24), day(25), day(26)];
    expect(fromToday(list, new Date(2026, 11, 24, 23, 59))).toEqual(list);
    expect(fromToday(list, new Date(2026, 11, 25, 0, 1))).toEqual(list.slice(1));
    // Auch abends bleibt heute stehen
    expect(fromToday(list, new Date(2026, 11, 25, 22))).toEqual(list.slice(1));
  });
  it('erkennt unveraenderte Listen', () => {
    const list = [day(24), day(25)];
    expect(sameItems(list, [...list])).toBe(true);
    expect(sameItems(list, list.slice(1))).toBe(false);
    expect(sameItems(null, [])).toBe(false);
  });
});
