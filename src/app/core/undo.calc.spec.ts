import { describe, expect, it } from 'vitest';
import { HassEntity } from './hass.types';
import { Before, before, pack, restoreCalls, switchedSince, touchedAfter, unpack } from './undo.calc';

const e = (entity_id: string, state: string, attributes: Record<string, unknown> = {}) => ({ entity_id, state, attributes }) as HassEntity;
const none = () => undefined;

describe('before', () => {
  it('merkt sich Helligkeit und Farbe einer Lampe, die an ist', () => {
    expect(before(e('light.a', 'on', { brightness: 80, color_mode: 'color_temp', color_temp_kelvin: 2700, hs_color: [30, 60] }), false))
      .toEqual({ id: 'light.a', on: true, data: { brightness: 80, color_temp_kelvin: 2700 } });
    expect(before(e('light.a', 'on', { brightness: 80, color_mode: 'hs', hs_color: [10, 90] }), false)?.data).toEqual({ brightness: 80, hs_color: [10, 90] });
  });
  it('laesst das Weiss adaptiver Lampen weg', () => {
    expect(before(e('light.a', 'on', { brightness: 80, color_mode: 'color_temp', color_temp_kelvin: 2700 }), true)?.data).toEqual({ brightness: 80 });
  });
  it('kennt nur an und aus', () => {
    expect(before(e('light.a', 'unavailable'), false)).toBeNull();
    expect(before(undefined, false)).toBeNull();
    expect(before(e('switch.b', 'off'), false)).toEqual({ id: 'switch.b', on: false, data: {} });
  });
});

describe('switchedSince', () => {
  const motion = new Set(['switch.kueche']);
  const by = (x: HassEntity, user_id: string | null) => ({ ...x, context: { user_id } });
  it('meldet eine Lampe, die angeht, und ein neues Dauerlicht', () => {
    expect(switchedSince({ 'light.a': 'off' }, [e('light.a', 'on')], motion)).toBe(true);
    expect(switchedSince({ 'input_boolean.k': 'on' }, [e('input_boolean.k', 'off')], motion)).toBe(true);
  });
  it('uebergeht, was nur ausgeht oder wieder erreichbar ist', () => {
    expect(switchedSince({ 'light.a': 'on', 'light.b': 'unavailable', 'input_boolean.k': 'off' },
      [e('light.a', 'off'), e('light.b', 'on'), e('input_boolean.k', 'on'), undefined], motion)).toBe(false);
  });
  it('unterscheidet den Bewegungsmelder von einem Menschen', () => {
    expect(switchedSince({ 'switch.kueche': 'off' }, [by(e('switch.kueche', 'on'), null)], motion)).toBe(false);
    expect(switchedSince({ 'switch.kueche': 'off' }, [by(e('switch.kueche', 'on'), 'abc')], motion)).toBe(true);
  });
});

describe('touchedAfter', () => {
  const at = Date.parse('2026-12-25T00:00:00Z');
  const late = (id: string, state: string, s: number, user_id: string | null = null) => ({ ...e(id, state), last_changed: new Date(at + s * 1000).toISOString(), context: { user_id } });
  it('erkennt spaeteres Schalten, nicht das Ausgehen selbst', () => {
    expect(touchedAfter(at, [late('light.a', 'off', 2), late('light.b', 'off', -500)], new Set())).toBe(false);
    expect(touchedAfter(at, [late('light.a', 'on', 60)], new Set())).toBe(true);
    expect(touchedAfter(at, [late('light.a', 'off', 60)], new Set())).toBe(true);
    expect(touchedAfter(at, [late('light.a', 'unavailable', 60)], new Set())).toBe(false);
  });
  it('uebergeht den Bewegungsmelder und das Ende des Dauerlichts', () => {
    const motion = new Set(['switch.kueche']);
    expect(touchedAfter(at, [late('switch.kueche', 'on', 60), late('input_boolean.k', 'on', 60)], motion)).toBe(false);
    expect(touchedAfter(at, [late('switch.kueche', 'on', 60, 'abc')], motion)).toBe(true);
    expect(touchedAfter(at, [late('input_boolean.k', 'off', 60)], motion)).toBe(true);
  });
});

describe('pack und unpack', () => {
  const order = ['light.a', 'light.b', 'switch.c', 'input_boolean.k'];
  const until = () => 'input_datetime.k_bis';
  it('bringt alles zurueck, was an war', () => {
    const list: Before[] = [
      { id: 'light.a', on: true, data: { brightness: 80, color_temp_kelvin: 2700 } }, { id: 'light.b', on: true, data: { brightness: 200, hs_color: [30, 61] } },
      { id: 'switch.c', on: true, data: {} }, { id: 'input_boolean.k', on: false, data: {}, until: { entity: 'input_datetime.k_bis', timestamp: 978303600 } },
    ];
    expect(unpack(pack(1766620800000, list, order), order, until)).toEqual({ at: 1766620800000, list });
  });
  it('laesst weg, was aus war, und liest nichts Fremdes', () => {
    const text = pack(5, [{ id: 'light.a', on: false, data: {} }, { id: 'switch.c', on: true, data: {} }, { id: 'input_boolean.k', on: true, data: {} }], order);
    expect(unpack(text, order, until)?.list).toEqual([{ id: 'switch.c', on: true, data: {} }]);
    for (const x of ['', 'unknown', 'unavailable', '4;5']) expect(unpack(x, order, until)).toBeNull();
    expect(unpack(text, ['light.a'], until)).toBeNull();
  });
  it('passt in 255 Zeichen', () => {
    const many = Array.from({ length: 14 }, (_, i) => `light.${i}`);
    const text = pack(1766620800000, many.map((id) => ({ id, on: true, data: { brightness: 200, hs_color: [300, 100] } })), many);
    expect(text.length).toBeLessThanOrEqual(255);
    expect(unpack(text, many, until)?.list.length).toBe(14);
  });
});

describe('restoreCalls', () => {
  it('stellt jede Lampe so wieder her, wie sie war', () => {
    expect(restoreCalls([
      { id: 'light.a', on: true, data: { brightness: 80 } }, { id: 'switch.b', on: true, data: {} }, { id: 'light.c', on: false, data: {} },
    ], none, 0)).toEqual([
      { domain: 'light', service: 'turn_on', ids: ['light.a'], data: { brightness: 80 } },
      { domain: 'homeassistant', service: 'turn_off', ids: ['light.c'], data: {} },
      { domain: 'homeassistant', service: 'turn_on', ids: ['switch.b'], data: {} },
    ]);
  });
  it('gibt adaptiven Lampen das Weiss von jetzt', () => {
    expect(restoreCalls([{ id: 'light.a', on: true, data: { brightness: 80 } }], () => 3000, 0)[0].data).toEqual({ brightness: 80, color_temp_kelvin: 3000 });
  });
  it('setzt beim Dauerlicht erst das Ende, abgelaufenes bleibt aus', () => {
    const steady = { id: 'input_boolean.k', on: false, data: {}, until: { entity: 'input_datetime.k', timestamp: 2_000_000_000 } };
    expect(restoreCalls([steady], none, 0).map((c) => c.service)).toEqual(['set_datetime', 'turn_off']);
    expect(restoreCalls([steady], none, 2_100_000_000_000)).toEqual([]);
  });
});
