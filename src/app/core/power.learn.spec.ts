import { describe, expect, it } from 'vitest';
import { addSamples, learnedMedian, makeMark, runSample } from './power.learn';

const M = 60_000;
const H = 60 * M;
const day = new Date(2026, 10, 10).getTime();

describe('makeMark', () => {
  it('findet die Bloecke, die laengste Pause und die kWh ueber der Grundlast', () => {
    const pts = [{ t: day, w: 150 }, { t: day + H, w: 2150 }, { t: day + H + 17 * M, w: 250 }, { t: day + H + 31 * M, w: 2150 },
      { t: day + H + 41 * M, w: 150 }];
    const m = makeMark(pts, day + H, day + 2 * H, 150, 'dish');
    expect(m.blocks).toEqual([{ min: 17, w: 2000 }, { min: 10, w: 2000 }]);
    expect(m.gapMin).toBe(14);
    expect(m.kwh).toBeCloseTo(2 * (27 / 60) + 0.1 * (14 / 60), 2);
  });
});

describe('Lernen', () => {
  it('nimmt den Median erst ab fuenf Beispielen und nur die letzten fuenfzehn', () => {
    expect(learnedMedian([10, 11, 12, 13])).toBeNull();
    expect(learnedMedian([10, 11, 500, 12, 13])).toBe(12);
    expect(learnedMedian([...new Array(20).fill(1000), ...new Array(15).fill(10)])).toBe(10);
  });
  it('haengt Beispiele ohne Doppelte an und behaelt die neuesten', () => {
    const a = [{ at: 1, w: 1 }, { at: 2, w: 2 }];
    expect(addSamples(a, [{ at: 2, w: 9 }, { at: 3, w: 3 }], 2)).toEqual([{ at: 2, w: 2 }, { at: 3, w: 3 }]);
    expect(addSamples(a, [{ at: 2 + 5 * 60_000, w: 9 }], 20, 10 * 60_000)).toEqual(a);
  });
  it('misst die Hoehe eines Laufs ueber dem, was vorher lief', () => {
    const t0 = 1_000 * M;
    const pts = [{ t: t0, w: 300 }, { t: t0 + 30 * M, w: 2600 }, { t: t0 + 50 * M, w: 4600 }, { t: t0 + 52 * M, w: 2600 }, { t: t0 + 90 * M, w: 300 }];
    const s = runSample(pts, t0 + 30 * M, t0 + 90 * M)!;
    expect(s.w).toBe(2300);
    expect(s.min).toBe(60);
    // Waschmaschine: kurzer Heizblock, langer Nachlauf mit wenig; gemessen wird nur der Block
    const wash = [{ t: t0, w: 300 }, { t: t0 + 30 * M, w: 2400 }, { t: t0 + 45 * M, w: 380 }, { t: t0 + 150 * M, w: 300 }];
    expect(runSample(wash, t0 + 30 * M, t0 + 150 * M, 1440)!.w).toBe(2100);
  });
});
