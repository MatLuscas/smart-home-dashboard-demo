import { describe, expect, it } from 'vitest';
import { adaptiveList, tempWord, wheelToHs } from './light.calc';

describe('wheelToHs', () => {
  it('oben ist Rot, rechts Gelbgruen, in der Mitte keine Farbe', () => {
    expect(wheelToHs(100, 0, 200)).toEqual([0, 100]);
    expect(wheelToHs(200, 100, 200)).toEqual([90, 100]);
    expect(wheelToHs(100, 100, 200)[1]).toBe(0);
  });
  it('bleibt ausserhalb des Rads bei voller Saettigung', () => {
    expect(wheelToHs(400, 100, 200)[1]).toBe(100);
  });
});

describe('adaptiveList', () => {
  it('liest die Lampen und uebergeht Leeres', () => {
    expect(adaptiveList('light.a, light.b')).toEqual(['light.a', 'light.b']);
    expect(adaptiveList('')).toEqual([]);
    expect(adaptiveList('unknown')).toEqual([]);
    expect(adaptiveList(undefined)).toEqual([]);
  });
});

describe('tempWord', () => {
  it('nennt den Weisston', () => {
    expect([tempWord(2200), tempWord(4000), tempWord(6000)]).toEqual(['Warmweiß', 'Neutralweiß', 'Kaltweiß']);
  });
});
