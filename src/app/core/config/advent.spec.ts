import { describe, expect, it } from 'vitest';
import { adventCandles } from './home';

describe('adventCandles', () => {
  it('zaehlt die Adventssonntage 2026 (Weihnachten ist ein Freitag)', () => {
    expect(adventCandles(new Date(2026, 10, 28, 23))).toBeNull();
    expect(adventCandles(new Date(2026, 10, 29, 0))).toBe(1);
    expect(adventCandles(new Date(2026, 11, 5))).toBe(1);
    expect(adventCandles(new Date(2026, 11, 6))).toBe(2);
    expect(adventCandles(new Date(2026, 11, 20))).toBe(4);
    expect(adventCandles(new Date(2026, 11, 31))).toBe(4);
    expect(adventCandles(new Date(2027, 0, 6, 22))).toBe(4);
    expect(adventCandles(new Date(2027, 0, 7))).toBeNull();
    expect(adventCandles(new Date(2027, 6, 1))).toBeNull();
  });

  it('4. Advent eine Woche vorher, wenn Weihnachten ein Sonntag ist', () => {
    // 2022: 25.12. Sonntag, 1. Advent am 27.11.
    expect(adventCandles(new Date(2022, 10, 26))).toBeNull();
    expect(adventCandles(new Date(2022, 10, 27))).toBe(1);
    expect(adventCandles(new Date(2022, 11, 18))).toBe(4);
  });
});
