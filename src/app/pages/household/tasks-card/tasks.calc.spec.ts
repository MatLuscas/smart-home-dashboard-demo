import { describe as group, expect, it } from 'vitest';
import { describe, dueText, historyOf, nextDue, rhythmText, toTask, withRhythm, withVacation } from './tasks.calc';

const now = new Date(2026, 10, 8, 15);

group('toTask', () => {
  it('liest Rhythmus, Faelligkeit und wer es zuletzt gemacht hat', () => {
    const t = toTask({ uid: 'a', summary: 'Bettwäsche', due: '2026-11-06', description: describe(14, 'Sam', new Date(2026, 9, 23)) }, now);
    expect([t.every, t.days, t.dueText, t.lastText]).toEqual([14, -2, 'Seit 2 Tagen fällig', 'Zuletzt Sam, 23.10.']);
  });
  it('kommt ohne Angaben aus', () => {
    const t = toTask({ uid: 'b', summary: 'Pflanzen' }, now);
    expect([t.every, t.days, t.lastText]).toEqual([14, 0, 'Noch nie']);
  });
});

group('Bei Bedarf', () => {
  it('hat keine Faelligkeit und steht hinten', () => {
    const t = toTask({ uid: 'c', summary: 'Fenster putzen', due: '2026-11-01', description: describe(0, 'Alex', now) }, now);
    expect([t.every, t.dueText, t.lastText, t.days > 1000]).toEqual([0, 'Bei Bedarf', 'Zuletzt Alex, 8.11.', true]);
  });
  it('liest einen eigenen Abstand', () => {
    expect(toTask({ uid: 'd', summary: 'Filter', description: describe(45) }, now).every).toBe(45);
    expect(rhythmText(45)).toBe('Alle 45 Tage');
  });
});

group('Texte', () => {
  it('nennt Faelligkeit und Rhythmus', () => {
    expect([dueText(-1), dueText(0), dueText(1), dueText(5)]).toEqual(['Seit gestern fällig', 'Heute fällig', 'Morgen', 'In 5 Tagen']);
    expect([rhythmText(7), rhythmText(30), rhythmText(10)]).toEqual(['Jede Woche', 'Jeden Monat', 'Alle 10 Tage']);
  });
  it('rechnet die naechste Faelligkeit ab heute', () => {
    expect(nextDue(14, now)).toBe('2026-11-22');
  });
});

group('Verlauf', () => {
  it('setzt das Neueste vorn an und behaelt Zuletzt', () => {
    const first = describe(7, 'Sam', new Date(2026, 10, 1));
    const second = describe(7, 'Alex', new Date(2026, 10, 8), first);
    expect(historyOf(second)).toEqual([{ who: 'Alex', day: '2026-11-08' }, { who: 'Sam', day: '2026-11-01' }]);
    expect(toTask({ uid: 'a', summary: 'x', description: second }, now).lastText).toBe('Zuletzt Alex, 8.11.');
  });
  it('liest aeltere Aufgaben mit nur Zuletzt', () => {
    expect(historyOf('Alle 7 Tage\nZuletzt: Sam, 2026-11-01')).toEqual([{ who: 'Sam', day: '2026-11-01' }]);
  });
  it('behaelt beim neuen Rhythmus den Verlauf', () => {
    const d = describe(7, 'Sam', new Date(2026, 10, 1));
    expect(withRhythm(0, d)).toBe(d.replace('Alle 7 Tage', 'Bei Bedarf'));
  });
  it('haelt hoechstens zwoelf Eintraege', () => {
    let d = '';
    for (let i = 1; i <= 15; i++) d = describe(7, 'Sam', new Date(2026, 0, i), d);
    expect(historyOf(d)).toHaveLength(12);
  });
});

group('Urlaub', () => {
  const due = { uid: 'a', summary: 'Bettwäsche', due: '2026-11-06', description: 'Alle 14 Tage' };
  it('laesst Aufgaben im Urlaub ruhen', () => {
    const t = toTask(due, now, true);
    expect([t.dueText, t.days > 1000]).toEqual(['Ruht im Urlaub', true]);
  });
  it('laesst Auch im Urlaub weiterlaufen und behaelt die Angabe', () => {
    const d = withVacation(true, describe(7, 'Sam', new Date(2026, 10, 1)));
    const t = toTask({ ...due, description: d }, now, true);
    expect([t.inVacation, t.dueText]).toEqual([true, 'Seit 2 Tagen fällig']);
    expect(toTask({ ...due, description: describe(7, 'Alex', now, d) }, now).inVacation).toBe(true);
    expect(toTask({ ...due, description: withRhythm(14, d) }, now).inVacation).toBe(true);
    expect(toTask({ ...due, description: withVacation(false, d) }, now).inVacation).toBe(false);
  });
});
