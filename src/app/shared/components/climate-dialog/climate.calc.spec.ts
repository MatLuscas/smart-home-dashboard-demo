import { describe, expect, it } from 'vitest';
import { combine, timeTicks, untilNow } from './climate.calc';

describe('combine', () => {
  it('nimmt die Mitte und die Spanne zweier Sensoren', () => {
    const c = combine([{ t: 1, v: 20 }], [{ t: 1, v: 22 }]);
    expect(c.points).toEqual([{ t: 1, v: 21 }]);
    expect(c.ranges).toEqual([{ t: 1, lo: 20, hi: 22 }]);
  });
  it('haelt den letzten Wert, bis der naechste kommt', () => {
    const c = combine([{ t: 1, v: 20 }, { t: 3, v: 24 }], [{ t: 2, v: 22 }]);
    expect(c.points).toEqual([{ t: 1, v: 20 }, { t: 2, v: 21 }, { t: 3, v: 23 }]);
  });
  it('kommt ohne zweiten Sensor aus', () => {
    expect(combine([{ t: 1, v: 20 }], []).ranges).toEqual([]);
  });
});

describe('untilNow', () => {
  it('verlaengert die Kurve bis jetzt', () => {
    const c = untilNow({ points: [{ t: 1, v: 20 }], ranges: [] });
    expect(c.points).toHaveLength(2);
    expect(c.points[1].v).toBe(20);
  });
});

describe('timeTicks', () => {
  const at = (day: number, hour = 0, minute = 0) => new Date(2026, 10, day, hour, minute).getTime();
  it('zeigt bei 24 Stunden alle 6 Stunden und Mitternacht als Tageswechsel', () => {
    const t = timeTicks(at(6, 1, 30), at(7, 1, 30), 1);
    expect(t.map((x) => x.label)).toEqual(['06:00', '12:00', '18:00', 'Sa']);
    expect(t.map((x) => x.major)).toEqual([false, false, false, true]);
  });
  it('zeigt bei 3 Stunden jede und bei 6 Stunden jede zweite volle Stunde', () => {
    const labels = (t: { label: string }[]) => t.map((x) => x.label);
    expect(labels(timeTicks(at(6, 10, 30), at(6, 13, 30), 3 / 24))).toEqual(['11:00', '12:00', '13:00']);
    expect(labels(timeTicks(at(6, 8, 30), at(6, 14, 30), 6 / 24))).toEqual(['10:00', '12:00', '14:00']);
  });
  it('zeigt bei 7 Tagen jede Mitternacht mit dem Wochentag', () => {
    const t = timeTicks(at(1, 12), at(8, 12), 7);
    expect(t.map((x) => x.label)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So']);
  });
  it('zeigt bei 30 Tagen nur die Montage', () => {
    const t = timeTicks(at(1, 12), at(30, 12), 30);
    expect(t.map((x) => x.label)).toEqual(['02.11.', '09.11.', '16.11.', '23.11.', '30.11.']);
  });
  it('rechnet bei der Zeitumstellung nach Ortszeit', () => {
    const t = timeTicks(new Date(2026, 2, 28, 12).getTime(), new Date(2026, 2, 30, 12).getTime(), 7);
    expect(t.map((x) => new Date(x.t).getHours())).toEqual([0, 0]);
  });
});
