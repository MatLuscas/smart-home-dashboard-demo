import { toSignal } from '@angular/core/rxjs-interop';
import { interval, map } from 'rxjs';
import { Injectable, computed, effect, signal, untracked, inject } from '@angular/core';
import { CALENDAR, CEILING_LAMPS, DRYER, HEATING_WEATHER, ROOMS, ROOM_CLIMATE, WEATHER, WEATHER_WARNINGS } from './config';
import { decimal } from '../shared/utils/format';
import { HassService } from './hass.service';
import { CalendarEvent, ForecastDay } from './hass.types';
import { UndoService } from './undo.service';

export const DRYER_PROGRAMS: Record<string, string> = {
  program_cottons: 'Baumwolle', program_cottons_eco: 'Baumwolle Eco', program_synthetics: 'Pflegeleicht', program_woolprotect: 'Wolle',
  program_night: 'Nacht', program_duvet_downwear: 'Daunen', program_drying_rack_timer_programmes: 'Zeitprogramm', program_hygienic_refresh: 'Hygiene Auffrischen',
  program_hygienic_drying: 'Hygiene', program_xpress: 'Express', program_jeans: 'Jeans', program_mix: 'Mix', program_steam_refresh: 'Dampf Auffrischen',
  program_ready_to_wear: 'Bügelfrei', program_bedding: 'Bettwäsche', program_lingerie: 'Feinwäsche', program_outdoor_sports: 'Outdoor', program_fashion: 'Fashion',
  program_towel: 'Handtücher',
};

/** Daten, die nicht direkt im State stehen: Uhrzeit, Wettervorhersage, Kalendertermine. */
@Injectable({ providedIn: 'root' })
export class DataService {
  /** Grob genug fuer alle "seit"- und "in"-Angaben, tickt alle 15 Sekunden */
  readonly now = toSignal(interval(15_000).pipe(map(() => new Date())), { initialValue: new Date() });
  /**
   * Lueften in einem Raum mit Klimasensor: ab 65 % (60 % hat das Schlafzimmer fast immer), wenn die Aussenluft
   * mindestens 1 g/m³ trockener ist, bis 50 % oder bis kein Unterschied mehr da ist. Ohne Fensterkontakt fehlen Lueftet und Fenster schliessen.
   */
  airingOf(room: string) {
    const ids = ROOM_CLIMATE[room];
    if (!ids || !this.ha.available(ids.temperature) || !this.ha.available(ids.humidity)) return null;
    const t = Number(this.ha.value(ids.temperature)); const rh = Number(this.ha.value(ids.humidity));
    const w = this.ha.entity(WEATHER)?.attributes ?? {};
    const outside = absoluteHumidity(Number(w['temperature']), Number(w['humidity']));
    // Ohne Wetterdaten laesst sich nichts vergleichen, das waere sonst faelschlich "draussen zu feucht"
    if (isNaN(outside)) return null;
    const drier = absoluteHumidity(t, rh) - outside >= 1;
    const values = `${decimal(t, 1)} °C · ${Math.round(rh)} %`;
    if (ids.windows.some((id) => this.ha.isOn(id))) return rh <= 50 || !drier ? { values, text: 'Fenster schließen', act: true } : { values, text: 'Lüftet', act: false };
    if (rh < 65) return { values, text: 'Luft gut', act: false };
    return drier ? { values, text: 'Lüften sinnvoll', act: true } : { values, text: 'Draußen zu feucht', act: false };
  }
  /** Das Schlafzimmer zaehlt fuer Hinweis und Nachricht, dort steht der Fensterkontakt */
  readonly airing = computed(() => this.airingOf('schlafzimmer'));
  private readonly allDays = signal<ForecastDay[]>([]);
  /** Ab heute: HA fuehrt nach Mitternacht noch den Vortag */
  readonly forecast = computed(() => fromToday(this.allDays(), this.now()), { equal: sameItems });
  /** Stundenvorhersage, ab dem ersten Aufklappen abonniert */
  readonly hourly = signal<ForecastDay[]>([]);
  private hourlyRequested = false;
  /** Regenwahrscheinlichkeit je Stunde (Zeit in ms), von Open-Meteo: die HA-Vorhersage liefert nur die Menge */
  readonly rainChance = signal<Record<number, number>>({});
  private rainLoaded = 0;

  /** Laufende und angekuendigte Warnungen, die hoechste Stufe zuerst */
  readonly warnings = computed(() => WEATHER_WARNINGS.flatMap((id) => {
    const a = this.ha.entity(id)?.attributes ?? {};
    return Array.from({ length: Number(a['warning_count'] ?? 0) }, (_, i) => {
      const w = (k: string) => a[`warning_${i + 1}_${k}`];
      const name = String(w('name') ?? '');
      return {
        name: name.charAt(0) + name.slice(1).toLowerCase(), level: Number(w('level') ?? 1),
        start: String(w('start') ?? ''), end: String(w('end') ?? ''), text: String(w('description') ?? ''),
      };
    });
  }).sort((x, y) => y.level - x.level));
  private readonly loadedEvents = signal<CalendarEvent[] | null>(null);
  /** Kommende Termine, null: noch nicht geladen. Scheitert ein spaeteres Laden, bleiben die bekannten stehen */
  readonly events = computed(() => {
    const now = this.now();
    return this.loadedEvents()?.filter((e) => new Date(e.end.dateTime ?? e.end.date ?? 0) > now) ?? null;
  }, { equal: sameItems });
  /** So oft ist das Laden der Termine zuletzt nacheinander gescheitert */
  private readonly eventTries = signal(0);
  readonly eventsFailed = computed(() => this.eventTries() > 1);
  private eventRetry?: ReturnType<typeof setTimeout>;

  // Mit den Deckenlampen, die nur am Strom erkannt werden (Bad, Küche)
  readonly lightsOn = computed(() =>
    [...ROOMS.flatMap((r) => [...r.members, ...(r.extras ?? [])]), ...CEILING_LAMPS.map((l) => l.entity)].filter((id) => this.ha.isOn(id)).length,
  );

  /** Alle Batterien, die leerste zuerst */
  readonly batteries = computed(() =>
    Object.values(this.ha.states())
      .filter((e) => e.entity_id.startsWith('sensor.') && e.attributes['device_class'] === 'battery')
      .map((e) => ({
        id: e.entity_id,
        name: String(e.attributes['friendly_name'] ?? e.entity_id).replace(/ (Battery( Battery Level)?|Batterie)$/, '').replace(/^IOmeter .*/, 'Stromzähler').replace('Küche Fenster', 'Küchenfenster').replace(' Tür', 'tür').replace(' Fenster', 'fenster'),
        level: isNaN(Number(e.state)) ? null : Math.round(Number(e.state)),
      }))
      .sort((a, b) => (a.level ?? -1) - (b.level ?? -1)),
  );

  /** Trockner: Zustand, Restzeit und Endzeit aus HomeWhiz. */
  readonly dryer = computed(() => {
    const state = this.ha.value(DRYER.state);
    if (state === 'unavailable') return undefined;
    const minutes = Number(this.ha.value(DRYER.remaining));
    const time = (id: string) => {
      const d = new Date(this.ha.value(id));
      return isNaN(d.getTime()) ? '' : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    };
    const remaining = isNaN(minutes) ? '' : minutes >= 60 ? `${Math.floor(minutes / 60)} h ${minutes % 60} min` : `${minutes} min`;
    const program = DRYER_PROGRAMS[this.ha.value(DRYER.program)] ?? '';
    const running = state === 'device_state_running';
    const paused = state === 'device_state_paused' || state === 'device_state_time_delay_paused';
    const delayed = state === 'device_state_time_delay_active';
    const finished = !running && !paused && !delayed && this.ha.isOn(DRYER.finished);
    const chip = running ? `Trockner noch ${remaining}` : paused ? 'Trockner pausiert'
      : delayed ? `Trockner startet ${time(DRYER.delayedStart)}` : finished ? 'Trockner fertig' : '';
    const text = running ? `${program} · noch ${remaining}, fertig ${time(DRYER.end)}` : paused ? `${program} · pausiert, noch ${remaining}`
      : delayed ? `${program} · startet ${time(DRYER.delayedStart)}` : finished ? 'Fertig, bitte ausräumen' : 'Aus';
    // Spaeter gestartet: die Restzeit ist die Programmdauer, fertig also Start plus Dauer
    const startAt = new Date(this.ha.value(DRYER.delayedStart));
    const doneAt = isNaN(startAt.getTime()) || isNaN(minutes) ? '' : new Date(startAt.getTime() + minutes * 60_000)
      .toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return { running, delayed, active: running || paused || delayed, finished, chip, text, end: delayed ? doneAt : time(DRYER.end), start: time(DRYER.delayedStart), remaining };
  });

  /** Alles aus: alle Lampen und Licht-Steckdosen, dazu endet Dauerlicht (ohne Rollladen, dafuer gibt es "Gute Nacht" in Apple Home). */
  allOff() {
    const steady = ROOMS.flatMap((r) => (r.autoOff && this.ha.value(r.autoOff) === 'off' ? [r.autoOff] : []));
    if (steady.length) void this.ha.call('input_boolean', 'turn_on', steady);
    const ids = [...ROOMS.flatMap((r) => [...r.members, ...(r.extras ?? [])])].filter((id) => this.ha.available(id));
    const result = this.ha.call('homeassistant', 'turn_off', ids);
    this.undo.markAllOff();
    return result;
  }

  private readonly undo = inject(UndoService);
  private connected = false;

  constructor(private readonly ha: HassService) {
    effect(() => {
      const connection = this.ha.connection();
      if (!connection || !this.ha.ready() || this.connected) return;
      this.connected = true;
      connection
        .subscribeMessage<{ forecast: ForecastDay[] }>((m) => this.allDays.set(m.forecast ?? []), {
          type: 'weather/subscribe_forecast', entity_id: WEATHER, forecast_type: 'daily',
        })
        .catch(() => undefined);
      untracked(() => this.loadEvents());
      setInterval(() => this.loadEvents(), 15 * 60_000);
    });
  }

  loadHourly() {
    void this.loadRainChance();
    const connection = this.ha.connection();
    if (!connection || this.hourlyRequested) return;
    this.hourlyRequested = true;
    connection
      .subscribeMessage<{ forecast: ForecastDay[] }>((m) => this.hourly.set(m.forecast ?? []), {
        type: 'weather/subscribe_forecast', entity_id: WEATHER, forecast_type: 'hourly',
      })
      .catch(() => { this.hourlyRequested = false; });
  }

  private async loadRainChance() {
    if (Date.now() - this.rainLoaded < 3600_000) return;
    this.rainLoaded = Date.now();
    const { latitude, longitude } = HEATING_WEATHER;
    try {
      const res = await fetch(`https://api.open-meteo.com/v1/forecast?latitude=${latitude}&longitude=${longitude}&hourly=precipitation_probability&forecast_days=2&timeformat=unixtime`);
      const { hourly } = await res.json() as { hourly: { time: number[]; precipitation_probability: number[] } };
      const out: Record<number, number> = {};
      hourly.time.forEach((t, i) => (out[t * 1000] = hourly.precipitation_probability[i]));
      this.rainChance.set(out);
    } catch {
      this.rainLoaded = 0;
    }
  }

  private loadEvents() {
    clearTimeout(this.eventRetry);
    const hass = this.ha.hass();
    if (!hass) return;
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const end = new Date(start.getTime() + CALENDAR.days * 86_400_000);
    hass
      .callApi<CalendarEvent[]>('GET', `calendars/${CALENDAR.entity}?start=${start.toISOString()}&end=${end.toISOString()}`)
      .then((ev) => {
        // Bei einem Fehler antwortet HA mit einem Objekt statt der Liste
        if (!Array.isArray(ev)) throw new Error('Keine Termine von HA');
        this.loadedEvents.set(ev);
        this.eventTries.set(0);
      })
      .catch(() => {
        this.eventTries.update((n) => n + 1);
        this.eventRetry = setTimeout(() => this.loadEvents(), this.eventTries() > 2 ? 60_000 : 5_000);
      });
  }
}

const DAY = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const DATE = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
const TIME = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Dieselben Eintraege in derselben Reihenfolge: dann zeichnet nichts neu, nur weil die Uhr tickt */
export function sameItems<T>(a: T[] | null, b: T[] | null): boolean {
  return a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));
}

/** Vorhersage ohne vergangene Tage */
export function fromToday(list: ForecastDay[], now: Date): ForecastDay[] {
  const today = new Date(now).setHours(0, 0, 0, 0);
  return list.filter((f) => Date.parse(f.datetime) >= today);
}

export function weekday(iso: string): string {
  return DAY.format(new Date(iso)).replace('.', '');
}

export function eventDay(e: CalendarEvent): string {
  const d = new Date(e.start.dateTime ?? e.start.date ?? '');
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((new Date(d).setHours(0, 0, 0, 0) - today.getTime()) / 86_400_000);
  if (diff <= 0) return 'Heute';
  if (diff === 1) return 'Morgen';
  return DATE.format(d);
}

export function eventTime(e: CalendarEvent): string {
  if (!e.start.dateTime) return 'Ganztägig';
  return `${TIME.format(new Date(e.start.dateTime))}–${TIME.format(new Date(e.end.dateTime ?? e.start.dateTime))}`;
}

export const WEATHER_TEXT: Record<string, string> = {
  'clear-night': 'Klar', cloudy: 'Bewölkt', fog: 'Nebel', hail: 'Hagel', lightning: 'Gewitter', 'lightning-rainy': 'Gewitter',
  partlycloudy: 'Teils bewölkt', pouring: 'Starkregen', rainy: 'Regen', snowy: 'Schnee', 'snowy-rainy': 'Schneeregen',
  sunny: 'Sonnig', windy: 'Windig', 'windy-variant': 'Windig', exceptional: 'Unwetter',
};

export function weatherIcon(condition: string): string {
  if (condition === 'clear-night') return 'moon';
  if (condition === 'sunny') return 'sun';
  if (['rainy', 'pouring', 'lightning-rainy', 'snowy-rainy', 'hail'].includes(condition)) return 'rain';
  return 'cloud';
}

/** Wasser in der Luft in g/m³ (Magnus-Formel), nur so lassen sich drinnen und draussen vergleichen */
export function absoluteHumidity(t: number, rh: number) {
  return (6.112 * Math.exp((17.67 * t) / (t + 243.5)) * rh * 2.1674) / (273.15 + t);
}
