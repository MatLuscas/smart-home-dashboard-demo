import { describe, expect, it } from 'vitest';
import { EXPECT_MS, expectAfter, stillExpected } from './expected';
import { HassEntity } from './hass.types';

const states: Record<string, string> = { 'light.a': 'on', 'switch.b': 'off', 'light.weg': 'unavailable', 'lock.tuer': 'locked', 'media_player.tv': 'on' };
const of = (id: string) => states[id] ?? 'unavailable';
const entity = (state: string) => ({ state }) as HassEntity;

describe('expectAfter', () => {
  it('dreht beim Umschalten um', () => {
    expect(expectAfter('toggle', ['light.a', 'switch.b'], of, 0)).toEqual({
      'light.a': { state: 'off', until: EXPECT_MS }, 'switch.b': { state: 'on', until: EXPECT_MS },
    });
  });
  it('erwartet nichts, was schon so ist, nicht erreichbar ist oder nicht einfach schaltet', () => {
    expect(expectAfter('turn_on', ['light.a', 'light.weg', 'lock.tuer'], of, 0)).toEqual({});
    expect(expectAfter('turn_off', ['media_player.tv'], of, 0)).toEqual({});
    expect(expectAfter('open_cover', ['light.a'], of, 0)).toEqual({});
  });
});

describe('stillExpected', () => {
  const list = { 'light.a': { state: 'off' as const, until: 100 } };
  it('gilt, bis HA es meldet', () => {
    expect(stillExpected(list, { 'light.a': entity('on') }, 50)).toBe(list);
    expect(stillExpected(list, { 'light.a': entity('off') }, 50)).toEqual({});
  });
  it('faellt nach der Zeit auf den echten Zustand zurueck', () => {
    expect(stillExpected(list, { 'light.a': entity('on') }, 100)).toEqual({});
  });
});
