import { ROOM_CLIMATE } from '../core/config';
import { absoluteHumidity } from '../core/data.service';
import { noise } from './demo-data';
import { SESSION_START } from './demo-energy';

const MIN = 60_000;
const HOUR = 3_600_000;
const DAY = 86_400_000;

export const OUTSIDE_HUMIDITY = 81;

/** Aussentemperatur nach Jahres- und Tageszeit */
export function outsideTemp(t: number) {
  const d = new Date(t);
  const winter = Math.cos(((d.getMonth() + 0.5) / 12) * 2 * Math.PI);
  return 11 - 9 * winter + 3 * Math.sin(((d.getHours() - 9) / 24) * 2 * Math.PI);
}

/** Wann gewoehnlich gelueftet wird: Stunde, Spielraum und Dauer in Minuten */
const AIRING: Record<string, { h: number; spread: number; min: number }[]> = {
  'binary_sensor.schlafzimmer_fenster': [{ h: 7, spread: 40, min: 14 }, { h: 21, spread: 50, min: 10 }],
  'binary_sensor.kuche_fenster': [{ h: 13, spread: 40, min: 8 }, { h: 19, spread: 40, min: 12 }],
  'binary_sensor.balkon_tur': [{ h: 10, spread: 60, min: 9 }, { h: 17, spread: 40, min: 7 }],
  'binary_sensor.buro_fenster': [{ h: 9, spread: 50, min: 15 }],
};
export const isWindow = (id: string) => id in AIRING;

interface Period { from: number; to: number }

/** Lueftungszeiten vor dem Start der Sitzung; jeder Tag etwas anders, aber immer gleich */
export function airings(id: string, from: number): Period[] {
  const out: Period[] = [];
  const d = new Date(from); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - 1);
  for (; d.getTime() < SESSION_START; d.setDate(d.getDate() + 1)) {
    for (const a of AIRING[id] ?? []) {
      const r = noise(Math.round(d.getTime() / DAY) * 7 + a.h + id.length);
      const start = new Date(d).setHours(a.h, Math.floor(r * a.spread));
      const to = start + a.min * (0.8 + r * 0.6) * MIN;
      if (to > from && to < SESSION_START - 5 * MIN) out.push({ from: start, to });
    }
  }
  return out;
}

/** Anteil der Aussenluft im Raum, 0 bis 1: steigt bei offenem Fenster schnell und faellt danach langsam wieder */
const mix = (share: number, open: boolean, ms: number, tauOpen: number, tauClosed: number) =>
  open ? 1 - (1 - share) * Math.exp(-ms / tauOpen) : share * Math.exp(-ms / tauClosed);

function pastShare(windows: string[], t: number) {
  let share = 0;
  let at = t - 12 * HOUR;
  for (const p of windows.flatMap((id) => airings(id, at)).filter((x) => x.from < t).sort((a, b) => a.from - b.from)) {
    share = mix(share, false, Math.max(0, p.from - at), 9 * MIN, 45 * MIN);
    at = Math.max(at, Math.min(p.to, t));
    share = mix(share, true, at - p.from, 9 * MIN, 45 * MIN);
  }
  return mix(share, false, t - at, 9 * MIN, 45 * MIN);
}

/** Tagesgang und kleine Schwankungen, auf 0 beim Start der Sitzung */
function wave(t: number, seed: number) {
  const at = (x: number) => {
    const d = new Date(x);
    const k = Math.floor(x / (20 * MIN));
    const f = x / (20 * MIN) - k;
    return Math.sin(((d.getHours() + d.getMinutes() / 60 - 15) / 24) * 2 * Math.PI) + (noise(k + seed) * (1 - f) + noise(k + 1 + seed) * f - 0.5) * 0.4;
  };
  return at(t) - at(SESSION_START);
}

interface Sensor { room: string; kind: 't' | 'rh'; offset: number }

/**
 * Raumklima der Demo: Temperatur und Luftfeuchte gehen runter, solange ein Fenster des Raums offen ist, und erholen sich
 * danach. Frueher in echter Zeit, waehrend der Sitzung im Zeitraffer, damit man es beim Zusehen merkt.
 */
export class DemoClimate {
  private readonly base: Record<string, { t: number; rh: number }> = {
    kuche: { t: 21.4, rh: 52 }, wohnzimmer: { t: 21.9, rh: 47 }, schlafzimmer: { t: 18.6, rh: 58 },
  };
  private readonly sensors: Record<string, Sensor> = {};
  private readonly share: Record<string, number> = {};
  private readonly samples: { t: number; share: Record<string, number> }[] = [];
  private readonly windowLog: Record<string, { t: number; on: boolean }[]> = {};

  constructor() {
    for (const room of Object.keys(this.base)) {
      const c = ROOM_CLIMATE[room];
      this.sensors[c.temperature] = { room, kind: 't', offset: 0 };
      this.sensors[c.humidity] = { room, kind: 'rh', offset: 0 };
      if (c.second) {
        this.sensors[c.second.temperature] = { room, kind: 't', offset: 0.3 };
        this.sensors[c.second.humidity] = { room, kind: 'rh', offset: -1 };
      }
      this.share[room] = pastShare(c.windows, SESSION_START);
    }
  }

  get ids() { return Object.keys(this.sensors); }
  has(id: string) { return id in this.sensors; }

  /** Ein Takt: `open` sagt, ob ein Kontakt gerade offen ist */
  step(seconds: number, open: (id: string) => boolean) {
    const now = Date.now();
    for (const id of Object.keys(AIRING)) {
      const log = (this.windowLog[id] ??= []);
      if ((log.at(-1)?.on ?? false) !== open(id)) log.push({ t: now, on: open(id) });
    }
    for (const room of Object.keys(this.base)) {
      this.share[room] = mix(this.share[room], ROOM_CLIMATE[room].windows.some(open), seconds * 1000, 40_000, 150_000);
    }
    if (now - (this.samples.at(-1)?.t ?? 0) >= 10_000) this.samples.push({ t: now, share: { ...this.share } });
  }

  /** Wert jetzt */
  value(id: string) { return this.at(id, Date.now(), this.share[this.sensors[id].room]); }

  /** Wert zu einem frueheren Zeitpunkt */
  past(id: string, t: number) {
    const { room } = this.sensors[id];
    const share = t < SESSION_START ? pastShare(ROOM_CLIMATE[room].windows, t) : (this.samples.filter((s) => s.t <= t).at(-1)?.share[room] ?? this.share[room]);
    return this.at(id, t, share);
  }

  private at(id: string, t: number, share: number) {
    const { room, kind, offset } = this.sensors[id];
    const warm = this.base[room].t + wave(t, room.length) * 0.6;
    const rh = this.base[room].rh + wave(t, room.length + 50) * 3;
    const outside = outsideTemp(t);
    const temp = warm - share * 0.22 * (warm - outside);
    if (kind === 't') return Math.round((temp + offset) * 10) / 10;
    // Beim Lueften tauscht sich die Feuchte schneller aus als die Waerme, die in Waenden und Moebeln steckt
    const inside = absoluteHumidity(warm, rh);
    const water = inside - share * 0.75 * (inside - absoluteHumidity(outside, OUTSIDE_HUMIDITY));
    return Math.round(Math.min(95, (water / absoluteHumidity(temp, 100)) * 100) + offset);
  }

  /** Verlauf wie history/history_during_period */
  history(id: string, from: number) {
    const now = Date.now();
    const step = Math.max(2 * MIN, (now - from) / 400);
    const rows: { s: string; lu: number }[] = [];
    for (let t = from; t < Math.min(now, SESSION_START); t += step) rows.push({ s: String(this.past(id, t)), lu: t / 1000 });
    for (const x of this.samples) if (x.t >= from) rows.push({ s: String(this.at(id, x.t, x.share[this.sensors[id].room])), lu: x.t / 1000 });
    return [...rows, { s: String(this.value(id)), lu: now / 1000 }];
  }

  /** Verlauf eines Kontakts: die Lueftungszeiten davor und was in der Sitzung geoeffnet wurde */
  windowHistory(id: string, from: number) {
    const rows = [{ s: 'off', lu: from / 1000 }];
    for (const p of airings(id, from)) rows.push({ s: 'on', lu: Math.max(from, p.from) / 1000 }, { s: 'off', lu: p.to / 1000 });
    for (const x of this.windowLog[id] ?? []) rows.push({ s: x.on ? 'on' : 'off', lu: x.t / 1000 });
    return rows;
  }
}
