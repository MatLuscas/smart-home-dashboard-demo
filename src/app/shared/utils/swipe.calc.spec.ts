import { describe, expect, it } from 'vitest';
import { swipeCloses } from './swipe.calc';

describe('swipeCloses', () => {
  it('schliesst nach genug Weg oder mit Schwung', () => {
    expect(swipeCloses(150, 0, 600)).toBe(true);
    expect(swipeCloses(60, 0, 200)).toBe(true);
    expect(swipeCloses(40, 0.9, 600)).toBe(true);
  });
  it('bleibt offen, wenn es zu wenig war oder zurueck nach oben ging', () => {
    expect(swipeCloses(60, 0.1, 600)).toBe(false);
    expect(swipeCloses(10, 2, 600)).toBe(false);
    expect(swipeCloses(200, -0.5, 600)).toBe(false);
  });
});
