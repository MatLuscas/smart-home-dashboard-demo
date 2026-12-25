import { ALL_OFF_BEFORE, AUTOMATION_GROUPS, BALCONY_SHOWN, COVER, DRYER, ENERGY, GUEST, LIGHT_ADAPTIVE, LIGHT_ADAPTIVE_PAUSE, LOCK, POWER_METER, ROOMS, STEADY_SCRIPT, TV, VACATION, VACUUM, WASHER, XMAS } from '../core/config';
import { sunTimes } from '../core/sun';
import { HassEntity } from '../core/hass.types';
import { CAR_RUN_MINUTES, DEMO_LOCATION, DEMO_PRIVATE, DEMO_USER, DemoTodo, demoTodos, noise } from './demo-data';
import { DemoClimate, OUTSIDE_HUMIDITY, airings, outsideTemp } from './demo-climate';
import { DRYER_RUN, METER_NOW, ODOMETER, carLog, carSession, golfSession, golfTrips, SESSION_START, WASHER_RUN, liveSamples, powerAt, spotAt, spotData } from './demo-energy';
import { cleaningRoute } from './demo-vacuum';

const MIN = 60_000;
const HOUR = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();

/** Watt der Lampen bei voller Helligkeit, fuer den simulierten Zaehler */
const LAMP_W: Record<string, number> = {
  'light.stehlampe': 12, 'light.schnapsregal': 4, 'light.tisch': 18, 'light.glasschrank': 5, 'light.regal': 5, 'light.esszimmer_schrank': 5,
  'switch.kuchenlampe': 18, 'light.router': 7, 'switch.lichterkette': 6, 'switch.lichterkette_balkon': 8,
  'switch.deckenlicht_schlafzimmer': 30, 'switch.stehlampe_buro': 10, 'light.bett_links': 6, 'light.bett_rechts': 6,
};

/**
 * Xpeng L03 an der Wallbox hinter dem Hauszaehler. Akku, Ladeleistung und Verbrauch sind angenommene Werte fuer die Demo
 * (66 kWh nutzbar, 11 kW, im Winter 17 kWh je 100 km).
 */
export const CAR = {
  capacity: 66, chargeKw: 11, kwhPer100: 17, odometer: 'sensor.xpeng_l03_kilometerstand',
  soc: 'sensor.xpeng_l03_ladestand', range: 'sensor.xpeng_l03_reichweite', charging: 'binary_sensor.xpeng_l03_laedt',
  climate: 'climate.xpeng_l03', lock: 'lock.xpeng_l03', location: 'device_tracker.xpeng_l03', doors: 'binary_sensor.xpeng_l03_tueren',
  power: 'sensor.xpeng_l03_ladeleistung', end: 'sensor.xpeng_l03_voll_um', limit: 'number.xpeng_l03_ladeziel', switch: 'switch.xpeng_l03_laden',
  wallboxPower: 'sensor.wallbox_leistung', wallboxToday: 'sensor.wallbox_heute', wallboxTotal: 'sensor.wallbox_gesamt', wallboxStatus: 'sensor.wallbox_status',
};

/** Golf 8 GTE: Hybrid mit kleinem Akku und Tank, laedt an der Steckdose. Er steht gerade nicht am Strom */
export const GOLF = {
  soc: 'sensor.golf_ladestand', range: 'sensor.golf_reichweite_strom', charging: 'binary_sensor.golf_laedt', climate: 'climate.golf', lock: 'lock.golf',
  location: 'device_tracker.golf', fuel: 'sensor.golf_tank', fuelRange: 'sensor.golf_reichweite_benzin', odometer: 'sensor.golf_kilometerstand',
  trip: { start: 'sensor.golf_fahrt_start', km: 'sensor.golf_fahrt_strecke', kwh: 'sensor.golf_fahrt_strom', fuel: 'sensor.golf_fahrt_benzin' },
};
const STEADY_UNTIL = 'input_datetime.kuche_dauerlicht_bis';
/** Klima, Enteisen und Sitze gehen nach ihrer Dauer selbst aus */
const CAR_RUNS: [string, number][] = [
  [CAR.climate, CAR_RUN_MINUTES.climate], [GOLF.climate, CAR_RUN_MINUTES.climate],
  ['switch.xpeng_l03_enteisen', CAR_RUN_MINUTES.defrost], ['switch.golf_enteisen', CAR_RUN_MINUTES.defrost],
  ['select.xpeng_l03_sitzheizung', CAR_RUN_MINUTES.seat], ['select.xpeng_l03_sitzluftung', CAR_RUN_MINUTES.seat], ['select.golf_sitzheizung', CAR_RUN_MINUTES.seat],
];
const COLD_CARS = [CAR.climate, GOLF.climate];

export interface LogEvent {
  when: number; entity_id?: string; state?: string; name?: string; message?: string; domain?: string;
  context_user_id?: string; context_entity_id?: string; context_domain?: string; context_name?: string; source?: string; context_source?: string;
  context_event_type?: string; context_service?: string;
}

/**
 * Das simulierte Zuhause: alle Entitaeten mit Zustand und Attributen, die Dienste dazu und eine Uhr, die Strom, Trockner,
 * Saugroboter, Rollladen und Wetter weiterlaufen laesst. Jede Aenderung meldet `changed`, das Backend gibt dann ein neues
 * `hass`-Objekt an das Dashboard.
 */
export class DemoHome {
  readonly states: Record<string, HassEntity> = {};
  readonly todos: Record<string, DemoTodo[]> = demoTodos();
  readonly log: LogEvent[] = [];
  private readonly timer: ReturnType<typeof setInterval>;
  private listeners: (() => void)[] = [];
  private todoListeners: { entity: string; cb: (items: DemoTodo[]) => void }[] = [];
  /** Saugroboter: geplante Route, wie weit er ist, und der Verlauf der letzten Reinigung */
  readonly robot = { route: [] as { x: number; y: number; travel: boolean }[], step: 0, trace: [] as { x: number; y: number; travel: boolean }[], pos: null as { x: number; y: number } | null, mop: true };
  /** Temperatur und Luftfeuchte der Raeume, abhaengig von den Fenstern */
  readonly climate = new DemoClimate();
  private coverTarget: number | null = null;

  constructor() {
    this.build();
    this.history();
    this.timer = setInterval(() => this.tick(), 2_000);
  }

  /** Haelt die Uhr an und meldet alle ab */
  dispose() {
    clearInterval(this.timer);
    this.listeners = [];
    this.todoListeners = [];
  }

  onChange(cb: () => void) {
    this.listeners.push(cb);
    return () => { this.listeners = this.listeners.filter((x) => x !== cb); };
  }
  onTodo(entity: string, cb: (items: DemoTodo[]) => void) {
    const l = { entity, cb };
    this.todoListeners.push(l);
    cb(this.todos[entity] ?? []);
    return () => { this.todoListeners = this.todoListeners.filter((x) => x !== l); };
  }
  private emit() { for (const cb of this.listeners) cb(); }
  private emitTodo(entity: string) { for (const l of this.todoListeners) if (l.entity === entity) l.cb([...(this.todos[entity] ?? [])]); }

  // ---------------------------------------------------------------------------------------------------------------
  // Entitaeten

  /** Setzt Zustand und Attribute; last_changed nur, wenn sich der Zustand aendert */
  set(id: string, state: string | number, attributes: Record<string, unknown> = {}, at = Date.now()) {
    const old = this.states[id];
    const s = String(state);
    const changed = !old || old.state !== s;
    this.states[id] = {
      entity_id: id, state: s, attributes: { ...(old?.attributes ?? {}), ...attributes },
      last_changed: changed ? iso(at) : old.last_changed, last_updated: iso(at), last_reported: iso(at),
    };
  }

  value(id: string) { return this.states[id]?.state ?? 'unavailable'; }
  attr(id: string, key: string) { return this.states[id]?.attributes[key]; }

  private light(id: string, name: string, on: boolean, kind: 'color' | 'white' | 'dim' | 'onoff', brightness = 180, extra: Record<string, unknown> = {}) {
    const modes = kind === 'color' ? ['color_temp', 'hs'] : kind === 'white' ? ['color_temp'] : kind === 'dim' ? ['brightness'] : ['onoff'];
    this.set(id, on ? 'on' : 'off', {
      friendly_name: name, supported_color_modes: modes, color_mode: on ? (kind === 'onoff' ? 'onoff' : kind === 'dim' ? 'brightness' : 'color_temp') : null,
      brightness: on && kind !== 'onoff' ? brightness : null,
      ...(kind === 'color' || kind === 'white' ? { min_color_temp_kelvin: 2200, max_color_temp_kelvin: 6500, color_temp_kelvin: on ? 2700 : null } : {}),
      ...extra,
    }, Date.now() - (30 + noise(id.length * 31) * 150) * MIN);
  }

  private build() {
    const now = Date.now();
    const h = new Date().getHours();
    // ?zeit=abend oder ?zeit=tag stellt die Demo unabhaengig von der Uhr ein (Licht, Sonne und damit hell/dunkel)
    const forced = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('zeit');
    const evening = forced ? forced === 'abend' : h >= 16 || h < 6;
    // Lampen und Raeume
    this.light('light.stehlampe', 'Stehlampe', evening, 'color', 150);
    this.light('light.schnapsregal', 'Barwagen', evening, 'color', 90, { color_mode: evening ? 'hs' : null, hs_color: [28, 80], rgb_color: evening ? [255, 170, 80] : null });
    this.light('light.tisch', 'Tisch', false, 'white');
    this.light('light.glasschrank', 'Vitrine', evening, 'dim', 120);
    this.light('light.regal', 'Glasregal', false, 'color', 140);
    this.light('light.esszimmer_schrank', 'Sideboard', evening, 'dim', 160);
    this.light('light.router', 'Flurlampe', true, 'dim', 110);
    this.light('light.bett_links', 'Bett links', false, 'color');
    this.light('light.bett_rechts', 'Bett rechts', false, 'color');
    for (const [id, name, on] of [['switch.kuchenlampe', 'Küchenlampe', true], ['switch.lichterkette', 'Lichterkette', evening],
      ['switch.lichterkette_balkon', 'Lichterkette Balkon', evening], ['switch.deckenlicht_schlafzimmer', 'Deckenlicht Schlafzimmer', false], ['switch.stehlampe_buro', 'Stehlampe Büro', false]] as [string, string, boolean][]) {
      this.set(id, on ? 'on' : 'off', { friendly_name: name }, now - 50 * MIN);
    }
    for (const r of ROOMS) this.set(r.toggle, 'off', { friendly_name: `${r.name} Licht`, supported_color_modes: ['onoff'] });
    this.set('binary_sensor.deckenlicht_bad', 'off', { friendly_name: 'Deckenlicht Bad', device_class: 'light' }, now - 25 * MIN);
    this.set(LIGHT_ADAPTIVE, 'light.stehlampe, light.bett_links, light.bett_rechts', { friendly_name: 'Adaptives Licht' });
    this.set(LIGHT_ADAPTIVE_PAUSE, '', { friendly_name: 'Adaptiv ausgesetzt' });
    this.set('sensor.licht_adaptiv_kelvin', evening ? 2500 : 4200, { friendly_name: 'Adaptives Licht Weiß', unit_of_measurement: 'K' });
    this.set('input_number.licht_adaptiv_abends', 2400, { friendly_name: 'Abends und nachts', min: 2000, max: 3500, step: 100, unit_of_measurement: 'K' });
    this.set('input_boolean.kuche_automatisch_aus', 'on', { friendly_name: 'Küche automatisch aus' });
    this.setSteady(0);
    this.set(ALL_OFF_BEFORE, '', { friendly_name: 'Licht vor Alles aus', max: 255 });

    // Fenster, Tueren, Melder
    const contact = (id: string, name: string, cls: string, open = false, since = 3 * HOUR) =>
      this.set(id, open ? 'on' : 'off', { friendly_name: name, device_class: cls }, now - since);
    // Zuletzt gelueftet: Ende der letzten Lueftungszeit, die auch der Verlauf zeigt
    const aired = (id: string) => now - (airings(id, now - 2 * 24 * HOUR).at(-1)?.to ?? now - 3 * HOUR);
    contact('binary_sensor.balkon_tur', 'Balkontür', 'door', false, aired('binary_sensor.balkon_tur'));
    contact('binary_sensor.schlafzimmer_fenster', 'Schlafzimmer Fenster', 'window', false, aired('binary_sensor.schlafzimmer_fenster'));
    contact('binary_sensor.kuche_fenster', 'Küche Fenster', 'window', false, aired('binary_sensor.kuche_fenster'));
    contact('binary_sensor.buro_fenster', 'Büro Fenster', 'window', false, aired('binary_sensor.buro_fenster'));
    contact('binary_sensor.wohnungstur', 'Wohnungstür', 'door', false, 47 * MIN);
    contact('binary_sensor.presence_45', 'Bewegung Flur', 'motion', false, 6 * MIN);
    contact('binary_sensor.presence_46', 'Bewegung Küche', 'motion', true, 1 * MIN);
    for (const id of ['schlafzimmer', 'kuche', 'wohnzimmer']) {
      this.set(`binary_sensor.${id}_zu_feucht`, 'off', { friendly_name: `${id} zu feucht` });
      this.set(`binary_sensor.${id}_zu_kuhl`, 'off', { friendly_name: `${id} zu kühl` });
    }
    this.set(LOCK.entity, 'locked', { friendly_name: 'Haustür' }, now - 47 * MIN);
    this.set(COVER.entity, 'open', { friendly_name: 'Rollladen Schlafzimmer', current_position: 100, device_class: 'shutter' }, now - 7 * HOUR);

    // E-Auto: steht an der Wallbox, zuletzt hat es in der Nacht auf gestern geladen. Laden startet man auf der Energie-Seite
    const plugged = now - 70 * MIN;
    const lastCharge = carSession(new Date(now).setHours(0, 0, 0, 0) - 12 * HOUR)?.to ?? plugged;
    this.set(CAR.soc, 62.4, { friendly_name: 'Xpeng L03 Ladestand', unit_of_measurement: '%', device_class: 'battery' });
    this.set(CAR.limit, 80, { friendly_name: 'Xpeng L03 Ladeziel', min: 50, max: 100, step: 10, unit_of_measurement: '%' });
    this.set(CAR.switch, 'off', { friendly_name: 'Xpeng L03 Laden' }, plugged);
    this.set(CAR.charging, 'off', { friendly_name: 'Xpeng L03 lädt', device_class: 'battery_charging' }, lastCharge);
    this.set(CAR.climate, 'off', { friendly_name: 'Xpeng L03 Klima', hvac_modes: ['off', 'heat_cool'], temperature: 21, current_temperature: 6, min_temp: 16, max_temp: 28, target_temp_step: 0.5 });
    this.set(CAR.lock, 'locked', { friendly_name: 'Xpeng L03' }, plugged);
    this.set('switch.xpeng_l03_enteisen', 'off', { friendly_name: 'Xpeng L03 Enteisen' });
    for (const [id, name] of [['xpeng_l03_sitzheizung', 'Xpeng L03 Sitzheizung'], ['xpeng_l03_sitzluftung', 'Xpeng L03 Sitzlüftung'], ['golf_sitzheizung', 'Golf Sitzheizung']]) {
      this.set(`select.${id}`, 'Aus', { friendly_name: name, options: ['Aus', 'Stufe 1', 'Stufe 2', 'Stufe 3'] });
    }
    // Ein Fenster steht noch einen Spalt offen, die Kachel zeigt es und schliesst es
    this.set('binary_sensor.xpeng_l03_fenster', 'on', { friendly_name: 'Xpeng L03 Fenster', device_class: 'window' }, now - 95 * MIN);
    this.set('binary_sensor.xpeng_l03_kofferraum', 'off', { friendly_name: 'Xpeng L03 Kofferraum', device_class: 'opening' }, plugged);
    for (const [id, name] of [['button.xpeng_l03_fenster_schliessen', 'Fenster schließen'], ['button.xpeng_l03_kofferraum', 'Kofferraum'], ['button.xpeng_l03_hupen', 'Hupen und blinken']]) this.set(id, 'unknown', { friendly_name: `Xpeng L03 ${name}` });
    this.set(CAR.doors, 'off', { friendly_name: 'Xpeng L03 Türen', device_class: 'door' }, plugged);
    this.set(CAR.odometer, ODOMETER.xpeng, { friendly_name: 'Xpeng L03 Kilometerstand', unit_of_measurement: 'km' });
    this.set(CAR.location, 'home', { friendly_name: 'Xpeng L03', source_type: 'gps' }, plugged);
    this.set(CAR.wallboxToday, 0, { friendly_name: 'Wallbox heute', unit_of_measurement: 'kWh', device_class: 'energy' });
    this.set(CAR.wallboxTotal, 2416.3, { friendly_name: 'Wallbox gesamt', unit_of_measurement: 'kWh', device_class: 'energy', state_class: 'total_increasing' });
    this.carStep(0);
    const golf = (id: string, state: string | number, name: string, unit = '', extra: Record<string, unknown> = {}, at = plugged) =>
      this.set(id, state, { friendly_name: `Golf ${name}`, ...(unit ? { unit_of_measurement: unit } : {}), ...extra }, at);
    golf(GOLF.soc, 71, 'Ladestand', '%', { device_class: 'battery' });
    golf(GOLF.range, 38, 'Reichweite Strom', 'km');
    golf(GOLF.fuel, 64, 'Tank', '%');
    golf(GOLF.fuelRange, 510, 'Reichweite Benzin', 'km');
    golf(GOLF.odometer, ODOMETER.golf, 'Kilometerstand', 'km');
    golf(GOLF.charging, 'off', 'lädt', '', { device_class: 'battery_charging' }, golfSession(new Date(now).setHours(0, 0, 0, 0) - 12 * HOUR)?.to ?? plugged);
    golf(GOLF.lock, 'locked', 'Schloss');
    golf(GOLF.location, 'not_home', 'Standort', '', { source_type: 'gps' });
    golf(GOLF.climate, 'off', 'Klima', '', { hvac_modes: ['off', 'heat_cool'], temperature: 21, current_temperature: 6, min_temp: 16, max_temp: 28, target_temp_step: 0.5 });
    golf('switch.golf_enteisen', 'off', 'Enteisen');
    golf('button.golf_fenster_schliessen', 'unknown', 'Fenster schließen');
    golf('binary_sensor.golf_fenster', 'off', 'Fenster', '', { device_class: 'window' });
    golf('button.golf_hupen', 'unknown', 'Hupen und blinken');
    const trips = golfTrips(now - 7 * 24 * HOUR, now);
    for (const k of ['start', 'km', 'kwh', 'fuel'] as const) golf(GOLF.trip[k], trips[k].at(-1)?.s ?? 0, `Fahrt ${k}`);
    // Batterien
    const battery = (id: string, name: string, level: number) => this.set(id, level, { friendly_name: name, device_class: 'battery', unit_of_measurement: '%' });
    battery('sensor.balkon_tur_battery', 'Balkontür Batterie', 84);
    battery('sensor.buro_fenster_battery', 'Büro Fenster Batterie', 71);
    battery('sensor.wohnungstur_battery', 'Wohnungstür Batterie', 93);
    battery('sensor.haustuer_batterie', 'Haustür Batterie', 62);
    battery('sensor.bewegung_flur_battery', 'Bewegung Flur Batterie', 55);
    battery('sensor.bewegung_kuche_battery', 'Bewegung Küche Batterie', 46);
    battery('sensor.kuche_fenster_battery', 'Küche Fenster Batterie', 88);
    battery('sensor.schlafzimmer_fenster_battery', 'Schlafzimmer Fenster Batterie', 76);
    battery('sensor.schlafzimmer_klima_batterie', 'Klima Schlafzimmer Batterie', 41);
    battery('sensor.stromzaehler_batteriestand', 'Stromzähler Batterie', 68);

    // Klima
    const climate = (t: string, hum: string, name: string) => {
      this.set(t, this.climate.value(t), { friendly_name: `${name} Temperatur`, unit_of_measurement: '°C', device_class: 'temperature', state_class: 'measurement' });
      this.set(hum, this.climate.value(hum), { friendly_name: `${name} Luftfeuchte`, unit_of_measurement: '%', device_class: 'humidity', state_class: 'measurement' });
    };
    climate('sensor.kuche_temperatur', 'sensor.kuche_luftfeuchte', 'Küche');
    climate('sensor.wohnzimmer_temperatur', 'sensor.wohnzimmer_luftfeuchte', 'Wohnzimmer');
    climate('sensor.schlafzimmer_klima_temperatur', 'sensor.schlafzimmer_klima_luftfeuchtigkeit', 'Schlafzimmer');
    climate('sensor.schlafzimmer_homepod_temperatur', 'sensor.schlafzimmer_homepod_luftfeuchte', 'HomePod Schlafzimmer');

    // Personen, Fahrzeiten, Zone
    this.set('person.alex', 'home', { friendly_name: 'Alex', user_id: DEMO_USER.id, source: 'device_tracker.telefon_alex' }, now - 3 * HOUR);
    this.set('person.sam', 'not_home', { friendly_name: 'Sam', user_id: 'demo-user-sam', source: 'device_tracker.telefon_sam' }, now - 2 * HOUR - 12 * MIN);
    this.set('zone.home', 1, { friendly_name: 'Zuhause', latitude: DEMO_LOCATION.latitude, longitude: DEMO_LOCATION.longitude, radius: 100, persons: ['person.alex'] });
    for (const [id, min, name] of [['sensor.fahrzeit_alex', 24, 'Fahrzeit Alex'], ['sensor.fahrzeit_heim_alex', 27, 'Fahrzeit Alex nach Hause'],
      ['sensor.fahrzeit_sam', 18, 'Fahrzeit Sam'], ['sensor.fahrzeit_heim_sam', 21, 'Fahrzeit Sam nach Hause']] as [string, number, string][]) {
      this.set(id, min, { friendly_name: name, unit_of_measurement: 'min', route: 'Ringstraße' });
    }

    // Wetter, Sonne, Warnungen
    this.weather();
    const sun = sunTimes(new Date(), DEMO_LOCATION.latitude, DEMO_LOCATION.longitude);
    const up = forced ? forced !== 'abend' : !!sun && now > sun.rise.getTime() && now < sun.set.getTime();
    this.set('sun.sun', up ? 'above_horizon' : 'below_horizon', {
      friendly_name: 'Sonne', next_rising: iso(sun ? sun.rise.getTime() + (up || now > sun.rise.getTime() ? 86_400_000 : 0) : now),
      next_setting: iso(sun ? sun.set.getTime() + (now > sun.set.getTime() ? 86_400_000 : 0) : now),
    });
    this.set('sensor.musterkreis_warnstufe', 1, {
      friendly_name: 'Aktuelle Warnstufe', warning_count: 1, warning_1_name: 'FROST', warning_1_level: 1,
      warning_1_start: iso(now - 2 * HOUR), warning_1_end: iso(now + 14 * HOUR),
      warning_1_description: 'Es tritt leichter Frost zwischen -1 °C und -4 °C auf.',
    });
    this.set('sensor.musterkreis_vorwarnstufe', 0, { friendly_name: 'Vorwarnstufe', warning_count: 0 });

    // Muell: naechste Abholungen relativ zu heute
    const bins: [string, string, string, number][] = [['sensor.biotonne', 'bio', 'Bio', 1], ['sensor.restmull', 'restmull', 'Rest', 4],
      ['sensor.gelber_sack', 'gelber_sack', 'Gelb', 8], ['sensor.papiertonne', 'papier', 'Papier', 12]];
    for (const [id, key, name, days] of bins) {
      const when = days === 0 ? 'heute' : days === 1 ? 'morgen' : `in ${days} Tagen`;
      this.set(id, when, { friendly_name: name });
      const dates: Record<string, string> = {};
      for (let k = 0; k < 4; k++) {
        const d = new Date(); d.setDate(d.getDate() + days + k * 14);
        dates[d.toISOString().slice(0, 10)] = name;
      }
      this.set(`sensor.waste_collection_schedule_mull_${key}`, days, { friendly_name: `Müll ${name}`, ...dates });
    }
    this.set('sensor.nachste_mullabfuhr', 'Bio morgen', { friendly_name: 'Nächste Müllabfuhr' });

    // Strom
    this.set(POWER_METER.power, powerAt(now).w, { friendly_name: 'Stromzähler Leistung', unit_of_measurement: 'W', device_class: 'power', state_class: 'measurement' });
    this.set(POWER_METER.total, METER_NOW, { friendly_name: 'Stromzähler Gesamtbezug', unit_of_measurement: 'kWh', device_class: 'energy', state_class: 'total_increasing' });
    this.set(POWER_METER.cost, 5870.43, { friendly_name: 'Stromkosten', unit_of_measurement: 'EUR', device_class: 'monetary' });

    // Trockner und Waschmaschine
    this.set(DRYER.program, 'program_cottons_eco', { friendly_name: 'Trockner Programm' });
    this.set(DRYER.duration, 105, { friendly_name: 'Trockner Programmdauer', unit_of_measurement: 'min' });
    this.set(DRYER.delayedStart, 'unknown', { friendly_name: 'Trockner verzögerter Start' });
    this.set(DRYER.phase, 'drying', { friendly_name: 'Trockner Phase' });
    this.set(DRYER.finished, 'off', { friendly_name: 'Trockner Programmende' });
    this.set(DRYER.laundryInside, 'off', { friendly_name: 'Wäsche im Trockner' });
    for (const w of DRYER.warnings) this.set(w.entity, 'off', { friendly_name: w.text });
    this.dryer();
    this.set(WASHER.power, 0.4, { friendly_name: 'Waschmaschine Leistung', unit_of_measurement: 'W', device_class: 'power' });
    this.set(WASHER.running, 'off', { friendly_name: 'Waschmaschine läuft', seit: iso(WASHER_RUN.from) }, WASHER_RUN.to);
    this.set(WASHER.end, iso(WASHER_RUN.to + 15 * MIN), { friendly_name: 'Waschmaschine Programmende', device_class: 'timestamp' });
    this.set(WASHER.laundryInside, 'on', { friendly_name: 'Wäsche in der Waschmaschine' }, WASHER_RUN.to + 15 * MIN);

    // Saugroboter
    this.set(VACUUM.entity, 'docked', {
      friendly_name: 'Robi', 'clean_type_status-17-9': 1, 'robotic_vacuum.robot_status': 'Charging', 'robotic_vacuum.station_error': 0,
      'robotic_vacuum.drying_time': 3, 'robotic_vacuum.clean_values': '[]',
      'robotic_vacuum.consumables': JSON.stringify([{ type: 'sideBrush', used: 41 }, { type: 'rollBrush', used: 28 }, { type: 'filter', used: 63 }, { type: 'mop', used: 35 }, { type: 'dustbag', used: 72 }]),
    }, now - 5 * HOUR);
    this.set(VACUUM.battery, 100, { friendly_name: 'Robi Batterie', device_class: 'battery', unit_of_measurement: '%' });
    this.set(VACUUM.status, 'Charged', { friendly_name: 'Robi Status' });
    this.set(VACUUM.robotStatus, 'Charging', { friendly_name: 'Robi Roboterstatus' });
    this.set(VACUUM.error, '0', { friendly_name: 'Robi Fehler' });
    this.set(VACUUM.mode, 'BothWork', { friendly_name: 'Robi Modus', options: VACUUM.modes.map((m) => m.value) });
    this.set(VACUUM.setMode, 'BothWork', { friendly_name: 'Robi Modus setzen', options: VACUUM.modes.map((m) => m.value) });
    this.set('select.robi_fan_mode', 'Auto', { friendly_name: 'Robi Saugstufe', options: VACUUM.fanModes.map((m) => m[0]) });
    this.set('select.robi_set_fan_mode', 'Auto', { friendly_name: 'Robi Saugstufe setzen', options: VACUUM.fanModes.map((m) => m[0]) });
    this.set('select.robi_water_mode', 'Mid', { friendly_name: 'Robi Wasser', options: VACUUM.waterModes.map((m) => m[0]) });
    this.set('select.robi_set_water_mode', 'Mid', { friendly_name: 'Robi Wasser setzen', options: VACUUM.waterModes.map((m) => m[0]) });
    this.set('select.robi_carpet_clean_prefer', 'Avoid', { friendly_name: 'Robi Teppich', options: ['Avoid', 'Adaptive', 'Ignore'] });
    this.set('switch.robi_disturb_switch', 'on', { friendly_name: 'Robi Nicht stören' });
    this.set('switch.robi_drying_switch', 'on', { friendly_name: 'Robi Mopps trocknen' });
    this.set(VACUUM.stop, 'unknown', { friendly_name: 'Robi Stopp' });
    this.set(VACUUM.seek, 'unknown', { friendly_name: 'Robi suchen' });
    this.set(VACUUM.cleanArea, 46, { friendly_name: 'Robi Fläche', unit_of_measurement: 'm²' });
    this.set(VACUUM.cleanTime, 52 * 60, { friendly_name: 'Robi Dauer', unit_of_measurement: 's' });
    this.set(VACUUM.job, '[4,8]', { friendly_name: 'Robi Auftrag' }, now - 26 * HOUR);
    const last = new Date(now - 26 * HOUR);
    this.set(VACUUM.lastRun, `${last.toISOString()}|BothWork|4,8`, { friendly_name: 'Robi letzter Lauf' });
    this.set(VACUUM.cloudMessage, 'Robi: Reinigung abgeschlossen, zurück in die Station.', { friendly_name: 'Robi Nachricht' }, now - 25 * HOUR);
    const plan = (days: number[], from: string, to: string, rooms: number[], mode: string) =>
      JSON.stringify({ on: true, days, from, to, rooms, mode, fan: 'Auto', water: 'Mid', force: true, forceFrom: '14:00' });
    this.set(VACUUM.plans[0], plan([1, 3, 5], '09:00', '17:00', [4, 8, 7], 'BothWork'), { friendly_name: 'Robi Plan 1' });
    this.set(VACUUM.plans[1], plan([6], '10:00', '16:00', [], 'OnlySweep'), { friendly_name: 'Robi Plan 2' });
    this.set(VACUUM.plans[2], '', { friendly_name: 'Robi Plan 3' });
    this.robot.trace = cleaningRoute([4, 8]);

    // Fernseher und Musik
    this.set(TV.media, 'off', { friendly_name: 'Fernseher', app_id: 'io.github.customhome.launcher' }, now - 14 * HOUR);
    this.set(TV.remote, 'off', { friendly_name: 'Fernbedienung', activity_list: TV.apps.map((a) => a.activity) });
    const speaker = (id: string, name: string, state = 'idle', extra: Record<string, unknown> = {}) =>
      this.set(id, state, { friendly_name: name, volume_level: 0.3, ...extra });
    speaker('media_player.wohnzimmer_homepod_wohnzimmer', 'HomePod Wohnzimmer');
    speaker('media_player.kuche_homepod_kuche', 'HomePod Küche', 'idle');
    speaker('media_player.schlafzimmer_homepod_schlafzimmer', 'HomePod Schlafzimmer');
    speaker('media_player.av_soundbar_wohnzimmer', 'Soundbar', 'off');
    this.set('media_player.spotify_alex', 'idle', {
      friendly_name: 'Spotify Alex', media_title: null, media_artist: null, volume_level: 0.35, shuffle: false,
      source: 'HomePod Küche', source_list: ['HomePod Küche', 'HomePod Wohnzimmer', 'HomePod Schlafzimmer', 'Soundbar', 'Fernseher'], entity_picture: '',
    });

    // Drucker
    this.set('sensor.buro_hp_drucker', 'idle', { friendly_name: 'Drucker' });
    for (const [k, v] of [['black_toner', 64], ['cyan_toner', 38], ['magenta_toner', 12], ['yellow_toner', 81]] as [string, number][]) {
      this.set(`sensor.buro_hp_drucker_${k}`, v, { friendly_name: `Drucker ${k}`, unit_of_measurement: '%' });
    }

    // Netzwerk und Server
    this.set('binary_sensor.router_wan_status', 'on', { friendly_name: 'Internet', device_class: 'connectivity' }, now - 9 * 86_400_000);
    this.set('sensor.router_downloadgeschwindigkeit', 2140.5, { friendly_name: 'Download', unit_of_measurement: 'KiB/s' });
    this.set('sensor.router_uploadgeschwindigkeit', 310.2, { friendly_name: 'Upload', unit_of_measurement: 'KiB/s' });
    this.set('sensor.router_verbindungsverfugbarkeit', iso(now - 9 * 86_400_000), { friendly_name: 'Verbunden seit', device_class: 'timestamp' });
    this.set('sensor.router_externe_ip', '203.0.113.42', { friendly_name: 'Externe IP' });
    this.set('sensor.speedtest', 248.6, { friendly_name: 'Speedtest', unit_of_measurement: 'Mbit/s', up: 41.8, ping: 14 }, now - 2 * HOUR);
    const devices: [string, string, string, boolean, number][] = [
      ['server', 'Home Assistant', '192.0.2.10', true, 30 * 86_400_000], ['robi', 'Robi', '192.0.2.21', true, 5 * HOUR],
      ['androidtv', 'Fernseher', '192.0.2.22', false, 14 * HOUR], ['drucker', 'Drucker', '192.0.2.23', true, 2 * 86_400_000],
      ['kuche', 'HomePod Küche', '192.0.2.24', true, 6 * 86_400_000], ['wohnzimmer', 'HomePod Wohnzimmer', '192.0.2.25', true, 6 * 86_400_000],
      ['schlafzimmer', 'HomePod Schlafzimmer', '192.0.2.26', true, 6 * 86_400_000], ['shellyschlafzimmerrolladen', 'Rollladen', '192.0.2.27', true, 12 * 86_400_000],
      ['telefon_alex', 'Telefon Alex', '192.0.2.31', true, 3 * HOUR], ['telefon_sam', 'Telefon Sam', '192.0.2.32', false, 2 * HOUR],
      ['laptop_alex', 'Laptop Alex', '192.0.2.33', true, 50 * MIN], ['tablet', 'Wandtablet', '192.0.2.34', true, 4 * 86_400_000],
    ];
    for (const [key, name, ip, home, since] of devices) {
      this.set(`device_tracker.${key}`, home ? 'home' : 'not_home', { friendly_name: name, source_type: 'router', ip, host_name: key, connection_type: key.startsWith('telefon') || key === 'tablet' || key === 'laptop_alex' ? 'WLAN' : 'LAN' }, now - since);
      if (key !== 'server') this.set(`switch.${key}_internetzugang`, 'on', { friendly_name: `${name} Internetzugang` });
    }
    const server: [string, number | string, string][] = [
      ['sensor.system_monitor_massenspeicher_auslastung', 38.2, '%'], ['sensor.system_monitor_belegter_massenspeicher', 42.1, 'GiB'],
      ['sensor.system_monitor_freier_massenspeicher', 68.0, 'GiB'], ['sensor.system_monitor_arbeitsspeicher_auslastung', 46.5, '%'],
      ['sensor.system_monitor_belegter_arbeitsspeicher', 3720, 'MiB'], ['sensor.system_monitor_prozessor_auslastung', 6, '%'],
      ['sensor.system_monitor_prozessortemperatur', 44.0, '°C'],
    ];
    for (const [id, v, unit] of server) this.set(id, v, { friendly_name: id.replace('sensor.system_monitor_', ''), unit_of_measurement: unit });
    this.set('sensor.system_monitor_betriebszeit', iso(now - 12 * 86_400_000), { device_class: 'timestamp' });
    this.set('sensor.backup_last_successful_automatic_backup', iso(now - 20 * HOUR), { device_class: 'timestamp' });
    this.set('sensor.backup_next_scheduled_automatic_backup', iso(now + 4 * HOUR), { device_class: 'timestamp' });

    // Modi, Automationen, Szenen, Skripte
    this.set(VACATION, 'off', { friendly_name: 'Urlaub' });
    this.set(GUEST, 'off', { friendly_name: 'Besuch da' });
    this.set(BALCONY_SHOWN, 'on', { friendly_name: 'Balkon zeigen' });
    this.set(XMAS, 'off', { friendly_name: 'Weihnachtsdeko' });
    for (const g of AUTOMATION_GROUPS) for (const s of g.sections) for (const i of s.items) {
      for (const id of [i.entity, ...(i.also ?? [])]) if (id.startsWith('automation.')) {
        this.set(id, id.includes('urlaub') || id.includes('einkaufen') ? 'off' : 'on', { friendly_name: i.name, id: id.slice('automation.'.length), last_triggered: iso(now - noise(id.length) * 30 * HOUR) });
      }
    }
    for (const p of DEMO_PRIVATE.people) {
      this.set(`input_text.nachrichten_aus_${p.name.toLowerCase()}`, '', { friendly_name: `Nachrichten aus ${p.name}` });
      this.set(`input_text.live_aktivitaten_${p.name.toLowerCase()}`, p.name === 'Alex' ? 'trockner' : '', { friendly_name: `Live-Aktivitäten ${p.name}` });
    }
    this.set('scene.fernsehen', 'unknown', { friendly_name: 'Fernsehen' });
    this.set('scene.fernsehen_pause', 'unknown', { friendly_name: 'Fernsehen Pause' });
    this.set('scene.fernsehen_hell', 'unknown', { friendly_name: 'Fernsehen hell' });
    this.set('scene.gute_nacht', 'unknown', { friendly_name: 'Gute Nacht' });
    this.set('script.fernseher_an', 'off', { friendly_name: 'Fernseher an' });
    this.set(`script.${VACUUM.script}`, 'off', { friendly_name: 'Robi Räume' });
    this.set('calendar.familie', 'off', { friendly_name: 'Familie' });
    for (const l of DEMO_PRIVATE.bringLists) this.set(l.entity, this.todos[l.entity].filter((i) => i.status === 'needs_action').length, { friendly_name: l.name });
    this.set('todo.aufgaben', this.todos['todo.aufgaben'].length, { friendly_name: 'Aufgaben' });
    this.set('sensor.robi_nachricht', this.value(VACUUM.cloudMessage), { friendly_name: 'Robi Nachricht' }, now - 25 * HOUR);
    this.rooms();
  }

  /** Raum-Schalter (Template-Lichter) folgen ihren Lampen */
  private rooms() {
    for (const r of ROOMS) {
      const on = r.members.some((m) => this.value(m) === 'on');
      if (this.value(r.toggle) !== (on ? 'on' : 'off')) this.set(r.toggle, on ? 'on' : 'off');
    }
  }

  private weather() {
    const now = new Date();
    const temp = Math.round(outsideTemp(now.getTime()) * 10) / 10;
    const night = now.getHours() < 7 || now.getHours() >= 17;
    this.set('weather.forecast_home', night ? 'clear-night' : 'partlycloudy', {
      friendly_name: 'Zuhause', temperature: temp, apparent_temperature: temp - 2, humidity: OUTSIDE_HUMIDITY, pressure: 1018, wind_speed: 11.2, wind_bearing: 240,
      cloud_coverage: 45, dew_point: temp - 3, uv_index: 0.4, temperature_unit: '°C', wind_speed_unit: 'km/h', pressure_unit: 'hPa',
    });
  }

  /** Trockner laut festem Ablauf: laeuft bis DRYER_RUN.to, danach fertig und Waesche drin */
  private dryer() {
    const now = Date.now();
    const running = now < DRYER_RUN.to;
    const left = Math.max(0, Math.ceil((DRYER_RUN.to - now) / MIN));
    this.set(DRYER.state, running ? 'device_state_running' : 'device_state_off', { friendly_name: 'Trockner Zustand' });
    this.set(DRYER.remaining, running ? left : 0, { friendly_name: 'Trockner Restzeit', unit_of_measurement: 'min' });
    this.set(DRYER.end, iso(DRYER_RUN.to), { friendly_name: 'Trockner Endzeit', device_class: 'timestamp' });
    if (!running && this.value(DRYER.finished) === 'off' && this.value(DRYER.laundryInside) === 'off' && now - DRYER_RUN.to < 2 * MIN) {
      this.set(DRYER.finished, 'on'); this.set(DRYER.laundryInside, 'on');
      this.logEvent({ entity_id: DRYER.finished, state: 'on', name: 'Trockner Programmende' });
    }
  }

  /** Verlauf der letzten Tage fuers Logbuch: feste Uhrzeiten an den Vortagen, heute relativ zum Laden der Seite */
  private history() {
    const now = Date.now();
    const at = (daysAgo: number, h: number, m: number) => { const d = new Date(); d.setDate(d.getDate() - daysAgo); d.setHours(h, m, 0, 0); return d.getTime(); };
    const ev = (t: number, e: Omit<LogEvent, 'when'>) => { if (t < now) this.log.push({ ...e, when: t / 1000 }); };
    const auto = (id: string, name: string) => ({ context_entity_id: id, context_domain: 'automation', context_name: name, context_event_type: 'automation_triggered' });
    for (let d = 3; d >= 0; d--) {
      ev(at(d, 6, 48), { entity_id: 'light.router', state: 'on', name: 'Flurlampe', context_user_id: 'demo-user-sam' });
      ev(at(d, 7, 35), { entity_id: 'binary_sensor.wohnungstur', state: 'on', name: 'Wohnungstür' });
      ev(at(d, 7, 36), { entity_id: 'binary_sensor.wohnungstur', state: 'off', name: 'Wohnungstür' });
      ev(at(d, 7, 46), { entity_id: 'lock.haustuer', state: 'locked', name: 'Haustür', ...auto('automation.haustur_abschliessen_wenn_beide_weg_sind', 'Haustür abschließen') });
      ev(at(d, 16, 35), { entity_id: 'switch.lichterkette_balkon', state: 'on', name: 'Lichterkette Balkon', ...auto('automation.balkon_lichterkette_mit_der_sonne', 'Lichterketten mit Sonne und Nacht schalten') });
      ev(at(d, 17, 40), { entity_id: 'light.stehlampe', state: 'on', name: 'Stehlampe', context_user_id: DEMO_USER.id });
      ev(at(d, 20, 10), { entity_id: 'scene.fernsehen', state: 'scening', name: 'Fernsehen', context_user_id: 'demo-user-sam' });
      ev(at(d, 22, 55), { entity_id: 'light.stehlampe', state: 'off', name: 'Stehlampe', context_user_id: 'demo-user-tablet' });
      ev(at(d, 22, 56), { entity_id: 'cover.schlafzimmer_rolladen', state: 'closing', name: 'Rollladen Schlafzimmer', context_user_id: 'demo-user-tablet' });
    }
    ev(at(1, 10, 2), { entity_id: VACUUM.entity, state: 'cleaning', name: 'Robi', ...auto('automation.a', 'Robi Plan') });
    ev(at(1, 10, 58), { entity_id: VACUUM.entity, state: 'docked', name: 'Robi' });
    ev(now - 3 * HOUR, { entity_id: 'person.alex', state: 'home', name: 'Alex' });
    ev(now - 2 * HOUR - 12 * MIN, { entity_id: 'person.sam', state: 'not_home', name: 'Sam' });
    ev(now - 47 * MIN, { entity_id: 'binary_sensor.wohnungstur', state: 'on', name: 'Wohnungstür' });
    ev(now - 46 * MIN, { entity_id: 'binary_sensor.wohnungstur', state: 'off', name: 'Wohnungstür' });
    ev(now - 12 * MIN, { entity_id: 'switch.kuchenlampe', state: 'on', name: 'Küchenlampe', context_user_id: DEMO_USER.id });
    for (const id of ['binary_sensor.balkon_tur', 'binary_sensor.schlafzimmer_fenster', 'binary_sensor.kuche_fenster', 'binary_sensor.buro_fenster']) {
      const name = String(this.attr(id, 'friendly_name'));
      for (const p of airings(id, at(3, 0, 0))) { ev(p.from, { entity_id: id, state: 'on', name }); ev(p.to, { entity_id: id, state: 'off', name }); }
    }
    this.log.sort((a, b) => a.when - b.when);
  }

  logEvent(e: Omit<LogEvent, 'when'>) { this.log.push({ ...e, when: Date.now() / 1000 }); }

  // ---------------------------------------------------------------------------------------------------------------
  // Uhr

  /** Boersenpreis: Zustand der laufende Abschnitt, die Abschnitte als Attribut; neu, sobald ein Abschnitt beginnt */
  private spotSlot = -1;
  private spot(now: number) {
    const slot = Math.floor(now / (15 * MIN));
    if (slot === this.spotSlot) return;
    this.spotSlot = slot;
    this.set(ENERGY.spot.entity, spotAt(now), { friendly_name: 'Börsenpreis', unit_of_measurement: 'EUR/kWh', data: spotData(now) });
  }

  private tick() {
    const now = Date.now();
    // Strom: fester Ablauf plus, was in der Demo zusaetzlich an ist (Lampen, Fernseher)
    const sched = powerAt(now);
    const lamps = Object.entries(LAMP_W).reduce((a, [id, w]) => {
      if (this.value(id) !== 'on') return a;
      const b = this.attr(id, 'brightness');
      return a + w * (typeof b === 'number' ? b / 255 : 1);
    }, 0);
    const tv = this.value(TV.media) !== 'off' && !sched.parts.some((p) => p.id === 'tv') ? 58 : 0;
    const w = Math.round(sched.w + lamps + tv);
    const last = liveSamples.at(-1);
    if (!last || now - last.t >= 10_000) liveSamples.push({ t: now, w });
    this.set(POWER_METER.power, w);
    this.spot(now);
    this.set(POWER_METER.total, Math.round((Number(this.value(POWER_METER.total)) + (w * 2) / 3_600_000) * 1000) / 1000);
    this.dryer();
    // Bewegung kommt und geht
    if (noise(now / 7000) < 0.08) {
      const id = noise(now / 3000) < 0.5 ? 'binary_sensor.presence_45' : 'binary_sensor.presence_46';
      this.set(id, this.value(id) === 'on' ? 'off' : 'on');
    }
    this.coverStep();
    this.robotStep();
    this.carStep(2);
    this.climateStep(2);
    if (now - SESSION_START > 0 && Math.floor(now / 60_000) !== Math.floor((now - 2000) / 60_000)) this.weather();
    this.emit();
  }

  private climateStep(seconds: number) {
    this.climate.step(seconds, (id) => this.value(id) === 'on');
    for (const id of this.climate.ids) {
      const v = this.climate.value(id);
      if (String(v) !== this.value(id)) this.set(id, v);
    }
  }

  private coverStep() {
    if (this.coverTarget === null) return;
    const pos = Number(this.attr(COVER.entity, 'current_position') ?? 0);
    const next = pos + Math.sign(this.coverTarget - pos) * Math.min(8, Math.abs(this.coverTarget - pos));
    const done = next === this.coverTarget;
    const state = done ? (next === 0 ? 'closed' : 'open') : next > pos ? 'opening' : 'closing';
    this.set(COVER.entity, state, { current_position: next });
    if (done) this.coverTarget = null;
  }

  /**
   * E-Auto: laedt, solange der Schalter an und das Ladeziel nicht erreicht ist (`seconds` seit dem letzten Takt). Die
   * Klimaanlage holt den Innenraum zum Ziel, aus kuehlt er langsam auf die Aussentemperatur ab.
   */
  private carStep(seconds: number) {
    const soc = Number(this.value(CAR.soc));
    const limit = Number(this.value(CAR.limit));
    const want = this.value(CAR.switch) === 'on' && soc < limit;
    // Leistung schwankt leicht um 11 kW, kurz vor dem Ziel etwas weniger
    const kw = want ? Math.round((CAR.chargeKw - (limit - soc < 3 ? 1.8 : 0) - noise(Date.now() / 20_000) * 0.4) * 10) / 10 : 0;
    const next = Math.min(limit < soc ? soc : limit, soc + (kw * seconds) / 3600 / CAR.capacity * 100);
    if ((this.value(CAR.charging) === 'on') !== want) {
      this.set(CAR.charging, want ? 'on' : 'off', { friendly_name: 'Xpeng L03 lädt', device_class: 'battery_charging' });
      this.logEvent({ entity_id: CAR.charging, state: want ? 'on' : 'off', name: 'Xpeng L03 lädt' });
    }
    this.set(CAR.soc, Math.round(next * 100) / 100, { friendly_name: 'Xpeng L03 Ladestand', unit_of_measurement: '%', device_class: 'battery' });
    this.set(CAR.range, Math.round((next / 100) * CAR.capacity / CAR.kwhPer100 * 100), { friendly_name: 'Xpeng L03 Reichweite', unit_of_measurement: 'km' });
    this.set(CAR.power, kw, { friendly_name: 'Xpeng L03 Ladeleistung', unit_of_measurement: 'kW', device_class: 'power' });
    const end = want ? Date.now() + ((limit - next) / 100) * CAR.capacity / Math.max(1, kw) * HOUR : null;
    this.set(CAR.end, end ? iso(Math.round(end / MIN) * MIN) : 'unknown', { friendly_name: 'Xpeng L03 voll um', device_class: 'timestamp' });
    // Fuer den Hauszaehler und die Strom-Ansicht: neue Leistung nur, wenn sie sich merklich aendert
    const last = carLog.at(-1);
    if (Math.abs((last?.w ?? 0) - kw * 1000) >= 150) carLog.push({ t: Date.now(), w: kw * 1000 });
    this.set(CAR.wallboxPower, kw, { friendly_name: 'Wallbox Leistung', unit_of_measurement: 'kW', device_class: 'power' });
    this.set(CAR.wallboxStatus, want ? 'Lädt' : this.value(CAR.switch) === 'on' ? 'Fertig' : 'Angesteckt', { friendly_name: 'Wallbox Status' });
    const add = (kw * seconds) / 3600;
    if (add) {
      this.set(CAR.wallboxToday, Math.round((Number(this.value(CAR.wallboxToday)) + add) * 1000) / 1000, this.states[CAR.wallboxToday].attributes);
      this.set(CAR.wallboxTotal, Math.round((Number(this.value(CAR.wallboxTotal)) + add) * 1000) / 1000, this.states[CAR.wallboxTotal].attributes);
    }
    // Innenraum: mit Klima in etwa acht Minuten zum Ziel, ohne langsam zurueck auf 6 °C
    for (const id of COLD_CARS) this.carClimate(id, seconds);
    for (const [id, minutes] of CAR_RUNS) {
      const s = this.states[id];
      if (s && !['off', 'Aus'].includes(s.state) && Date.now() - Date.parse(s.last_changed) >= minutes * MIN) this.set(id, id.startsWith('select.') ? 'Aus' : 'off');
    }
  }

  private carClimate(id: string, seconds: number) {
    const a = this.states[id]?.attributes;
    if (!a) return;
    const cur = Number(a['current_temperature']);
    const target = this.value(id) === 'off' ? 6 : Number(a['temperature']);
    const step = (this.value(id) === 'off' ? 0.005 : 0.03) * seconds;
    const temp = Math.abs(target - cur) <= step ? target : cur + Math.sign(target - cur) * step;
    if (temp !== cur) this.set(id, this.value(id), { current_temperature: Math.round(temp * 10) / 10 });
  }

  /** Saugroboter: ein Schritt der Route je Takt, danach zurueck zur Station und Mopps waschen */
  private robotStep() {
    const r = this.robot;
    const state = this.value(VACUUM.entity);
    const battery = Number(this.value(VACUUM.battery));
    if (state === 'cleaning') {
      const next = r.route.slice(r.step, r.step + 4);
      r.step += next.length;
      r.trace.push(...next);
      r.pos = next.at(-1) ?? r.pos;
      if (next.length) this.set(VACUUM.cleanArea, Math.round(r.trace.length / 14));
      this.set(VACUUM.battery, Math.max(15, battery - 0.2));
      if (r.step >= r.route.length) {
        this.set(VACUUM.entity, 'returning', { 'clean_type_status-17-9': 0 });
        this.set(VACUUM.status, 'Go Charging');
      }
    } else if (state === 'returning') {
      const dock = VACUUM.dock;
      const p = r.pos ?? dock;
      const d = Math.hypot(dock.x - p.x, dock.y - p.y);
      r.pos = d < 40 ? null : { x: p.x + ((dock.x - p.x) / d) * 40, y: p.y + ((dock.y - p.y) / d) * 40 };
      if (!r.pos) {
        this.set(VACUUM.entity, 'docked', { 'robotic_vacuum.robot_status': 'HotDry' });
        this.set(VACUUM.status, 'Station Working');
        this.set(VACUUM.robotStatus, 'HotDry');
        this.set(VACUUM.cloudMessage, 'Robi: Reinigung abgeschlossen, zurück in die Station.');
        this.logEvent({ entity_id: VACUUM.entity, state: 'docked', name: 'Robi' });
      }
    } else if (state === 'docked' && battery < 100) {
      this.set(VACUUM.battery, Math.min(100, battery + 0.5));
    }
  }

  // ---------------------------------------------------------------------------------------------------------------
  // Dienste

  call(domain: string, service: string, data: Record<string, unknown>, target?: { entity_id?: string | string[] }): unknown {
    const ids = [target?.entity_id ?? data['entity_id'] ?? []].flat() as string[];
    const user = { context_user_id: DEMO_USER.id };
    const done = () => { this.rooms(); this.emit(); return { context: { id: `demo-${Date.now()}` } }; };
    switch (domain) {
      case 'light': case 'switch': case 'input_boolean': case 'automation': case 'homeassistant': {
        for (const id of ids) this.switchEntity(id, service, data);
        for (const id of ids) this.logEvent({ entity_id: id, state: this.value(id), name: String(this.attr(id, 'friendly_name') ?? id), ...user });
        if (ids.includes(CAR.switch)) this.carStep(0);
        return done();
      }
      case 'scene': {
        for (const id of ids) {
          if (id === 'scene.fernsehen') this.tvScene();
          if (id === 'scene.gute_nacht') this.allLights('off');
          this.logEvent({ entity_id: id, state: 'scening', name: String(this.attr(id, 'friendly_name') ?? id), ...user });
        }
        return done();
      }
      case 'script': {
        const name = service === 'turn_on' ? ids[0]?.replace('script.', '') : service;
        if (name === 'licht_an') for (const id of (data['lampen'] as string[] | undefined) ?? []) this.switchEntity(id, 'turn_on', { color_temp_kelvin: Number(this.value('sensor.licht_adaptiv_kelvin')) });
        if (name === STEADY_SCRIPT) {
          const h = Number(data['stunden']) || 0;
          this.setSteady(h ? Date.now() + h * HOUR : 0);
          this.switchEntity('input_boolean.kuche_automatisch_aus', 'turn_off', {});
          this.switchEntity('light.kuche_licht', 'turn_on', {});
        }
        if (name === 'fernseher_an') this.setTv(true);
        if (name === VACUUM.script) this.startRobot((data['rooms'] as number[] | undefined)?.length ? (data['rooms'] as number[]) : VACUUM.rooms.map((x) => x.id));
        if (name === VACUUM.dockScript) this.dockRobot();
        return done();
      }
      case 'cover': {
        const target2 = service === 'open_cover' ? 100 : service === 'close_cover' ? 0 : service === 'set_cover_position' ? Number(data['position']) : null;
        this.coverTarget = service === 'stop_cover' ? null : target2;
        if (service === 'stop_cover') this.set(COVER.entity, Number(this.attr(COVER.entity, 'current_position')) > 0 ? 'open' : 'closed');
        this.logEvent({ entity_id: COVER.entity, state: service === 'close_cover' ? 'closing' : 'opening', name: 'Rollladen Schlafzimmer', ...user });
        return done();
      }
      case 'lock': {
        const next = service === 'lock' ? 'locked' : service === 'open' ? 'open' : 'unlocked';
        for (const id of ids) {
          const name = String(this.attr(id, 'friendly_name') ?? id);
          this.set(id, service === 'lock' ? 'locking' : 'unlocking');
          setTimeout(() => { this.set(id, next); this.logEvent({ entity_id: id, state: next, name, ...user }); this.emit(); }, 1800);
        }
        return done();
      }
      case 'climate': {
        for (const id of ids) {
          if (service === 'turn_on') this.set(id, 'heat_cool');
          if (service === 'turn_off') this.set(id, 'off');
          if (service === 'set_temperature') this.set(id, this.value(id), { temperature: Number(data['temperature']) });
          if (service !== 'set_temperature') this.logEvent({ entity_id: id, state: this.value(id), name: String(this.attr(id, 'friendly_name') ?? id), ...user });
        }
        if (ids.includes(CAR.climate)) this.carStep(0);
        return done();
      }
      case 'number': {
        for (const id of ids) this.set(id, Number(data['value']));
        if (ids.includes(CAR.limit)) this.carStep(0);
        return done();
      }
      case 'vacuum': {
        if (service === 'start') this.set(VACUUM.entity, 'cleaning', { 'clean_type_status-17-9': 8 });
        if (service === 'pause') { this.set(VACUUM.entity, 'paused', { 'clean_type_status-17-9': 9 }); this.set(VACUUM.status, 'Paused'); }
        if (service === 'start') this.set(VACUUM.status, 'Sweeping and Mopping');
        if (service === 'return_to_base') this.dockRobot();
        return done();
      }
      case 'button': {
        for (const id of ids) if (this.states[id]) this.set(id, new Date().toISOString());
        for (const id of ids) if (id.endsWith('_fenster_schliessen')) this.set(id.replace('button.', 'binary_sensor.').replace('_schliessen', ''), 'off');
        if (ids.includes('button.xpeng_l03_kofferraum')) this.set('binary_sensor.xpeng_l03_kofferraum', this.value('binary_sensor.xpeng_l03_kofferraum') === 'on' ? 'off' : 'on');
        if (ids.includes(VACUUM.stop)) { this.set(VACUUM.entity, 'idle', { 'clean_type_status-17-9': 1 }); this.set(VACUUM.status, 'Idle'); }
        return done();
      }
      case 'select': {
        for (const id of ids) this.set(id, String(data['option']));
        if (ids.includes(VACUUM.setMode)) this.set(VACUUM.mode, String(data['option']));
        for (const id of ids) if (id.startsWith('select.robi_set_')) this.set(id.replace('_set_', '_'), String(data['option']));
        return done();
      }
      case 'input_datetime': {
        if (ids.includes(STEADY_UNTIL)) this.setSteady(Number(data['timestamp']) * 1000);
        return done();
      }
      case 'input_text': case 'input_number': {
        for (const id of ids) this.set(id, String(data['value']));
        return done();
      }
      case 'media_player': return this.media(ids, service, data) ?? done();
      case 'remote': {
        if (service === 'turn_on') this.setTv(true, data['activity'] as string | undefined);
        if (service === 'turn_off') this.setTv(false);
        if (service === 'send_command' && data['command'] === 'POWER') this.setTv(this.value(TV.media) === 'off');
        if (service === 'send_command' && data['command'] === 'HOME') this.set(TV.media, 'on', { app_id: 'io.github.customhome.launcher', media_title: null });
        return done();
      }
      case 'todo': return this.todo(ids[0], service, data) ?? done();
      default:
        // Nachrichten, Live-Aktivitaeten, Xiaomi-Aktionen: in der Demo ohne Wirkung, aber erfolgreich
        return done();
    }
  }

  private switchEntity(id: string, service: string, data: Record<string, unknown>) {
    const room = ROOMS.find((r) => r.toggle === id);
    if (room) {
      const on = service === 'turn_on' || (service === 'toggle' && this.value(id) !== 'on');
      for (const m of room.members) this.switchEntity(m, on ? 'turn_on' : 'turn_off', data);
      return;
    }
    const cur = this.value(id);
    const on = service === 'turn_on' || (service === 'toggle' && cur !== 'on');
    if (!this.states[id]) return;
    if (!id.startsWith('light.')) { this.set(id, on ? 'on' : 'off'); return; }
    const a = this.states[id].attributes;
    const modes = (a['supported_color_modes'] as string[] | undefined) ?? ['onoff'];
    if (!on) { this.set(id, 'off', { brightness: null, color_mode: null, rgb_color: null }); return; }
    const pct = data['brightness_pct'];
    let brightness = typeof data['brightness'] === 'number' ? data['brightness'] : typeof pct === 'number' ? Math.round((pct / 100) * 255) : (a['brightness'] as number | null) ?? 200;
    if (typeof data['brightness_step_pct'] === 'number') brightness = Math.max(3, Math.min(255, brightness + Math.round((data['brightness_step_pct'] / 100) * 255)));
    const next: Record<string, unknown> = { brightness: modes.includes('onoff') ? null : brightness };
    if (data['color_temp_kelvin'] !== undefined && modes.includes('color_temp')) Object.assign(next, { color_mode: 'color_temp', color_temp_kelvin: Number(data['color_temp_kelvin']), rgb_color: null, hs_color: null });
    else if (data['hs_color'] && modes.includes('hs')) {
      const [hue, sat] = data['hs_color'] as [number, number];
      Object.assign(next, { color_mode: 'hs', hs_color: [hue, sat], rgb_color: hsToRgb(hue, sat), color_temp_kelvin: null });
    } else if (data['rgb_color'] && modes.includes('hs')) Object.assign(next, { color_mode: 'hs', rgb_color: data['rgb_color'], color_temp_kelvin: null });
    else if (!a['color_mode']) Object.assign(next, { color_mode: modes.includes('color_temp') ? 'color_temp' : modes[0], ...(modes.includes('color_temp') && !a['rgb_color'] ? { color_temp_kelvin: a['color_temp_kelvin'] ?? 2700 } : {}) });
    this.set(id, 'on', next);
  }

  /** Ende des Dauerlichts in der Kueche, 0 heisst bis Gute Nacht (steady.calc.ts) */
  private setSteady(end: number) {
    this.set(STEADY_UNTIL, end ? iso(end) : '1970-01-01', { friendly_name: 'Küche Dauerlicht bis', has_date: true, has_time: true, timestamp: Math.round(end / 1000) });
  }

  private allLights(state: 'off') {
    for (const r of ROOMS) for (const m of [...r.members, ...(r.extras ?? [])]) this.switchEntity(m, state === 'off' ? 'turn_off' : 'turn_on', {});
  }

  private tvScene() {
    for (const id of ['light.tisch', 'light.esszimmer_schrank', 'light.regal']) this.switchEntity(id, 'turn_off', {});
    this.switchEntity('light.stehlampe', 'turn_on', { brightness: 60, color_temp_kelvin: 2200 });
    this.switchEntity('light.schnapsregal', 'turn_on', { brightness: 50, hs_color: [265, 70] });
    this.setTv(true, 'com.netflix.ninja');
  }

  private setTv(on: boolean, app = 'io.github.customhome.launcher') {
    this.set(TV.media, on ? (app === 'io.github.customhome.launcher' ? 'on' : 'playing') : 'off', { app_id: on ? app : null, media_title: on && app !== 'io.github.customhome.launcher' ? 'Serie, Folge 3' : null });
    this.set(TV.remote, on ? 'on' : 'off', { current_activity: on ? app : null });
    this.logEvent({ entity_id: TV.media, state: on ? 'on' : 'off', name: 'Fernseher', context_user_id: DEMO_USER.id });
  }

  private media(ids: string[], service: string, data: Record<string, unknown>) {
    for (const id of ids) {
      const st = this.value(id);
      if (service === 'media_play_pause') this.set(id, st === 'playing' ? 'paused' : 'playing');
      if (service === 'media_pause') this.set(id, 'paused');
      if (service === 'media_play') this.set(id, 'playing');
      if (service === 'turn_off') this.set(id, 'off');
      if (service === 'turn_on') this.set(id, 'on');
      if (service === 'volume_set') this.set(id, st, { volume_level: Number(data['volume_level']) });
      if (service === 'volume_up' || service === 'volume_down') {
        const v = Number(this.attr(id, 'volume_level') ?? 0.3) + (service === 'volume_up' ? 0.05 : -0.05);
        this.set(id, st, { volume_level: Math.max(0, Math.min(1, v)) });
      }
      if (service === 'shuffle_set') this.set(id, st, { shuffle: !!data['shuffle'] });
      if (service === 'select_source') this.set(id, st, { source: data['source'] });
      if (service === 'media_next_track' || service === 'media_previous_track') {
        const titles = ['Morning Coffee', 'Blue Hour', 'Late Train', 'Rainy Window'];
        const i = (titles.indexOf(String(this.attr(id, 'media_title'))) + (service === 'media_next_track' ? 1 : 3)) % titles.length;
        this.set(id, 'playing', { media_title: titles[i] });
      }
      // Spotify spielt auf dem HomePod in der Kueche: der folgt ihm
      if (id === 'media_player.spotify_alex') {
        const sp = this.states[id];
        this.set('media_player.kuche_homepod_kuche', sp.state === 'playing' ? 'playing' : 'paused', { media_title: sp.attributes['media_title'], media_artist: sp.attributes['media_artist'] });
      }
    }
    return undefined;
  }

  private todo(entity: string, service: string, data: Record<string, unknown>) {
    const list = (this.todos[entity] ??= []);
    const find = (key: unknown) => list.find((i) => i.uid === key || i.summary === key);
    if (service === 'add_item') {
      list.unshift({ uid: `demo-${Date.now()}`, summary: String(data['item']), status: 'needs_action',
        ...(data['description'] ? { description: String(data['description']) } : {}), ...(data['due_date'] ? { due: String(data['due_date']) } : {}) });
    }
    if (service === 'update_item') {
      const i = find(data['item']);
      if (i) {
        if (data['status']) i.status = data['status'] as DemoTodo['status'];
        if (data['rename']) i.summary = String(data['rename']);
        if (data['description'] !== undefined) i.description = String(data['description']);
        if (data['due_date'] !== undefined) i.due = data['due_date'] ? String(data['due_date']) : undefined;
      }
    }
    if (service === 'remove_item') {
      const keys = [data['item']].flat();
      this.todos[entity] = list.filter((i) => !keys.includes(i.uid) && !keys.includes(i.summary));
    }
    this.set(entity, (this.todos[entity] ?? []).filter((i) => i.status === 'needs_action').length);
    this.emitTodo(entity);
    return undefined;
  }

  private startRobot(rooms: number[]) {
    const r = this.robot;
    r.route = cleaningRoute(rooms);
    r.step = 0;
    r.trace = [];
    r.pos = { ...VACUUM.dock };
    this.set(VACUUM.job, JSON.stringify(rooms));
    this.set(VACUUM.entity, 'cleaning', { 'clean_type_status-17-9': 8, 'robotic_vacuum.clean_values': JSON.stringify(rooms), 'robotic_vacuum.robot_status': 'Sweeping' });
    this.set(VACUUM.status, 'Sweeping and Mopping');
    this.set(VACUUM.robotStatus, 'Sweeping');
    this.set(VACUUM.lastRun, `${new Date().toISOString()}|${this.value(VACUUM.mode)}|${rooms.join(',')}`);
    this.logEvent({ entity_id: VACUUM.entity, state: 'cleaning', name: 'Robi', context_user_id: DEMO_USER.id });
  }

  private dockRobot() {
    this.set(VACUUM.entity, 'returning', { 'clean_type_status-17-9': 0 });
    this.set(VACUUM.status, 'Go Charging');
  }
}

function hsToRgb(h: number, s: number): [number, number, number] {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return Math.round(255 * (1 - (s / 100) * Math.max(0, Math.min(k, 4 - k, 1))));
  };
  return [f(5), f(3), f(1)];
}
