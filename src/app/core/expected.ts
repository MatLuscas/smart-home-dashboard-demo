import { HassEntity } from './hass.types';

/** So lange gilt der erwartete Zustand hoechstens; meldet HA bis dahin nichts anderes, steht wieder der echte da */
export const EXPECT_MS = 4000;

/** Was ein Tipp bewirken soll: neuer Zustand, bis er da ist oder die Zeit um ist */
export interface Expected { state: 'on' | 'off'; until: number }

/** Nur was einfach an oder aus ist. Schloss, Rollladen, Medien und Szenen zeigen weiter nur, was HA meldet */
const DOMAINS = ['light', 'switch', 'input_boolean', 'automation'];

/**
 * Erwarteter Zustand je Entitaet nach einem Aufruf, leer wenn der Dienst nicht einfach schaltet. `state` liefert den
 * gerade angezeigten Zustand; was nicht an oder aus ist (nicht erreichbar), bleibt, wie es ist.
 */
export function expectAfter(service: string, ids: string[], state: (id: string) => string, now: number): Record<string, Expected> {
  if (!['turn_on', 'turn_off', 'toggle'].includes(service)) return {};
  const out: Record<string, Expected> = {};
  for (const id of ids) {
    const old = state(id);
    if (!DOMAINS.includes(id.split('.')[0]) || (old !== 'on' && old !== 'off')) continue;
    const next = service === 'toggle' ? (old === 'on' ? 'off' : 'on') : service === 'turn_on' ? 'on' : 'off';
    if (next !== old) out[id] = { state: next, until: now + EXPECT_MS };
  }
  return out;
}

/** Ohne die, die HA inzwischen so meldet oder deren Zeit um ist; dasselbe Objekt, wenn nichts wegfaellt */
export function stillExpected(list: Record<string, Expected>, states: Record<string, HassEntity>, now: number) {
  const keep = Object.entries(list).filter(([id, x]) => x.until > now && states[id]?.state !== x.state);
  return keep.length === Object.keys(list).length ? list : Object.fromEntries(keep);
}
