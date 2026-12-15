import { describe, expect, it } from 'vitest';
import { compareIp, stateSince } from './network.calc';

describe('compareIp', () => {
  it('sortiert nach Zahlen', () => {
    expect(['10.0.0.100', '10.0.0.9'].sort(compareIp)).toEqual(['10.0.0.9', '10.0.0.100']);
  });
  it('stellt Geraete ohne Adresse ans Ende', () => {
    expect(['', '10.0.0.1'].sort(compareIp)).toEqual(['10.0.0.1', '']);
  });
});

describe('stateSince', () => {
  it('nimmt den letzten echten Wechsel, nicht den Neustart', () => {
    const rows = [{ s: 'not_home', lu: 1 }, { s: 'home', lu: 2 }, { s: 'unavailable', lu: 3 }, { s: 'home', lu: 4 }];
    expect(stateSince(rows, 'home', 4000)).toEqual({ since: 2000, atLeast: false });
  });
  it('ist nur eine Untergrenze, wenn der Verlauf keinen Wechsel kennt', () => {
    expect(stateSince([{ s: 'home', lu: 2 }, { s: 'home', lu: 4 }], 'home', 4000)).toEqual({ since: 2000, atLeast: true });
    expect(stateSince([], 'home', 4000)).toEqual({ since: 4000, atLeast: true });
  });
  it('nimmt last_changed, wenn der Wechsel neuer ist als der geladene Verlauf', () => {
    expect(stateSince([{ s: 'home', lu: 2 }], 'not_home', 9000)).toEqual({ since: 9000, atLeast: false });
  });
});
