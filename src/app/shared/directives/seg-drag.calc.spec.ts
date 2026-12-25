import { describe, expect, it } from 'vitest';
import { clamp, nearest } from './seg-drag.calc';

describe('Umschalter ziehen', () => {
  it('waehlt den Knopf, ueber dem der Schieber losgelassen wird', () => {
    expect(nearest([50, 150, 250], 60)).toBe(0);
    expect(nearest([50, 150, 250], 101)).toBe(1);
    expect(nearest([50, 150, 250], 900)).toBe(2);
  });
  it('kommt mit ungleich breiten Knoepfen und ohne Knoepfe zurecht', () => {
    expect(nearest([20, 100, 260], 170)).toBe(1);
    expect(nearest([], 10)).toBe(-1);
  });
  it('haelt den Schieber im Umschalter', () => {
    expect(clamp(-5, 3, 200)).toBe(3);
    expect(clamp(250, 3, 200)).toBe(200);
  });
});
