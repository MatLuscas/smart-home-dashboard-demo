import { describe, expect, it } from 'vitest';
import { FOLDED, foldAt } from './fold.calc';

const n = { height: FOLDED + 200, title: 80, summary: 150 };

describe('foldAt', () => {
  it('schrumpft Pixel fuer Pixel mit dem Scrollen', () => {
    expect(foldAt(n, 50)).toMatchObject({ by: 50, p: 0.25 });
  });
  it('bleibt klein, wenn weiter gescrollt wird', () => {
    expect(foldAt(n, 900)).toMatchObject({ by: 200, p: 1 });
  });
  it('laesst die Kachel in Ruhe, solange sie nicht oben ist oder nichts zu schrumpfen hat', () => {
    expect(foldAt(n, 0)).toBeNull();
    expect(foldAt({ ...n, height: FOLDED }, 50)).toBeNull();
  });
});
