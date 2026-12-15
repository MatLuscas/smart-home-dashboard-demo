import { describe, expect, it } from 'vitest';
import { onPeriods } from './history';

describe('onPeriods', () => {
  it('findet abgeschlossene und offene Abschnitte', () => {
    const rows = [{ s: 'off', lu: 1 }, { s: 'on', lu: 2 }, { s: 'off', lu: 3 }, { s: 'on', lc: 4, lu: 9 }];
    expect(onPeriods(rows)).toEqual([{ from: 2000, to: 3000 }, { from: 4000, to: null }]);
  });
  it('zaehlt mehrfaches on nur einmal', () => {
    expect(onPeriods([{ s: 'on', lu: 1 }, { s: 'on', lu: 2 }, { s: 'off', lu: 3 }])).toEqual([{ from: 1000, to: 3000 }]);
  });
});
