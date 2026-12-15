import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { VACUUM } from '../core/config';
import { readTrace, readZones } from '../core/vacuum-map';
import { CAR, DemoHome } from './demo-home';
import { cleaningRoute, mapFile } from './demo-vacuum';
import { CAR_ID, SESSION_START, powerAt, stromResult } from './demo-energy';

describe('DemoHome', () => {
  beforeAll(() => vi.useFakeTimers());
  afterAll(() => vi.useRealTimers());

  it('schaltet und dimmt Lampen', () => {
    const home = new DemoHome();
    home.call('light', 'turn_off', {}, { entity_id: 'light.tisch' });
    expect(home.value('light.tisch')).toBe('off');
    home.call('light', 'turn_on', { brightness_pct: 40, color_temp_kelvin: 2400 }, { entity_id: 'light.tisch' });
    expect(home.value('light.tisch')).toBe('on');
    expect(home.attr('light.tisch', 'brightness')).toBe(102);
    expect(home.attr('light.tisch', 'color_temp_kelvin')).toBe(2400);
    home.call('light', 'turn_on', { hs_color: [0, 100] }, { entity_id: 'light.stehlampe' });
    expect(home.attr('light.stehlampe', 'rgb_color')).toEqual([255, 0, 0]);
  });

  it('schaltet mit dem Raumlicht alle Lampen des Raums', () => {
    const home = new DemoHome();
    home.call('homeassistant', 'turn_on', {}, { entity_id: 'light.esszimmer_licht' });
    expect(['light.tisch', 'light.glasschrank', 'light.regal', 'light.esszimmer_schrank'].map((id) => home.value(id))).toEqual(['on', 'on', 'on', 'on']);
    expect(home.value('light.esszimmer_licht')).toBe('on');
    home.call('homeassistant', 'toggle', {}, { entity_id: 'light.esszimmer_licht' });
    expect(home.value('light.tisch')).toBe('off');
    expect(home.value('light.esszimmer_licht')).toBe('off');
  });

  it('zaehlt das Laden des Autos im Hausstrom mit', () => {
    const p = powerAt(SESSION_START - 30 * 60_000);
    expect(p.parts.find((x) => x.id === CAR_ID)?.w).toBeGreaterThan(10_000);
    expect(p.w).toBeGreaterThan(10_000);
    expect(stromResult().known.some((l) => l.id === CAR_ID && l.icon === 'car')).toBe(true);
  });

  it('laedt das Auto bis zum Ladeziel und laesst es steuern', () => {
    const home = new DemoHome();
    expect(home.value(CAR.charging)).toBe('on');
    expect(Number(home.value(CAR.power))).toBeGreaterThan(9);
    home.call('number', 'set_value', { value: 60 }, { entity_id: CAR.limit });
    expect(home.value(CAR.charging)).toBe('off');
    expect(home.value(CAR.power)).toBe('0');
    home.call('number', 'set_value', { value: 100 }, { entity_id: CAR.limit });
    home.call('switch', 'turn_off', {}, { entity_id: CAR.switch });
    expect(home.value(CAR.charging)).toBe('off');
    home.call('climate', 'turn_on', {}, { entity_id: CAR.climate });
    home.call('climate', 'set_temperature', { temperature: 22 }, { entity_id: CAR.climate });
    expect(home.value(CAR.climate)).toBe('heat_cool');
    expect(home.attr(CAR.climate, 'temperature')).toBe(22);
    home.call('lock', 'unlock', {}, { entity_id: CAR.lock });
    vi.advanceTimersByTime(2000);
    expect(home.value(CAR.lock)).toBe('unlocked');
    expect(home.value('lock.haustuer')).toBe('locked');
  });

  it('meldet Aenderungen an einer Liste', () => {
    const home = new DemoHome();
    const seen: string[][] = [];
    home.onTodo('todo.einkauf', (items) => seen.push(items.map((i) => i.summary)));
    home.call('todo', 'add_item', { item: 'Butter' }, { entity_id: 'todo.einkauf' });
    expect(seen.at(-1)?.[0]).toBe('Butter');
  });

  it('faehrt die gewaehlten Raeume ab und kehrt zur Station zurueck', () => {
    const home = new DemoHome();
    home.call('script', 'turn_on', { rooms: [6] }, { entity_id: `script.${VACUUM.script}` });
    expect(home.value(VACUUM.entity)).toBe('cleaning');
    vi.advanceTimersByTime(10 * 60_000);
    expect(home.value(VACUUM.entity)).toBe('docked');
    expect(home.robot.trace.length).toBeGreaterThan(10);
  });
});

describe('Kartendatei der Demo', () => {
  it('liest sich mit dem Parser des Dashboards an derselben Stelle im Grundriss', () => {
    const route = cleaningRoute([7]);
    const file = mapFile(route[5], route, true);
    const trace = readTrace(String(file.fields[1]));
    const points = trace.flatMap((s) => s.points);
    const kitchen = VACUUM.rooms.find((r) => r.id === 7)!.area;
    expect(points.length).toBeGreaterThan(10);
    for (const [x, y] of points) {
      expect(x).toBeGreaterThanOrEqual(kitchen[0][0]);
      expect(x).toBeLessThanOrEqual(kitchen[1][0]);
      expect(y).toBeGreaterThanOrEqual(kitchen[0][1]);
      expect(y).toBeLessThanOrEqual(kitchen[2][1]);
    }
    expect(readZones(String(file.fields[4]))[0].points).toEqual([[368, 138], [512, 138], [512, 222], [368, 222]]);
  });
});

describe('Strom der Demo', () => {
  it('setzt die Leistung aus Grundlast und Verbrauchern zusammen', () => {
    const p = powerAt(Date.now());
    expect(p.w).toBe(p.base + p.parts.reduce((a, x) => a + x.w, 0));
    expect(p.base).toBeGreaterThan(100);
  });
  it('liefert die Aufteilung wie die HA-Integration', () => {
    const r = stromResult();
    expect(r.known.length).toBeGreaterThan(5);
    // Nur Stunden, in denen ein Geraet lief: morgens weniger als abends
    expect(r.partHours.length).toBeGreaterThan(5);
    expect(Object.values(r.hours).every((h) => h.length === 24)).toBe(true);
  });
});
