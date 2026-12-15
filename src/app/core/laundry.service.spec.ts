import { describe, expect, it } from 'vitest';
import { shortDuration } from './laundry.service';

describe('shortDuration', () => {
  it('kurz fuer die Kachel', () => {
    expect(shortDuration(170)).toBe('2:50 h');
    expect(shortDuration(65)).toBe('1:05 h');
    expect(shortDuration(45)).toBe('45 min');
  });
});
