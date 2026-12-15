import { describe, expect, it } from 'vitest';
import { decimal, duration, durationSince } from './format';

describe('decimal', () => {
  it('nutzt das deutsche Komma', () => expect(decimal(19.84, 1)).toBe('19,8'));
});

describe('duration', () => {
  it('waechst mit der Dauer', () => {
    expect(duration(5 * 60_000)).toBe('5 min');
    expect(duration(125 * 60_000)).toBe('2 h 5 min');
    expect(duration(25 * 3600_000)).toBe('1 Tag');
    expect(duration(72 * 3600_000)).toBe('3 Tage');
  });
  it('wird nie negativ', () => expect(duration(-1000)).toBe('0 min'));
});

describe('durationSince', () => {
  it('beugt die Tage', () => {
    expect(durationSince(72 * 3600_000)).toBe('3 Tagen');
    expect(durationSince(25 * 3600_000)).toBe('1 Tag');
  });
});
