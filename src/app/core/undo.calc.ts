import { HassEntity } from './hass.types';

/** Zustand einer Lampe oder des Dauerlicht-Schalters, bevor etwas geschaltet wurde */
export interface Before { id: string; on: boolean; data: Record<string, unknown>; until?: { entity: string; timestamp: number } }

/** Ein Aufruf in HA */
export interface Call { domain: string; service: string; ids: string[]; data: Record<string, unknown> }

/** Was sich zurueckholen laesst: an oder aus, Helligkeit und Farbe; null, wenn das Geraet gerade nicht erreichbar ist */
export function before(e: HassEntity | undefined, adaptive: boolean): Before | null {
  if (!e || (e.state !== 'on' && e.state !== 'off')) return null;
  const a = e.attributes;
  const data: Record<string, unknown> = {};
  if (e.state === 'on' && e.entity_id.startsWith('light.')) {
    if (a['brightness'] != null) data['brightness'] = a['brightness'];
    // Adaptive Lampen folgen dem Tageslicht, ihr Weiss von vorhin waere inzwischen falsch
    if (!adaptive) {
      if (a['color_mode'] === 'color_temp' && a['color_temp_kelvin']) data['color_temp_kelvin'] = a['color_temp_kelvin'];
      else if (a['hs_color'] && a['color_mode'] !== 'color_temp') data['hs_color'] = a['hs_color'];
    }
  }
  return { id: e.entity_id, on: e.state === 'on', data };
}

/**
 * Hat seit dem letzten Blick jemand etwas geschaltet? Eine Lampe ging an oder ein Dauerlicht begann (`input_boolean` geht aus).
 * In `motion` stehen die Lampen, die auch der Bewegungsmelder einschaltet: sie zaehlen nur, wenn ein Mensch sie bedient hat.
 */
export function switchedSince(seen: Record<string, string>, now: (HassEntity | undefined)[], motion: Set<string>): boolean {
  return now.some((e) => {
    if (!e) return false;
    const [from, to] = e.entity_id.startsWith('input_boolean.') ? ['on', 'off'] : ['off', 'on'];
    return seen[e.entity_id] === from && e.state === to && (!motion.has(e.entity_id) || !!e.context?.user_id);
  });
}

/** So viel spaeter als "Alles aus" ist es kein Nachzuegler mehr */
const LATE_MS = 10_000;

/** Dasselbe fuer eine Seite, die erst jetzt aufgeht und den Wechsel nicht gesehen hat: nach der Uhrzeit der letzten Aenderung */
export function touchedAfter(at: number, now: (HassEntity | undefined)[], motion: Set<string>): boolean {
  return now.some((e) => {
    if (!e || (e.state !== 'on' && e.state !== 'off') || Date.parse(e.last_changed) <= at + LATE_MS) return false;
    if (e.entity_id.startsWith('input_boolean.')) return e.state === 'off';
    return !motion.has(e.entity_id) || !!e.context?.user_id;
  });
}

/** Ein input_text fasst nicht mehr */
const MAX = 255;

/**
 * Stand vor "Alles aus" als kurzer Text fuer den Helfer in HA: Zahl der Lampen, Zeit, dann je Lampe ihre Stelle in `order` mit
 * Helligkeit (b), Weiss (k), Farbton und Saettigung (h), beim Dauerlicht s und sein Ende. Was aus war, fehlt.
 */
export function pack(at: number, list: Before[], order: string[]): string {
  const items = (color: boolean) => list.flatMap((b) => {
    const i = order.indexOf(b.id);
    const steady = b.id.startsWith('input_boolean.');
    if (i < 0 || b.on === steady) return [];
    if (steady) return [`${i}s${b.until?.timestamp ?? ''}`];
    const d = b.data;
    const hs = d['hs_color'] as number[] | undefined;
    return [`${i}${d['brightness'] != null ? `b${d['brightness']}` : ''}${color && d['color_temp_kelvin'] ? `k${d['color_temp_kelvin']}` : ''}${color && hs ? `h${hs.map(Math.round).join(',')}` : ''}`];
  });
  const text = (color: boolean) => [order.length, at, ...items(color)].join(';');
  const full = text(true);
  // Lieber ohne Farben als gar nicht
  return full.length <= MAX ? full : text(false).slice(0, MAX);
}

/** Liest `pack`; null, wenn nichts darin steht oder eine andere Version mit anderen Lampen es geschrieben hat */
export function unpack(text: string, order: string[], until: (id: string) => string | undefined): { at: number; list: Before[] } | null {
  const [count, at, ...items] = text.split(';');
  if (!items.length || Number(count) !== order.length || !(Number(at) > 0)) return null;
  const list = items.flatMap((x): Before[] => {
    const m = /^(\d+)(?:s(-?[\d.]*)|(?:b(\d+))?(?:k(\d+))?(?:h(\d+),(\d+))?)$/.exec(x);
    const id = m && order[Number(m[1])];
    if (!id) return [];
    if (id.startsWith('input_boolean.')) {
      const entity = until(id);
      return [{ id, on: false, data: {}, ...(entity && m[2] ? { until: { entity, timestamp: Number(m[2]) } } : {}) }];
    }
    return [{ id, on: true, data: {
      ...(m[3] ? { brightness: Number(m[3]) } : {}), ...(m[4] ? { color_temp_kelvin: Number(m[4]) } : {}), ...(m[5] ? { hs_color: [Number(m[5]), Number(m[6])] } : {}),
    } }];
  });
  return list.length ? { at: Number(at), list } : null;
}

/** Aufrufe, die den Stand von vorher wiederherstellen; `kelvin` ist das Weiss fuer eine adaptive Lampe, die gerade aus ist */
export function restoreCalls(list: Before[], kelvin: (id: string) => number | undefined, now: number): Call[] {
  const calls: Call[] = [];
  const plain = { on: [] as string[], off: [] as string[] };
  for (const b of list) {
    const white = b.on ? kelvin(b.id) : undefined;
    const data = white ? { ...b.data, color_temp_kelvin: white } : b.data;
    if (b.until && !b.on) {
      // Dauerlicht: erst das Ende, dann der Schalter, wie im Skript dauerlicht. Ist es schon vorbei, endet es sowieso
      if (b.until.timestamp > 978_307_200 && b.until.timestamp * 1000 <= now) continue;
      calls.push({ domain: 'input_datetime', service: 'set_datetime', ids: [b.until.entity], data: { timestamp: b.until.timestamp } });
    }
    if (b.on && Object.keys(data).length) calls.push({ domain: 'light', service: 'turn_on', ids: [b.id], data });
    else plain[b.on ? 'on' : 'off'].push(b.id);
  }
  if (plain.off.length) calls.push({ domain: 'homeassistant', service: 'turn_off', ids: plain.off, data: {} });
  if (plain.on.length) calls.push({ domain: 'homeassistant', service: 'turn_on', ids: plain.on, data: {} });
  return calls;
}
