import { describe, expect, it } from 'vitest';
import { LOCK, ROOMS } from './config';
import { LogbookEntry, causeText, logLines, stateText } from './logbook';

const name = (id: string) => id.split('.')[1];
const lines = (rows: LogbookEntry[]) => logLines(rows, name, (u) => (u === 'u1' ? 'Person' : u === 'tv' ? 'Fernseher' : undefined));
const causes = (rows: LogbookEntry[], id: string) => lines(rows).filter((l) => l.entity === id).map((l) => l.cause);

describe('stateText', () => {
  it('sagt, was passiert ist', () => {
    expect(stateText('light.tisch', 'on')).toBe('Eingeschaltet');
    expect(stateText('binary_sensor.balkon_tur', 'on')).toBe('Geöffnet');
    expect(stateText('binary_sensor.presence_45', 'on')).toBe('Bewegung erkannt');
    expect(stateText('lock.tuer', 'locking')).toBe('Abgeschlossen');
    expect(stateText('person.a', 'not_home')).toBe('Weggegangen');
    expect(stateText('person.a', 'arbeit')).toBe('Weggegangen');
    expect(stateText('automation.a', undefined)).toBe('Gelaufen');
  });
  it('laesst weg, was nichts aussagt', () => {
    expect(stateText('automation.a', 'unavailable')).toBeNull();
    expect(stateText('light.tisch', 'unknown')).toBeNull();
  });
});

describe('causeText', () => {
  const cause = (r: Partial<LogbookEntry>) => causeText({ when: 1, entity_id: 'light.tisch', ...r }, (id) => `<${id.split('.')[1]}>`, (u) => (u === 'u1' ? 'Person' : undefined));
  it('nennt die Regel und was sie ausgeloest hat', () => {
    expect(cause({ context_domain: 'automation', context_entity_id: 'automation.licht', context_source: 'state of person.a' })).toBe('Regel: <licht> · Auslöser: <a>');
    expect(cause({ context_domain: 'automation', context_name: 'Licht', context_source: "event 'deconz_event'" })).toBe('Regel: Licht · Auslöser: Wandschalter');
  });
  it('zeigt beim Lauf einer Regel nur den Ausloeser', () => {
    expect(cause({ entity_id: 'automation.a', source: 'numeric state of sensor.x' })).toBe('Auslöser: <x>');
  });
  it('kennt Apple Home und Personen', () => {
    expect(cause({ context_domain: 'homekit', context_message: 'send command turn_on for Fernsehen' })).toBe('Apple Home: Fernsehen');
    expect(cause({ context_user_id: 'u1' })).toBe('Von Person');
  });
  it('sagt nichts, wenn HA nichts weiss', () => {
    expect(cause({ context_user_id: 'fremd' })).toBe('');
  });
});

describe('logLines', () => {
  it('sortiert neu nach alt und formuliert ganze Aussagen', () => {
    const r = lines([
      { when: 100, entity_id: 'light.tisch', state: 'on', context_user_id: 'u1' },
      { when: 200, entity_id: 'light.tisch', state: 'off' },
    ]);
    expect(r.map((x) => [x.title, x.cause, x.icon, x.tone])).toEqual([['tisch ausgeschaltet', '', 'bulb', ''], ['tisch eingeschaltet', 'Von Person', 'bulb', 'amber']]);
  });
  it('behaelt beim Uebergang den Ausloeser, das Ende faellt weg', () => {
    const r = lines([{ when: 1, entity_id: 'lock.tuer', state: 'locking', context_user_id: 'u1' }, { when: 2, entity_id: 'lock.tuer', state: 'locked' }]);
    expect(r.map((x) => [x.state, x.cause])).toEqual([['Abgeschlossen', 'Von Person']]);
  });
  it('zeigt jeden Lauf einer Automation', () => {
    expect(lines([{ when: 1, entity_id: 'automation.a', name: 'A' }, { when: 2, entity_id: 'automation.a', name: 'A' }])).toHaveLength(2);
  });
  it('ordnet nach Art', () => {
    const r = lines([{ when: 1, entity_id: 'binary_sensor.presence_45', state: 'on' }, { when: 2, entity_id: 'lock.tuer', state: 'locked' }]);
    expect(r.map((x) => x.kind)).toEqual(['door', 'motion']);
  });
});

describe('Szenen', () => {
  const scene = (when: number, id = 'scene.fernsehen') => ({ when, entity_id: id, state: 'x', context_domain: 'scene', context_user_id: 'tv' });
  const lamp = (when: number) => ({ when, entity_id: 'light.tisch', state: 'off', context_domain: 'scene', context_user_id: 'tv' });
  it('nennt an der Lampe die Szene und warum sie lief', () => {
    expect(causes([scene(100), lamp(101)], 'light.tisch')).toEqual(['Szene fernsehen: Filmstart']);
  });
  it('erkennt Pause und Weiterlaufen', () => {
    const rows = [scene(100), scene(200, 'scene.fernsehen_pause'), scene(300)];
    expect(lines(rows).map((l) => l.cause)).toEqual(['Film läuft weiter', 'Film pausiert', 'Filmstart']);
  });
  it('nennt bei anderen, wer die Szene gestartet hat', () => {
    expect(causes([{ ...scene(100), context_user_id: 'u1' }, { ...lamp(101), context_user_id: 'u1' }], 'light.tisch')).toEqual(['Szene fernsehen: Von Person']);
  });
  it('kennt Szenen aus Apple Home', () => {
    const r = { when: 1, entity_id: 'light.tisch', state: 'off', context_domain: 'homekit', context_entity_id: 'scene.gute_nacht', context_message: 'send command turn_on for Gute Nacht' };
    expect(causes([r], 'light.tisch')).toEqual(['Szene gute_nacht: Apple Home']);
  });
});

describe('Bewegungsmelder', () => {
  const room = ROOMS.find((r) => r.id === 'flur')!;
  const id = room.members[0];
  const m = (when: number, state: string) => ({ when, entity_id: 'binary_sensor.presence_45', state });
  it('erkennt das Einschalten direkt nach der Bewegung', () => {
    expect(causes([m(100, 'on'), { when: 103, entity_id: id, state: 'on' }], id)).toEqual(['Bewegungsmelder Flur']);
  });
  it('erkennt das Ausschalten zwei Minuten nach dem Ende', () => {
    expect(causes([m(100, 'off'), { when: 221, entity_id: id, state: 'off' }], id)).toEqual(['Bewegungsmelder Flur: keine Bewegung mehr']);
  });
  it('raet nicht, wenn die Zeit nicht passt oder jemand es war', () => {
    expect(causes([m(100, 'on'), { when: 160, entity_id: id, state: 'on' }], id)).toEqual(['']);
    expect(causes([m(100, 'on'), { when: 103, entity_id: id, state: 'on', context_user_id: 'u1' }], id)).toEqual(['Von Person']);
  });
});

describe('Apple Home', () => {
  it('nennt das Geraet nicht doppelt', () => {
    const r = { when: 1, entity_id: 'light.tisch', state: 'off', context_domain: 'homekit', context_message: 'send command turn_off for tisch' };
    expect(causes([r], 'light.tisch')).toEqual(['Apple Home']);
  });
  it('zeigt eine doppelt gemeldete Szene einmal', () => {
    expect(lines([{ when: 1, entity_id: 'scene.a', state: 'x' }, { when: 1.2, entity_id: 'scene.a', state: 'x' }])).toHaveLength(1);
  });
});

describe('Zeitplan im Schloss', () => {
  const at = (day: number, h: number, m: number, s = 26) => new Date(2026, 10, day, h, m, s).getTime() / 1000;
  const lock = (when: number, state: string) => ({ when, entity_id: LOCK.entity, state });
  it('erkennt Abschliessen um 22:30 und Aufschliessen werktags um 6:20, am Wochenende um 9', () => {
    expect(causes([lock(at(5, 22, 30), 'locked')], LOCK.entity)).toEqual(['Zeitplan im Schloss']);
    expect(causes([lock(at(6, 6, 20), 'unlocked')], LOCK.entity)).toEqual(['Zeitplan im Schloss']);
    expect(causes([lock(at(8, 9, 0), 'unlocked')], LOCK.entity)).toEqual(['Zeitplan im Schloss']);
  });
  it('raet nicht zu anderen Zeiten oder am falschen Tag', () => {
    expect(causes([lock(at(8, 6, 20), 'unlocked')], LOCK.entity)).toEqual(['']);
    expect(causes([lock(at(6, 11, 11), 'unlocked')], LOCK.entity)).toEqual(['']);
  });
});
