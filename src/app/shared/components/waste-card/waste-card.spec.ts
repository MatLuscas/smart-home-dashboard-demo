import { describe, expect, it } from 'vitest';
import { daysUntil } from './waste-card.component';

describe('daysUntil', () => {
  it('liest heute, morgen und die Tage aus dem Text', () => {
    expect(['in 14 Tagen', 'heute', 'morgen', 'in 2 Tagen'].map(daysUntil)).toEqual([14, 0, 1, 2]);
  });
  it('setzt Unbekanntes ans Ende', () => {
    expect(daysUntil('unavailable')).toBe(999);
  });
});
