import { Injectable, OnDestroy } from '@angular/core';
import { HassBackend, HassHost } from '../core/backend/hass-backend';
import { ENERGY, METERS, POWER_METER } from '../core/config';
import { powerTariffs, spotPrice, tariffAt } from '../core/power.calc';
import { statId } from '../core/power.model';
import { Hass, HassConnection } from '../core/hass.types';
import { DEMO_PRIVATE, DEMO_USER, DEMO_USERS, demoEvents, noise } from './demo-data';
import { DEMO_LOADS, carLog, loadDayRows, meterRows, powerHistory, spotAt, stromResult, CAR_ID, GOLF_ID, ODOMETER, carHourRows, carPowerHistory, golfKm, golfTrips, odometerRows } from './demo-energy';
import { isWindow } from './demo-climate';
import { CAR, DemoHome, GOLF } from './demo-home';
import { mapFile } from './demo-vacuum';

const HOUR = 3_600_000;
const DAY = 86_400_000;
type Msg = Record<string, unknown>;

/**
 * Simuliertes Home Assistant fuer die Demo: dieselbe Schnittstelle wie die WebSocket-Verbindung (`hass` mit Zustaenden,
 * callService und einer Verbindung fuer Nachrichten), aber alles kommt aus DemoHome. So laufen alle Ansichten und Dienste
 * des Dashboards unveraendert.
 */
@Injectable()
export class DemoBackend extends HassBackend implements OnDestroy {
  readonly home = new DemoHome();
  /** Systemdaten wie frontend/get_system_data, nur im Speicher dieser Seite */
  private readonly system = new Map<string, unknown>([['wohnung_privat', DEMO_PRIVATE]]);
  private readonly systemSubs = new Map<string, ((m: { value: unknown }) => void)[]>();

  private disconnect = () => undefined as void;

  ngOnDestroy() {
    this.disconnect();
    this.home.dispose();
  }

  connect(host: HassHost) {
    // Erneutes Verbinden ersetzt die alte Anmeldung
    this.disconnect();
    const connection: HassConnection = {
      connected: true,
      sendMessagePromise: <T>(msg: Msg) => this.answer(msg).then((r) => r as T),
      subscribeMessage: <T>(cb: (m: T) => void, msg: Msg) => Promise.resolve(this.subscribe(msg, cb as (m: unknown) => void)),
    };
    const make = (): Hass => ({
      states: { ...this.home.states },
      user: { name: DEMO_USER.name },
      connection,
      callService: (domain, service, data, target) => delay(this.home.call(domain, service, data ?? {}, target as { entity_id?: string | string[] })),
      callApi: <T>(method: string, path: string) => delay((path.startsWith('calendars/') ? demoEvents() : []) as T),
    });
    host.offline = false;
    host.hass = make();
    this.disconnect = this.home.onChange(() => (host.hass = make()));
  }

  private subscribe(msg: Msg, cb: (m: unknown) => void): () => void {
    switch (msg['type']) {
      case 'weather/subscribe_forecast': {
        cb({ forecast: forecast(msg['forecast_type'] === 'hourly') });
        return () => undefined;
      }
      case 'todo/item/subscribe':
        return this.home.onTodo(String(msg['entity_id']), (items) => cb({ items }));
      case 'wohnung_strom/subscribe': {
        const send = () => { const r = stromResult(); cb({ ...r, parts: r.parts }); };
        setTimeout(send, 300);
        // HA meldet minuetlich; startet oder endet das Laden, kommt es gleich
        let sent = carLog.length;
        let at = Date.now();
        const timer = setInterval(() => {
          if (carLog.length === sent && Date.now() - at < 60_000) return;
          sent = carLog.length;
          at = Date.now();
          send();
        }, 2000);
        return () => clearInterval(timer);
      }
      case 'frontend/subscribe_system_data': {
        const key = String(msg['key']);
        const list = this.systemSubs.get(key) ?? [];
        list.push(cb);
        this.systemSubs.set(key, list);
        cb({ value: this.system.get(key) ?? null });
        return () => this.systemSubs.set(key, (this.systemSubs.get(key) ?? []).filter((x) => x !== cb));
      }
      default:
        return () => undefined;
    }
  }

  private async answer(msg: Msg): Promise<unknown> {
    await delay(null);
    switch (msg['type']) {
      case 'auth/current_user': return { id: DEMO_USER.id, name: DEMO_USER.name, is_admin: true };
      case 'config/auth/list': return DEMO_USERS;
      case 'frontend/get_system_data': return { value: this.system.get(String(msg['key'])) ?? null };
      case 'frontend/set_system_data': {
        const key = String(msg['key']);
        this.system.set(key, msg['value']);
        for (const cb of this.systemSubs.get(key) ?? []) cb({ value: msg['value'] });
        return null;
      }
      case 'call_service': {
        if (msg['domain'] === 'xiaomi_miot' && msg['service'] === 'request_xiaomi_api') {
          const r = this.home.robot;
          const moving = ['cleaning', 'returning', 'paused'].includes(this.home.value('vacuum.robi_robot_cleaner'));
          const file = mapFile(moving ? r.pos : null, r.trace, this.home.value('select.robi_clean_mode') !== 'OnlySweep');
          return { response: { result: { url: `data:application/json,${encodeURIComponent(JSON.stringify(file))}` } } };
        }
        return { response: this.home.call(String(msg['domain']), String(msg['service']), (msg['service_data'] as Msg) ?? {}, msg['target'] as { entity_id?: string }) };
      }
      case 'config/entity_registry/list_for_display': {
        const trackers = Object.keys(this.home.states).filter((id) => id.startsWith('device_tracker.'));
        return {
          entities: trackers.flatMap((ei) => {
            const key = ei.split('.')[1];
            return [{ ei, di: `dev-${key}`, pl: 'fritz' }, { ei: `switch.${key}_internetzugang`, di: `dev-${key}`, pl: 'fritz', tk: 'internet_access' }];
          }),
        };
      }
      case 'history/history_during_period': return this.historyOf(msg);
      case 'recorder/statistics_during_period': return this.statistics(msg);
      case 'logbook/get_events': {
        const from = Date.parse(String(msg['start_time'])) / 1000;
        const to = msg['end_time'] ? Date.parse(String(msg['end_time'])) / 1000 : Infinity;
        const ids = (msg['entity_ids'] as string[] | undefined) ?? [];
        return this.home.log.filter((e) => e.when >= from && e.when <= to && (!ids.length || ids.includes(e.entity_id ?? '') || e.entity_id?.startsWith('scene.')));
      }
      case 'recorder/import_statistics': case 'recorder/clear_statistics': return null;
      default: return null;
    }
  }

  /** Verlauf: Leistung aus der Simulation, Zahlen als Welle um den jetzigen Wert, Schalter mit ein paar Wechseln */
  private historyOf(msg: Msg) {
    const from = Date.parse(String(msg['start_time']));
    const now = Date.now();
    const out: Record<string, { s: string; lu: number; lc?: number }[]> = {};
    for (const id of (msg['entity_ids'] as string[]) ?? []) {
      if (id === POWER_METER.power) { out[id] = powerHistory(from); continue; }
      if (id === CAR.power) { out[id] = carPowerHistory(from); continue; }
      const part = (Object.keys(GOLF.trip) as (keyof typeof GOLF.trip)[]).find((k) => GOLF.trip[k] === id);
      if (part) { out[id] = golfTrips(from, now)[part]; continue; }
      if (this.home.climate.has(id)) { out[id] = this.home.climate.history(id, from); continue; }
      if (isWindow(id)) { out[id] = this.home.climate.windowHistory(id, from); continue; }
      const e = this.home.states[id];
      if (!e) continue;
      const v = Number(e.state);
      if (!isNaN(v) && e.state !== '') {
        const rows = [];
        const step = Math.max(5 * 60_000, (now - from) / 400);
        for (let t = from; t < now; t += step) {
          const daily = Math.sin(((new Date(t).getHours() + new Date(t).getMinutes() / 60 - 15) / 24) * 2 * Math.PI);
          const amp = id.includes('feucht') ? 6 : 1.1;
          rows.push({ s: (v + daily * amp + (noise(t / step + id.length) - 0.5) * amp * 0.4).toFixed(1), lu: t / 1000 });
        }
        rows.push({ s: e.state, lu: now / 1000 });
        out[id] = rows;
        continue;
      }
      // Zustaende: der jetzige seit last_changed, davor im Wechsel
      const since = Date.parse(e.last_changed);
      const other = e.state === 'on' ? 'off' : e.state === 'off' ? 'on' : e.state === 'home' ? 'not_home' : e.state === 'not_home' ? 'home' : e.state;
      const rows: { s: string; lu: number }[] = [];
      for (let t = from, k = 0; t < since; k++) {
        const len = (0.5 + noise(t / HOUR + k) * 7) * HOUR;
        rows.push({ s: k % 2 ? other : e.state === 'on' ? 'off' : e.state, lu: t / 1000 });
        t += k % 2 ? len : 0.3 * len;
      }
      rows.push({ s: e.state, lu: Math.max(from, since) / 1000 });
      out[id] = rows;
    }
    return out;
  }

  private statistics(msg: Msg) {
    const ids = (msg['statistic_ids'] as string[]) ?? [];
    const start = Date.parse(String(msg['start_time']));
    const end = msg['end_time'] ? Date.parse(String(msg['end_time'])) : Date.now();
    const period = (msg['period'] as 'hour' | 'day' | 'month' | '5minute') ?? 'hour';
    const out: Record<string, unknown[]> = {};
    const power = (period === '5minute' ? 'hour' : period) as 'hour' | 'day' | 'month';
    // Kosten wie im HA-Energie-Dashboard mit der Preis-Entitaet: jede Stunde zum Preis, der damals galt
    const tariffs = powerTariffs(DEMO_PRIVATE.costs.power);
    const price = (from: number, to: number) => {
      const t = tariffAt(tariffs, from);
      if (!t?.dynamic) return t?.price ?? 0;
      let sum = 0; let n = 0;
      for (let x = from; x < to; x += 15 * 60_000, n++) sum += spotAt(x);
      return spotPrice(sum / Math.max(1, n), t.markup ?? 0, ENERGY.spot.vat);
    };
    if (ids.includes(POWER_METER.total) || ids.includes(POWER_METER.cost)) {
      const rows = meterRows(Math.max(start, Date.now() - 400 * DAY), end, power, price);
      out[POWER_METER.total] = rows.energy;
      out[POWER_METER.cost] = rows.cost;
    }
    for (const l of [...DEMO_LOADS.map((x) => x.id), 'grundverbrauch']) {
      if (!ids.includes(statId(l))) continue;
      const from = Math.max(start, Date.now() - 400 * DAY);
      out[statId(l)] = (l === CAR_ID || l === GOLF_ID) && power === 'hour' ? carHourRows(l, from) : loadDayRows(l, from);
    }
    for (const m of METERS) if (ids.includes(m.id)) out[m.id] = meterReadings(m.id);
    if (ids.includes(CAR.odometer)) out[CAR.odometer] = odometerRows(Math.max(start, Date.now() - 60 * DAY), end);
    if (ids.includes(GOLF.odometer)) out[GOLF.odometer] = odometerRows(Math.max(start, Date.now() - 60 * DAY), end, ODOMETER.golf, golfKm);
    // Mittelwerte (Klima, Toner): sanfte Kurve um den jetzigen Wert
    for (const id of ids) {
      if (out[id]) continue;
      const v = Number(this.home.value(id));
      if (isNaN(v)) continue;
      const step = period === 'hour' ? HOUR : period === 'day' ? DAY : period === '5minute' ? 300_000 : 30 * DAY;
      const rows = [];
      const toner = id.includes('toner');
      for (let t = Math.max(start, Date.now() - 800 * DAY); t < end; t += step) {
        if (this.home.climate.has(id)) {
          const x = [0.125, 0.375, 0.625, 0.875].map((f) => this.home.climate.past(id, Math.min(Date.now(), t + f * step)));
          rows.push({ start: t, end: t + step, mean: x.reduce((a, b) => a + b, 0) / 4, min: Math.min(...x), max: Math.max(...x) });
          continue;
        }
        const age = (Date.now() - t) / DAY;
        const mean = toner ? Math.min(100, v + ((age % 180) / 180) * (100 - v)) : v + Math.sin(((new Date(t).getHours() - 15) / 24) * 2 * Math.PI) * 1.2 + (noise(t / step) - 0.5) * 0.6;
        rows.push({ start: t, end: t + step, mean, min: mean - 0.6, max: mean + 0.6 });
      }
      out[id] = rows;
    }
    return out;
  }
}

/** Wie bei HA kommen Antworten nicht im selben Takt */
function delay<T>(value: T): Promise<T> {
  return new Promise((resolve) => setTimeout(() => resolve(value), 60));
}

/** Vorhersage passend zur Jahreszeit, je Tag oder Stunde */
function forecast(hourly: boolean) {
  const now = new Date();
  const winter = Math.cos(((now.getMonth() + 0.5) / 12) * 2 * Math.PI);
  const conditions = ['partlycloudy', 'cloudy', 'rainy', 'sunny', 'partlycloudy', 'cloudy', 'snowy-rainy'];
  const out = [];
  if (hourly) {
    const h0 = new Date(now); h0.setMinutes(0, 0, 0);
    for (let i = 0; i < 48; i++) {
      const t = new Date(h0.getTime() + i * HOUR);
      const temp = 11 - 9 * winter + 3.5 * Math.sin(((t.getHours() - 9) / 24) * 2 * Math.PI) + (noise(i) - 0.5);
      const night = t.getHours() < 7 || t.getHours() >= 17;
      const c = i > 14 && i < 22 ? 'rainy' : night ? 'clear-night' : conditions[Math.floor(i / 6) % 2];
      out.push({ datetime: t.toISOString(), condition: c, temperature: Math.round(temp * 10) / 10, precipitation: c === 'rainy' ? 0.6 : 0, wind_speed: 9 + noise(i + 50) * 12, wind_bearing: 230, humidity: 78 });
    }
    return out;
  }
  for (let i = 0; i < 7; i++) {
    const d = new Date(now); d.setDate(d.getDate() + i); d.setHours(12, 0, 0, 0);
    const high = 12 - 9 * winter + (noise(i + 10) - 0.5) * 4;
    const c = conditions[i % conditions.length];
    out.push({ datetime: d.toISOString(), condition: c, temperature: Math.round(high * 10) / 10, templow: Math.round((high - 5 - noise(i) * 3) * 10) / 10,
      precipitation: c.includes('rain') ? 2.4 : 0, precipitation_probability: c.includes('rain') ? 70 : 10, wind_speed: 12 + noise(i + 20) * 15, wind_bearing: 220, humidity: 80 });
  }
  return out;
}

/**
 * Abgelesene Zaehlerstaende seit zwei Jahren: Wasser und Heizung einmal im Monat, Keller und Garage halbjaehrlich. Ohne
 * monatlichen Heizungsstand gaebe es keinen Verbrauch je Heizgradtag, der wird bei grob verteilten Monaten ausgelassen.
 */
export function meterReadings(id: string) {
  const perDay: Record<string, number> = { 'wohnung:kaltwasser': 0.19, 'wohnung:warmwasser': 0.07, 'wohnung:heizung': 2.4, 'wohnung:keller': 0.004, 'wohnung:garage': 0.002 };
  const rare = id === 'wohnung:keller' || id === 'wohnung:garage';
  const rows = [];
  const first = new Date(); first.setFullYear(first.getFullYear() - 2); first.setDate(1); first.setHours(12, 0, 0, 0);
  let state = id === 'wohnung:heizung' ? 18_200 : id === 'wohnung:kaltwasser' ? 412.4 : 156.8;
  let sum = 0;
  for (let d = new Date(first); d.getTime() < Date.now() - 3 * DAY; d.setMonth(d.getMonth() + (rare ? 6 : 1))) {
    const days = rare ? 182 : 30;
    // Heizung: kWh je Grad unter 15 °C, dazu ein kleiner Rest im Sommer. Der Stand vom Monatsersten gehoert zum
    // Vormonat, am kaeltesten ist es Ende Januar
    const season = id === 'wohnung:heizung' ? 0.4 + Math.max(0, 4.2 + 9.2 * Math.cos(((d.getMonth() - 1) / 12) * 2 * Math.PI)) : 1;
    const used = perDay[id] * days * season * (0.85 + noise(d.getTime() / DAY) * 0.3);
    state += used; sum += used;
    rows.push({ start: d.getTime(), end: d.getTime() + HOUR, state: Math.round(state * 1000) / 1000, sum: Math.round(sum * 1000) / 1000 });
  }
  return rows;
}
