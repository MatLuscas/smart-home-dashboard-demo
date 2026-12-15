import { describe, expect, it } from 'vitest';
import { daysText, newPlan, parsePlan, planError, roomsForSave } from './vacuum-plans.calc';

describe('parsePlan', () => {
  it('liest einen gespeicherten Plan und ergaenzt fehlende Felder', () => {
    const p = parsePlan('{"days":[1],"from":"09:00","to":"12:00"}');
    expect(p?.from).toBe('09:00');
    expect(p?.fan).toBe('Auto');
  });
  it('wirft leere und kaputte Werte weg', () => {
    for (const raw of ['', 'unknown', 'unavailable', '{kaputt', '{}', undefined]) expect(parsePlan(raw)).toBeNull();
  });
  it('passt auch im laengsten Fall in ein input_text', () => {
    const p = { ...newPlan(), days: [1, 2, 3, 4, 5, 6, 7], rooms: [3, 4, 5, 6, 7], mode: 'OnlySweep', fan: 'Strong', force: true, last: '2026-11-06' };
    expect(JSON.stringify(p).length).toBeLessThanOrEqual(255);
  });
});

describe('daysText', () => {
  it('fasst zusammen', () => {
    expect(daysText([1, 2, 3, 4, 5])).toBe('Mo–Fr');
    expect(daysText([1, 2, 3, 4, 5, 6, 7])).toBe('Täglich');
    expect(daysText([6, 1, 3])).toBe('Mo, Mi, Sa');
    expect(daysText([6, 7])).toBe('Sa, So');
  });
});

describe('planError', () => {
  it('prueft Tage und Zeitfenster', () => {
    expect(planError(newPlan())).toBe('');
    expect(planError({ ...newPlan(), days: [] })).not.toBe('');
    expect(planError({ ...newPlan(), from: '16:00', to: '08:00' })).not.toBe('');
    expect(planError({ ...newPlan(), to: '' })).not.toBe('');
    expect(planError({ ...newPlan(), forceFrom: '07:00' })).not.toBe('');
    expect(planError({ ...newPlan(), forceFrom: '16:00' })).not.toBe('');
    expect(planError({ ...newPlan(), force: false, forceFrom: '07:00' })).toBe('');
  });
});

describe('roomsForSave', () => {
  it('macht aus allen Raeumen die ganze Wohnung', () => {
    expect(roomsForSave([1, 2], [1, 2])).toEqual([]);
    expect(roomsForSave([1], [1, 2])).toEqual([1]);
  });
});
