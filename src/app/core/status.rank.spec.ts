import { describe, expect, it } from 'vitest';
import { splitHints } from './status.rank';

describe('Hinweise oben', () => {
  const lights = { id: 'lights', style: 'amber' };
  const music = { id: 'playing' };
  const dryer = { id: 'dryer', style: 'blue' };
  it('zeigt bis drei alle', () => {
    expect(splitHints([lights, music, dryer])).toMatchObject({ more: 0, top: [lights, dryer, music] });
  });
  it('zieht Dringendes und Erledigbares vor', () => {
    const window = { id: 'fenster', style: 'red' };
    const laundry = { id: 'laundry', style: 'amber', done: {} };
    const waste = { id: 'waste', style: 'waste-chip waste-bio' };
    const s = splitHints([lights, music, dryer, laundry, waste, window]);
    expect(s.top.map((c) => c.id)).toEqual(['fenster', 'laundry', 'waste']);
    expect(s.more).toBe(3);
    expect(s.all).toHaveLength(6);
  });
});
