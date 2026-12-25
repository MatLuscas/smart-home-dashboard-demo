import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { VACUUM } from '../core/config';
import { readTrace, readZones } from '../core/vacuum-map';
import { HassHost } from '../core/backend/hass-backend';
import { monthly } from '../core/meters.calc';
import { DemoBackend, meterReadings } from './demo.backend';
import { CAR, DemoHome } from './demo-home';
import { cleaningRoute, mapFile } from './demo-vacuum';
import { outsideTemp } from './demo-climate';
import { CAR_ID, ODOMETER, SESSION_START, carSession, golfKm, golfTrips, odometerRows, powerAt, stromResult } from './demo-energy';
import { tripUse } from '../pages/energy/car/car.calc';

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

  it('zaehlt das Laden des Autos im Hausstrom mit, aber nicht dauernd', () => {
    const day = new Date(SESSION_START).setHours(0, 0, 0, 0);
    const s = carSession(new Date(day - 1).setHours(0, 0, 0, 0))!;
    expect(powerAt((s.from + s.to) / 2).w).toBeGreaterThan(10_000);
    expect(powerAt(s.to + 60_000).parts.some((x) => x.id === CAR_ID)).toBe(false);
    expect(powerAt(SESSION_START).parts.some((x) => x.id === CAR_ID)).toBe(false);
    expect(stromResult().known.some((l) => l.id === CAR_ID && l.icon === 'car')).toBe(true);
  });

  it('kuehlt einen Raum bei offenem Fenster aus und erholt sich danach', () => {
    const home = new DemoHome();
    // Zum Vergleich dieselbe Wohnung mit geschlossenem Fenster: die Kueche erholt sich je nach Uhrzeit noch vom eigenen
    // Lueften, das Schlafzimmerfenster darf daran nichts aendern
    const ref = new DemoHome();
    const t = () => Number(home.value('sensor.schlafzimmer_klima_temperatur'));
    const rh = () => Number(home.value('sensor.schlafzimmer_klima_luftfeuchtigkeit'));
    const before = [t(), rh()];
    home.call('homeassistant', 'toggle', {}, { entity_id: 'binary_sensor.schlafzimmer_fenster' });
    vi.advanceTimersByTime(2 * 60_000);
    const aired = [t(), rh()];
    // Im Sommer ist draussen kaum ein Unterschied, deshalb nur dann genau pruefen, wenn es draussen kalt ist
    if (outsideTemp(Date.now()) < 10) {
      expect(aired[0]).toBeLessThan(before[0] - 1.5);
      expect(aired[1]).toBeLessThan(before[1] - 5);
      expect(Math.abs(Number(home.value('sensor.kuche_temperatur')) - Number(ref.value('sensor.kuche_temperatur')))).toBeLessThan(0.5);
    }
    const rows = home.climate.history('sensor.schlafzimmer_klima_temperatur', SESSION_START - 3 * 3_600_000);
    expect(Number(rows.at(-1)!.s)).toBe(aired[0]);
    expect(home.climate.windowHistory('binary_sensor.schlafzimmer_fenster', SESSION_START - 3_600_000).at(-1)!.s).toBe('on');
    home.call('homeassistant', 'toggle', {}, { entity_id: 'binary_sensor.schlafzimmer_fenster' });
    vi.advanceTimersByTime(15 * 60_000);
    expect(Math.abs(t() - Number(ref.value('sensor.schlafzimmer_klima_temperatur')))).toBeLessThan(0.5);
  });

  it('laedt das Auto bis zum Ladeziel und laesst es steuern', () => {
    const home = new DemoHome();
    expect(home.value(CAR.charging)).toBe('off');
    home.call('switch', 'turn_on', {}, { entity_id: CAR.switch });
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
    home.call('button', 'press', {}, { entity_id: 'button.xpeng_l03_kofferraum' });
    expect(home.value('binary_sensor.xpeng_l03_kofferraum')).toBe('on');
    home.call('button', 'press', {}, { entity_id: 'button.xpeng_l03_fenster_schliessen' });
    expect(home.value('binary_sensor.xpeng_l03_fenster')).toBe('off');
    home.call('select', 'select_option', { option: 'Stufe 1' }, { entity_id: 'select.xpeng_l03_sitzheizung' });
    expect(home.value('select.xpeng_l03_sitzheizung')).toBe('Stufe 1');
    vi.setSystemTime(Date.now() + 16 * 60_000);
    vi.advanceTimersByTime(2000);
    expect(home.value('select.xpeng_l03_sitzheizung')).toBe('Aus');
    expect(home.value(CAR.climate)).toBe('heat_cool');
  });

  it('laesst Dauerlicht mit Ende setzen und merkt sich, was vor Alles aus brannte', () => {
    const home = new DemoHome();
    home.call('script', 'dauerlicht', { stunden: 3 });
    expect(home.value('input_boolean.kuche_automatisch_aus')).toBe('off');
    expect(home.value('switch.kuchenlampe')).toBe('on');
    const until = () => Number(home.attr('input_datetime.kuche_dauerlicht_bis', 'timestamp'));
    expect(until() * 1000 - Date.now()).toBeGreaterThan(2.9 * 3_600_000);
    home.call('input_datetime', 'set_datetime', { timestamp: 0 }, { entity_id: 'input_datetime.kuche_dauerlicht_bis' });
    expect(until()).toBe(0);
    home.call('input_text', 'set_value', { value: 'x' }, { entity_id: 'input_text.licht_vor_alles_aus' });
    expect(home.value('input_text.licht_vor_alles_aus')).toBe('x');
  });

  it('meldet Fahrten des Golfs passend zum Kilometerstand', () => {
    const now = Date.now(); const from = now - 7 * 86_400_000;
    const trips = golfTrips(from, now);
    const days = odometerRows(from, now, ODOMETER.golf, golfKm);
    expect(days.at(-1)!.state).toBe(ODOMETER.golf);
    expect(days.length).toBe(new Set(days.map((d) => new Date(d.start).toDateString())).size);
    expect(trips.km.length).toBeGreaterThan(3);
    expect(tripUse(trips, from).size).toBe(trips.km.length);
  });

  it('meldet Aenderungen an einer Liste', () => {
    const home = new DemoHome();
    const seen: string[][] = [];
    home.onTodo('todo.einkauf', (items) => seen.push(items.map((i) => i.summary)));
    home.call('todo', 'add_item', { item: 'Butter' }, { entity_id: 'todo.einkauf' });
    expect(seen.at(-1)?.[0]).toBe('Butter');
  });

  it('haelt nach dispose die Uhr an und meldet Beobachter ab', () => {
    const timers = vi.getTimerCount();
    const home = new DemoHome();
    const kept = vi.fn(); const gone = vi.fn();
    home.onChange(kept);
    home.onChange(gone)();
    vi.advanceTimersByTime(2000);
    expect(kept).toHaveBeenCalledTimes(1);
    expect(gone).not.toHaveBeenCalled();
    home.dispose();
    vi.advanceTimersByTime(10_000);
    expect(kept).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(timers);
  });

  it('verbindet neu, ohne die alte Seite weiter zu versorgen', () => {
    const backend = new DemoBackend();
    const a = {} as HassHost; const b = {} as HassHost;
    backend.connect(a); backend.connect(b);
    const [first, second] = [a.hass, b.hass];
    vi.advanceTimersByTime(2000);
    expect(a.hass).toBe(first);
    expect(b.hass).not.toBe(second);
    backend.ngOnDestroy();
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

describe('Zaehlerstaende der Demo', () => {
  it('liefert die Heizung monatlich, sonst bleibt der Verbrauch je Heizgradtag leer', () => {
    const months = monthly(meterReadings('wohnung:heizung').map((r) => ({ t: r.start, state: r.state, sum: r.sum })), 24);
    expect(months).toHaveLength(24);
    expect(months.some((m) => m.rough)).toBe(false);
    const by = (key: string) => months.filter((m) => m.key.endsWith(key)).map((m) => m.value);
    expect(Math.min(...by('-01'))).toBeGreaterThan(Math.max(...by('-07')) * 5);
    const year = months.slice(-12).reduce((a, m) => a + m.value, 0);
    expect(year).toBeGreaterThan(3500);
    expect(year).toBeLessThan(7000);
  });
});
