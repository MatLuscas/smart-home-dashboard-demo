import { describe, expect, it } from 'vitest';
import { chargeEnd, earlyCharge, tripUse, afterDone, carDates, chargeMonths, chargeYear, describeDate, daysText, levelTone, pairText, sessionsIn, tripDays, tripWeek, runLeft } from './car.calc';

const at = (y: number, m: number, d: number, h = 0) => new Date(y, m, d, h).getTime();
const row = (start: number, change: number) => ({ start, end: start + 3_600_000, change });

describe('chargeMonths', () => {
  const rows = [row(at(2026, 10, 9), 6), row(at(2026, 11, 2), 3), row(at(2026, 11, 3), 5)];
  it('laesst Monate ohne Daten weg und zaehlt den angefangenen November nicht als ganzen', () => {
    const m = chargeMonths(rows, 2026, at(2026, 11, 23), () => 0.25);
    expect(m.map((x) => [x.month, x.kwh, x.cost, x.full, x.note])).toEqual([[11, 8, 2, false, 'Bis heute'], [10, 6, 1.5, false, 'Ab 9.11.']]);
    expect(chargeYear(m)).toEqual({ total: { kwh: 14, cost: 3.5 }, average: null });
  });
  it('nimmt ganze Monate in den Durchschnitt, den laufenden nicht', () => {
    const m = chargeMonths([row(at(2027, 0, 1), 10), row(at(2027, 1, 5), 20), row(at(2027, 2, 1), 99)], 2027, at(2027, 2, 3), () => 1);
    expect(chargeYear(m).average).toEqual({ kwh: 15, cost: 15 });
  });
  it('rechnet mit dem Preis von damals', () => {
    const price = (t: number) => (t < at(2026, 11, 3) ? 0.2 : 0.4);
    expect(chargeMonths(rows, 2026, at(2026, 11, 23), price)[0].cost).toBeCloseTo(2.6);
    expect(sessionsIn(rows, at(2026, 11, 1), at(2027, 0, 1), price).map((s) => s.cost)).toEqual([2, expect.closeTo(0.6)]);
  });
  it('ist ohne Zeilen leer', () => expect(chargeMonths([], 2026, at(2026, 11, 23), () => 1)).toEqual([]));
});

describe('Fahrten', () => {
  const now = new Date(2026, 11, 25, 15, 30);
  const km = (d: number, h: number, change: number, state: number) => ({ ...row(at(2026, 11, d, h), change), state });
  it('rechnet km je Tag, heute bis zum Stand von jetzt', () => {
    const days = tripDays([km(23, 14, 6, 44255), km(24, 8, 20, 44275), km(24, 17, 15, 44290), km(25, 14, 3, 44293)], 44300, now, 7);
    expect(days.map((d) => d.km)).toEqual([10, 35, 6]);
    expect(days.map((d) => d.since)).toEqual([null, null, at(2026, 11, 23, 14)]);
    expect(tripWeek(days)).toEqual({ km: 51, average: 35, change: null });
  });
  it('zeigt Tage ohne Fahrt und bleibt ohne Aufzeichnung leer', () => {
    expect(tripDays([km(23, 0, 0, 100), km(25, 1, 0, 100)], null, now, 7).map((d) => d.km)).toEqual([0, 0, 0]);
    expect(tripDays([], 44300, now, 7)).toEqual([]);
  });
  it('vergleicht mit der Vorwoche, sobald sie ganz erfasst ist', () => {
    const days = Array.from({ length: 14 }, (_, i) => ({ start: i, km: i < 7 ? 20 : 10, since: null }));
    expect(tripWeek(days).change).toBe(70);
    expect(tripWeek(days.map((d, i) => (i === 13 ? { ...d, since: 1 } : d))).change).toBeNull();
  });
});

describe('Verbrauch je Fahrt', () => {
  const s = (d: number, h: number, v: number | string, ms = 0) => ({ s: String(v), lu: (at(2026, 11, d, h) + ms) / 1000 });
  const from = at(2026, 11, 20, 0);
  it('nimmt je Fahrt den letzten Stand und zaehlt Fahrten eines Tages zusammen', () => {
    const use = tripUse({
      start: [s(20, 0, 90), s(23, 14, 100), s(23, 19, 112)], km: [s(20, 0, 9), s(23, 14, 5, 20), s(23, 15, 10), s(23, 19, 20, 20)],
      kwh: [s(20, 0, 20), s(23, 14, 22, 40), s(23, 15, 26, 20), s(23, 19, 15, 40)], fuel: [s(20, 0, 5), s(23, 14, 0, 60), s(23, 19, 2, 60)],
    }, from);
    expect([...use.keys()]).toEqual([at(2026, 11, 23, 0)]);
    expect(use.get(at(2026, 11, 23, 0))!.kwh).toBeCloseTo(2.6 + 3);
    expect(use.get(at(2026, 11, 23, 0))!.fuel).toBeCloseTo(0.4);
  });
  it('uebergeht Ausfaelle und Zuruecksetzen', () => {
    expect(tripUse({ start: [s(23, 1, 'unavailable'), s(23, 2, 0)], km: [s(23, 2, 0)], kwh: [s(23, 2, 0)], fuel: [] }, from).size).toBe(0);
  });
});

describe('Laden frueh erkennen', () => {
  const p = { from: 0, loads: [{ id: 'dishwasher' }, { id: 'auto_golf' }] };
  it('gilt nach zehn Minuten, wenn der Akku nicht voll ist', () => {
    expect(earlyCharge(p, 'auto_golf', 61, 11 * 60_000)).toBe(0);
    expect(earlyCharge(p, 'auto_golf', 61, 9 * 60_000)).toBeNull();
    expect(earlyCharge(p, 'auto_golf', 100, 11 * 60_000)).toBeNull();
    expect(earlyCharge(p, 'auto_golf', null, 11 * 60_000)).toBeNull();
    expect(earlyCharge({ ...p, loads: [] }, 'auto_golf', 61, 11 * 60_000)).toBeNull();
  });
});

describe('Ladeende', () => {
  const H = 3_600_000;
  const c = { soc: 56, socAt: 0, from: H, watts: 2000, batteryKwh: 10 };
  it('rechnet ab Ladebeginn, bei neuerem Stand ab diesem', () => {
    expect(chargeEnd(c, 2 * H)).toBeCloseTo(3.5 * H);
    expect(chargeEnd({ ...c, socAt: 2 * H, soc: 78 }, 2 * H)).toBeCloseTo(3.25 * H);
  });
  it('sagt nichts, wenn etwas fehlt oder die Zeit vorbei ist', () => {
    expect(chargeEnd(c, 4 * H)).toBeNull();
    expect(chargeEnd({ ...c, soc: 100 }, H)).toBeNull();
    expect(chargeEnd({ ...c, batteryKwh: undefined }, H)).toBeNull();
  });
});

const rule = (r: Partial<Parameters<typeof describeDate>[1]> = {}) => ({ dueKm: null, every: 0, everyKm: 0, last: '', lastKm: null, ...r });

describe('Termine', () => {
  const now = new Date(2026, 11, 23, 14);
  const item = (summary: string, due: string, description: string, status = 'needs_action') => ({ uid: summary, summary, due, description, status });
  it('liest nur die offenen Termine dieses Autos, der naechste zuerst', () => {
    const list = carDates([
      item('Inspektion', '2027-08-31', describeDate('Golf', rule({ every: 12 }))), item('TÜV', '2027-02-28', describeDate('Golf', rule({ every: 24, last: '2025-02-10' }))),
      item('TÜV Xpeng', '2027-01-31', describeDate('Xpeng L03', rule())), item('Blumen', '2026-12-24', 'Alle 7 Tage'),
      item('Reifen', '2026-10-31', describeDate('Golf', rule()), 'completed'), item('Alt', '2026-12-22', describeDate('Golf', rule())),
    ], 'Golf', now);
    expect(list.map((d) => [d.name, d.left, d.every, d.last])).toEqual([['Alt', -1, 0, ''], ['TÜV', 2, 24, '2025-02-10'], ['Inspektion', 8, 12, '']]);
    expect(list.slice(0, 2).map((d) => `${d.name} ${daysText(d)}`)).toEqual(['Alt Überfällig', 'TÜV In 67 Tagen']);
  });
  it('nennt nur, was angegeben ist', () => {
    expect([pairText('2027-09-30', 45000), pairText('2027-09-30', null), pairText('', 45000)]).toEqual(['30.09.2027 / 45.000 km', '30.09.2027', '45.000 km']);
  });
  it('nennt die Tage', () => {
    const t = (left: number, days: number | null, byKm = false) => daysText({ left, days, byKm });
    expect([t(-1, null), t(0, 0), t(0, 1), t(1, 10), t(2, 50, true), t(Infinity, null)]).toEqual(['Überfällig', 'Heute', 'Morgen', 'In 10 Tagen', 'In ≈ 50 Tagen', '']);
  });
  it('faerbt den Fuellstand', () => expect([5, 15, 60].map(levelTone)).toEqual(['red', 'amber', 'green']));

  // 100 Tage seit dem letzten Mal
  const at = (km: number | null, due = '2027-09-30', last = '2026-09-14') =>
    carDates([item('Inspektion', due, describeDate('Golf', rule({ dueKm: 45000, last, lastKm: 30000 })))], 'Golf', now, km)[0];
  it('nimmt die Hochrechnung, wenn die km vor dem Datum erreicht sind', () => {
    const d = at(40000); // 100 km am Tag, noch 5000 km, also 50 Tage
    expect([d.left, d.days, daysText(d)]).toEqual([2, 50, 'In ≈ 50 Tagen']);
  });
  it('nimmt das Datum, wenn es frueher kommt oder der Stand fehlt', () => {
    expect([at(31000).left, at(31000).byKm]).toEqual([9, false]);
    expect([at(null).left, at(null).forecast]).toEqual([9, null]);
  });
  it('geht auch nur mit km', () => {
    expect([at(40000, '').left, at(40000, '').days]).toEqual([2, 50]);
    expect([at(null, '').left, at(null, '').days]).toEqual([Infinity, null]);
  });
  it('ist ueberfaellig, sobald die km erreicht sind', () => expect([at(45000).left, daysText(at(45000))]).toEqual([-1, 'Überfällig']));
  it('rechnet kurz nach dem letzten Mal noch nicht hoch', () => expect(at(40900, '2027-09-30', '2026-12-20').forecast).toBeNull());

  describe('nach dem Erledigen', () => {
    const d = (r: object) => ({ name: 'Inspektion', due: '', ...rule(), ...r });
    it('zaehlt ab dem Tag und dem Stand von heute', () => {
      expect(afterDone(d({ due: '2027-09-30', dueKm: 45000, every: 12, everyKm: 15000 }), now, 41000.4)).toMatchObject({ due: '2027-12-23', dueKm: 56000, last: '2026-12-23', lastKm: 41000 });
    });
    it('rechnet ohne Kilometerstand vom faelligen Stand weiter', () => {
      expect(afterDone(d({ dueKm: 45000, everyKm: 15000 }), now, null)).toMatchObject({ due: '', dueKm: 60000, lastKm: null });
    });
    it('laesst Reifen in ihrer Jahreszeit', () => {
      expect(afterDone(d({ name: 'Sommerreifen', due: '2027-04-01', every: 12 }), now, null)?.due).toBe('2028-04-01');
      expect(afterDone(d({ name: 'Winterreifen', due: '2025-10-15', every: 12 }), now, null)?.due).toBe('2027-10-15');
    });
    it('ist ohne Intervall fertig', () => expect(afterDone(d({ due: '2027-02-28', dueKm: 45000 }), now, 41000)).toBeNull());
    it('nimmt im kuerzeren Monat den letzten Tag', () => {
      expect(afterDone(d({ due: '2026-08-31', every: 6 }), new Date(2026, 7, 31), null)?.due).toBe('2027-02-28');
    });
  });
});

describe('Restzeit am Auto', () => {
  const t = Date.UTC(2026, 0, 5, 7);
  const min = 60_000;
  it('zaehlt die feste Dauer herunter, auch wenn die Uhr noch kurz davor steht', () => {
    expect(runLeft(t, t + 15 * min, 30)).toEqual({ left: 50, text: 'Noch 15 min' });
    expect(runLeft(t, t - 9000, 10)).toEqual({ left: 100, text: 'Noch 10 min' });
  });
  it('nimmt das gemeldete Ende vor der festen Dauer', () => {
    expect(runLeft(t, t + 5 * min, 30, t + 20 * min)).toEqual({ left: 75, text: 'Noch 15 min' });
  });
  it('sagt ohne bekanntes Ende, wie lange es schon laeuft', () => {
    expect(runLeft(t, t + 8 * min)).toEqual({ left: null, text: 'Seit 8 min' });
    expect(runLeft(t, t + 31 * min, 30)?.text).toBe('Seit 31 min');
    expect(runLeft(NaN, t, 30)).toBeNull();
  });
});
