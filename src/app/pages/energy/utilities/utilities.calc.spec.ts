import { describe, expect, it } from 'vitest';
import { METERS } from '../../../core/config';
import { withSums } from '../../../core/meters.calc';
import { buildHistory } from './utilities.calc';

describe('buildHistory', () => {
  const water = METERS.find((m) => m.id === 'wohnung:kaltwasser')!;
  const at = (y: number, m: number) => new Date(y, m - 1, 1, 12).getTime();

  it('zeigt die neueste Ablesung zuerst, mit Verbrauch', () => {
    const h = buildHistory(
      water,
      withSums([
        { t: at(2026, 1), state: 10, sum: 0 },
        { t: at(2026, 2), state: 11.55, sum: 0 },
      ]),
      {},
      null,
    );
    expect(h.rows[0].stand).toBe('11,550');
    expect(h.rows[0].used).toBe('1,550 m³');
    expect(h.rows[1].used).toBe('–');
  });
  it('kommt mit einer einzigen Ablesung zurecht', () => {
    const h = buildHistory(water, withSums([{ t: at(2026, 1), state: 10, sum: 0 }]), {}, null);
    expect(h.charts).toEqual([]);
  });
});
