import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { ENERGY, FREE_LOAD_DEFAULTS, FreeLoad, POWER_METER } from './config';
import { storeGet, storePut } from './browser-store';
import { HistoryRow, rowTime } from './history';
import { HassService } from './hass.service';
import { MetersService } from './meters.service';
import { LoadMark, NO_LOAD, RunSample, addSamples, makeMark, runSample } from './power.learn';
import {
  PowerPoint,
  StatRow,
  baseLoad,
  derivedPrice,
  joinRows,
  lastReading,
  meterGaps,
  spotHours,
  spotPrice,
  spotSlots,
  statPrices,
  tariffAt,
} from './power.calc';
import { BASE_ID, Learned, Trace, carLoadId, statId } from './power.model';

export { BASE_ID, carLoadId, lampLoadId, lampWatts, runWatts, statId } from './power.model';
export type { Learned } from './power.model';

/** Die Statistik kommt stuendlich dazu, oefter nachzufragen bringt nichts */
const REFRESH_MS = 10 * 60_000;
/** Der Leistungsverlauf kommt nur mit dem Neuen dazu, so ist ein laufendes Geraet nach einer Minute zu sehen */
const TRACE_MS = 60_000;
const DAY = 86_400_000;
/** Beim ersten Oeffnen zuerst nur, was der Verlauf anfangs zeigt, der Rest kommt danach */
const FIRST_MS = 6 * 3_600_000 + 60_000;
/** Der Verlauf bleibt im Browser, beim naechsten Oeffnen fehlt nur das Neue. So oft wird er dort abgelegt */
const KEEP_MS = 5 * 60_000;
const TRACE_KEY = 'strom_verlauf';
const HOUR = 3_600_000;
/** Von Hand zugeordnete Bereiche, systemweit in HA gespeichert, damit alle Geraete dieselben sehen */
const MARKS_KEY = 'wohnung_strom_markierungen';
/** So viele Markierungen bleiben als Beispiele, die aeltesten fallen heraus */
const MAX_MARKS = 300;
/** Aus sauberen Laeufen und Schaltvorgaengen Gelerntes, systemweit in HA */
const LEARN_KEY = 'wohnung_strom_gelernt';
/** Freie Profile (Hoehe und Dauer), in den Einstellungen anlegbar */
const FREE_KEY = 'wohnung_strom_profile';

interface Rows {
  energy: StatRow[];
  cost: StatRow[];
}

/** Ein bekannter Verbraucher fuer die Ansicht; `maxW` ist das Hoechste, was ihm zusteht */
export interface LoadInfo {
  id: string;
  name: string;
  icon: string;
  group?: 'light' | 'cover';
  room?: string;
  entity?: string;
  maxW: number;
}

/**
 * Ergebnis der HA-Integration wohnung_strom (tools/ha/custom_components/wohnung_strom), nach jeder Runde dort. `parts` als
 * [von, bis, Watt] je Geraet, aus HA nur die geaenderten Stunden (Schluessel: Stunde seit 1970), `partHours` alle, die es gibt
 */
interface StromResult {
  now: number;
  day: number;
  base: number | null;
  known: LoadInfo[];
  limits: Record<string, { lo: number; hi: number; timed: boolean }>;
  hours: Record<string, number[]>;
  spans: Record<string, { from: number; to: number; kwh: number; peak: number }[]>;
  parts: Record<string, [number, number, number][]>;
  pending: { from: number; ids: string[]; w: number; kwh: number } | null;
  shadow?: boolean;
}

/**
 * Strom vom IOmeter fuer Uebersicht und Energie: Leistung und Zaehlerstand live aus HA, dazu Tages- und Stundenzeilen
 * der Statistik (Gesamtbezug und Kosten), der Leistungsverlauf seit gestern und die erkannten Verbraucher. Grundverbrauch,
 * Aufteilung, Lernen und die Statistik je Verbraucher rechnet HA (wohnung_strom), das Dashboard zeigt sie an und schreibt
 * nur, was man von Hand aendert (Markierungen, Uebernehmen, Vergessen, freie Profile). Geladen wird erst, wenn eine Ansicht
 * `start()` ruft.
 */
@Injectable({ providedIn: 'root' })
export class PowerService {
  private readonly ha = inject(HassService);
  private readonly meters = inject(MetersService);
  /** Gelerntes aus HA, erst nach dem ersten Laden */
  readonly learned = signal<Learned>({ loads: {}, lamps: {} });
  /** Freie Profile; ohne eigene die Startwerte */
  readonly freeLoads = signal<FreeLoad[]>(FREE_LOAD_DEFAULTS);
  /** Ergebnis aus HA, nach jeder Runde dort */
  private readonly result = signal<StromResult | null>(null);
  private subscribed = false;
  /** Fuer welche Verbraucher die Tage zuletzt geholt wurden */
  private loadDaysFor = '';
  /** Bekannte Verbraucher, wie HA sie kennt */
  readonly knownLoads = computed(() => this.result()?.known ?? []);
  get known() {
    return this.knownLoads();
  }
  readonly days = signal<Rows>({ energy: [], cost: [] });
  readonly hours = signal<Rows>({ energy: [], cost: [] });
  /** Stundenzeilen von gestern, fuer den Vergleich „gestern bis zur selben Uhrzeit“ */
  readonly yesterday = signal<StatRow[]>([]);
  /** Stundenzeilen desselben Wochentags vor einer bis vier Wochen, je Tag (Beginn 0 Uhr) */
  readonly weekdays = signal<{ day: number; rows: StatRow[] }[]>([]);
  /** Tageszeilen der Verbraucher-Statistiken (kWh je Tag), Schluessel ist die Verbraucher-ID */
  readonly loadDays = signal<Record<string, StatRow[]>>({});
  /** Stundenzeilen der Autos seit Anfang des Vormonats, fuer die Ladevorgaenge */
  readonly carHours = signal<Record<string, StatRow[]>>({});
  /** Leistungsverlauf seit gestern 0 Uhr (fuer die letzten 24 Stunden); `day` ist heute 0 Uhr, `upTo` der Beginn der letzten Anfrage */
  readonly trace = signal<Trace | null>(null);
  private timer: ReturnType<typeof setInterval> | undefined;
  private loadedAt = 0;
  /** Die Tageszeilen sind da (oder kamen nicht): erst dann heisst ein leerer Stand wirklich zu wenig Verlauf */
  readonly daysLoaded = signal(false);
  /** Markierungen: fest zugeordnete Bereiche und Beispiele fuer die Erkennung */
  readonly marks = signal<LoadMark[]>([]);
  private users = 0;
  /** Eine Anfrage fuer den Verlauf laeuft; fertig, sobald etwas zu zeigen ist */
  private tracing: Promise<void> | null = null;
  /** Der Verlauf reicht bis gestern 0 Uhr zurueck, nicht nur die ersten Stunden */
  private traceFull = false;
  private keptAt = 0;

  /**
   * Zaehlerstand jetzt in kWh. Ist der Zaehler nicht erreichbar (Batterie leer), der letzte Stand aus der Statistik: so
   * bleiben Verbrauch, Woche, Monat, Jahr und Abrechnung stehen, bis wieder Werte kommen.
   */
  readonly reading = computed(() => {
    const unit = this.ha.entity(POWER_METER.total)?.attributes['unit_of_measurement'];
    const v = Number(this.ha.value(POWER_METER.total));
    if (this.ha.available(POWER_METER.total) && !isNaN(v)) return v / (unit === 'Wh' ? 1000 : 1);
    return lastReading([...this.days().energy, ...this.hours().energy]);
  });

  /** Leistung jetzt in Watt */
  readonly watts = computed(() => {
    if (!this.ha.available(POWER_METER.power)) return null;
    const unit = this.ha.entity(POWER_METER.power)?.attributes['unit_of_measurement'];
    const w = Number(this.ha.value(POWER_METER.power)) * (unit === 'kW' ? 1000 : 1);
    return isNaN(w) ? null : w;
  });

  /** Tarife nach Beginn, der erste seit jeher */
  readonly tariffs = computed(() => this.meters.costs().power.tariffs);

  /** Preis ohne eigenen Tarif: aus der Kostenstatistik, sonst der feste aus der Konfiguration */
  private readonly fallbackPrice = computed(() => {
    const d = this.days();
    const h = this.hours();
    return derivedPrice([...d.energy, ...h.energy], [...d.cost, ...h.cost]) ?? ENERGY.pricePerKwh;
  });

  /** Boersenpreis je Abschnitt (netto €/kWh) fuer heute und, sobald er feststeht, morgen */
  readonly spot = computed(() => spotSlots(this.ha.entity(ENERGY.spot.entity)?.attributes));

  /** Boersenpreis je Stunde, fuer die Kosten des Verbrauchs je Stunde */
  private readonly spotHours = computed(() => spotHours(this.spot()));

  /** Preis je kWh aus der Kostenstatistik je Stunde und je Tag, fuer Zeiten, die der Boersenpreis nicht mehr kennt */
  private readonly statPrices = computed(() => {
    const d = this.days();
    const h = this.hours();
    return statPrices([...d.energy, ...h.energy], [...d.cost, ...h.cost]);
  });

  /**
   * Preis je kWh, der zum Zeitpunkt `t` galt (oder gilt). Im dynamischen Tarif der Preis dieser Stunde: aus dem
   * Boersenpreis, sonst aus der Kostenstatistik der Stunde oder des Tages.
   */
  readonly priceAt = computed(() => {
    const tariffs = this.tariffs();
    const fallback = this.fallbackPrice();
    const hours = this.spotHours();
    const stats = this.statPrices();
    return (t: number) => {
      const tariff = tariffAt(tariffs, t);
      if (!tariff?.dynamic) return tariff?.price || fallback;
      const h = Math.floor(t / HOUR) * HOUR;
      const spot = hours.get(h);
      if (spot !== undefined) return spotPrice(spot, tariff.markup ?? 0, ENERGY.spot.vat);
      const day = new Date(t);
      day.setHours(0, 0, 0, 0);
      return stats.get(h) ?? stats.get(day.getTime()) ?? fallback;
    };
  });

  /** Endpreis je kWh in jedem Abschnitt des Boersenpreises, nach dem Tarif, der dann gilt; leer ohne dynamischen Tarif */
  readonly slots = computed(() => {
    const tariffs = this.tariffs();
    return this.spot().flatMap((s) => {
      const tariff = tariffAt(tariffs, s.from);
      return tariff?.dynamic
        ? [{ from: s.from, to: s.to, price: spotPrice(s.eur, tariff.markup ?? 0, ENERGY.spot.vat) }]
        : [];
    });
  });

  /** Preis je kWh jetzt; im dynamischen Tarif der des laufenden Abschnitts */
  readonly price = computed(() => {
    const now = Date.now();
    return this.slots().find((s) => s.from <= now && s.to > now)?.price ?? this.priceAt()(now);
  });

  /** Grundverbrauch in Watt: was rund um die Uhr laeuft, die ruhigste Stunde seit gestern ohne erkanntes Geraet (HA) */
  readonly base = computed(() => this.result()?.base ?? null);

  /** Aufteilung des Verlaufs auf die bekannten Verbraucher */
  private readonly shares = computed(() => {
    const r = this.result();
    if (!r) return null;
    const parts = Object.fromEntries(
      Object.entries(r.parts).map(([id, xs]) => [id, xs.map(([from, to, w]) => ({ from, to, w }))]),
    );
    return { hours: r.hours, spans: r.spans, parts, pending: r.pending };
  });

  /** Ein Block, der gerade laeuft und noch keinem Geraet sicher gehoert: seit wann und welche es sein koennten */
  readonly pending = computed(() => {
    const p = this.shares()?.pending;
    if (!p) return null;
    return {
      from: p.from,
      w: p.w,
      kwh: p.kwh,
      loads: p.ids.flatMap((id) => this.known.filter((k) => k.id === id)),
    };
  });

  /**
   * Bekannte Verbraucher mit ihrem Anteil je Stunde heute (kWh) und den Zeiten seit gestern, in denen sie Strom gezogen haben.
   * Geschaetzt aus dem Leistungsverlauf, deshalb mit „≈“ anzuzeigen. Nur wer heute oder in den letzten 24 Stunden
   * mindestens 0,02 kWh gebraucht hat (Fernseher eine halbe Stunde).
   */
  readonly loads = computed(() => {
    const sh = this.shares();
    if (!sh) return [];
    const { hours, spans, parts } = sh;
    return (
      this.known
        .map((k) => ({
          id: k.id,
          name: k.name,
          icon: k.icon,
          group: k.group,
          room: k.room,
          entity: k.entity,
          hours: hours[k.id] ?? [],
          spans: spans[k.id] ?? [],
          parts: parts[k.id] ?? [],
          kwh: (hours[k.id] ?? []).reduce((a, v) => a + v, 0),
        }))
        // Alles, was in den letzten 24 Stunden lief, der Verlauf zeigt so weit zurueck; was gerade laeuft, gleich von Anfang an
        .filter((l) =>
          l.group
            ? l.kwh > 0 || l.spans.some((x) => x.to > Date.now() - DAY)
            : l.kwh >= 0.02 ||
              l.spans.some(
                (x) => (x.kwh >= 0.02 && x.to > Date.now() - DAY) || x.to > Date.now() - 2 * 60_000,
              ),
        )
        .sort((a, b) => b.kwh - a.kwh)
    );
  });

  /** Laedt, sobald HA bereit ist und die Zeilen aelter als zehn Minuten sind, solange mindestens eine Ansicht sie zeigt */
  start(destroy: DestroyRef) {
    this.users++;
    this.timer ??= setInterval(() => this.refresh(), 20_000);
    this.refresh();
    destroy.onDestroy(() => {
      if (--this.users === 0) {
        clearInterval(this.timer);
        this.timer = undefined;
      }
    });
  }

  private refresh() {
    if (!this.ha.ready()) return;
    this.subscribe();
    if (Date.now() - this.loadedAt >= REFRESH_MS) this.fetch();
    else if (Date.now() - (this.trace()?.upTo ?? 0) >= TRACE_MS) {
      const day = new Date();
      day.setHours(0, 0, 0, 0);
      void this.fetchTrace(day.getTime());
    }
  }

  /**
   * Ergebnis aus HA, Markierungen, Gelerntes und freie Profile abonnieren: HA lernt laufend, und was ein anderes Geraet
   * markiert, sieht dieses gleich
   */
  private subscribe() {
    if (this.subscribed) return;
    this.subscribed = true;
    const conn = this.ha.hass()!.connection;
    // Watt je Geraet und Zeit kommen stundenweise und nur, wenn sich eine Stunde geaendert hat
    const hours = new Map<string, Record<string, [number, number, number][]>>();
    conn
      .subscribeMessage<
        Omit<StromResult, 'parts'> & {
          parts: Record<string, Record<string, [number, number, number][]>>;
          partHours: string[];
        }
      >(
        (r) => {
          for (const h of [...hours.keys()]) if (!r.partHours.includes(h)) hours.delete(h);
          for (const [h, v] of Object.entries(r.parts)) hours.set(h, v);
          const parts: StromResult['parts'] = {};
          for (const h of [...hours.keys()].sort((a, b) => Number(a) - Number(b))) {
            for (const [id, xs] of Object.entries(hours.get(h)!)) (parts[id] ??= []).push(...xs);
          }
          this.result.set({ ...r, parts });
          // Die Tage je Verbraucher brauchen die Verbraucher, die erst mit dem Ergebnis kommen
          const ids = r.known.map((k) => k.id).join();
          if (ids !== this.loadDaysFor) {
            const day = new Date();
            day.setHours(0, 0, 0, 0);
            void this.afterTrace(() => this.fetchLoadDays(day.getTime()));
          }
        },
        { type: 'wohnung_strom/subscribe' },
      )
      .catch((e) => this.ha.fail(e));
    const sys = <T>(key: string, set: (v: T | null) => void) =>
      conn
        .subscribeMessage<{ value: T | null }>((m) => set(m.value), {
          type: 'frontend/subscribe_system_data',
          key,
        })
        .catch((e) => this.ha.fail(e));
    sys<Learned>(LEARN_KEY, (v) =>
      this.learned.set({ loads: v?.loads ?? {}, lamps: v?.lamps ?? {}, skip: v?.skip ?? {} }),
    );
    sys<FreeLoad[]>(FREE_KEY, (v) => this.freeLoads.set(v ?? FREE_LOAD_DEFAULTS));
    sys<LoadMark[]>(MARKS_KEY, (v) => this.marks.set(v ?? []));
  }

  private send<T>(msg: Record<string, unknown>) {
    return this.ha.hass()!.connection.sendMessagePromise<T>(msg);
  }

  private fetch() {
    this.loadedAt = Date.now();
    const ids = [POWER_METER.total, POWER_METER.cost];
    const day = new Date();
    day.setHours(0, 0, 0, 0);
    const ask = (start: number, period: 'hour' | 'day') =>
      this.send<Record<string, StatRow[]>>({
        type: 'recorder/statistics_during_period',
        start_time: new Date(start).toISOString(),
        statistic_ids: ids,
        period,
        types: ['change', 'state'],
        units: { energy: 'kWh' },
      }).then((r) => ({ energy: r[POWER_METER.total] ?? [], cost: r[POWER_METER.cost] ?? [] }));
    // Zuerst, was oben steht: Verlauf der letzten Stunden, heute und das Jahr. HA arbeitet die Anfragen gemeinsam ab, eine
    // grosse haelt die kleinen auf; Vergleiche und Tage je Geraet warten deshalb, bis der Verlauf da ist
    void this.fetchTrace(day.getTime());
    ask(day.getTime() - 366 * DAY, 'day')
      .then((d) => this.days.set(d))
      .catch((e) => this.ha.fail(e))
      .finally(() => this.daysLoaded.set(true));
    ask(day.getTime(), 'hour')
      .then((h) => this.hours.set(h))
      .catch((e) => this.ha.fail(e));
    void this.afterTrace(() => this.fetchRest(day, ask));
  }

  /** Vergleiche mit gestern und demselben Wochentag, Tage je Verbraucher */
  private fetchRest(day: Date, ask: (start: number, period: 'hour' | 'day') => Promise<Rows>) {
    if (this.yesterday()[0]?.start !== day.getTime() - DAY) {
      ask(day.getTime() - DAY, 'hour')
        .then((h) => this.yesterday.set(h.energy.filter((r) => r.start < day.getTime())))
        .catch((e) => this.ha.fail(e));
    }
    // Derselbe Wochentag vor 1 bis 4 Wochen, ueber Kalendertage gerechnet (Zeitumstellung)
    const back = (w: number) =>
      new Date(day.getFullYear(), day.getMonth(), day.getDate() - 7 * w).getTime();
    if (this.weekdays()[0]?.day !== back(1)) {
      const starts = [1, 2, 3, 4].map(back);
      this.send<Record<string, StatRow[]>>({
        type: 'recorder/statistics_during_period',
        start_time: new Date(starts[3]).toISOString(),
        end_time: new Date(back(1) + DAY + HOUR).toISOString(),
        statistic_ids: [POWER_METER.total],
        period: 'hour',
        types: ['change'],
        units: { energy: 'kWh' },
      })
        .then((r) => {
          const rows = r[POWER_METER.total] ?? [];
          this.weekdays.set(
            starts.map((d) => {
              const end = new Date(
                new Date(d).getFullYear(),
                new Date(d).getMonth(),
                new Date(d).getDate() + 1,
              ).getTime();
              return { day: d, rows: rows.filter((x) => x.start >= d && x.start < end) };
            }),
          );
        })
        .catch((e) => this.ha.fail(e));
    }
    // Ohne die Verbraucher (sie kommen mit dem Ergebnis aus HA) waere die Anfrage umsonst
    if (this.known.length) this.fetchLoadDays(day.getTime());
  }

  private async afterTrace(then: () => void) {
    await this.tracing;
    then();
  }

  private fetchLoadDays(day: number) {
    this.loadDaysFor = this.known.map((k) => k.id).join();
    const ids = [...this.known.map((k) => k.id), BASE_ID];
    this.send<Record<string, StatRow[]>>({
      type: 'recorder/statistics_during_period',
      start_time: new Date(day - 366 * DAY).toISOString(),
      statistic_ids: ids.map(statId),
      period: 'day',
      types: ['change'],
    })
      .then((r) =>
        this.loadDays.set(Object.fromEntries(ids.map((id) => [id, r[statId(id)] ?? []]))),
      )
      .catch((e) => this.ha.fail(e));
    const cars = ENERGY.cars.filter((c) => c.chargeW).map((c) => carLoadId(c.name));
    if (!cars.length) return;
    const since = new Date(day);
    since.setDate(1);
    since.setMonth(since.getMonth() - 1);
    this.send<Record<string, StatRow[]>>({
      type: 'recorder/statistics_during_period',
      start_time: since.toISOString(),
      statistic_ids: cars.map(statId),
      period: 'hour',
      types: ['change'],
    })
      .then((r) =>
        this.carHours.set(Object.fromEntries(cars.map((id) => [id, r[statId(id)] ?? []]))),
      )
      .catch((e) => this.ha.fail(e));
  }

  /** Stundenzeilen eines Autos fuer ein ganzes Jahr, erst geholt, wenn jemand den Verlauf oeffnet */
  carYear(id: string, year: number) {
    return this.hourRows(statId(id), new Date(year, 0, 1), new Date(year + 1, 0, 1));
  }

  /** Stundenzeilen einer Statistik (etwa Kilometerstand) in einem Zeitraum */
  hourRows(statistic: string, from: Date, to?: Date): Promise<StatRow[]> {
    return this.send<Record<string, StatRow[]>>({
      type: 'recorder/statistics_during_period',
      start_time: from.toISOString(),
      ...(to ? { end_time: to.toISOString() } : {}),
      statistic_ids: [statistic],
      period: 'hour',
      types: ['change', 'state'],
    }).then((r) => r[statistic] ?? []);
  }

  /** Zustandswechsel mehrerer Entitaeten seit `from`, hoechstens so weit zurueck, wie HA den Verlauf behaelt (10 Tage) */
  stateRows(entity_ids: string[], from: Date): Promise<Record<string, HistoryRow[]>> {
    return this.send({
      type: 'history/history_during_period',
      start_time: from.toISOString(),
      entity_ids,
      minimal_response: true,
      no_attributes: true,
    });
  }

  /**
   * Bereich `from` bis `to` fest einem Verbraucher (oder NO_LOAD) zuordnen. Ersetzt `replace` (die bearbeitete Markierung)
   * und alle, die sich damit ueberschneiden (ausser einer fuer ein anderes Geraet, in der sie ganz liegt oder die sie ganz
   * enthaelt). HA rechnet danach gestern und heute neu und schreibt die Statistik, damit Woche und Monat es auch zeigen.
   */
  async mark(from: number, to: number, load: string, replace: number | null = null) {
    const tr = this.trace();
    if (!tr) return;
    // Gegen das, was in der Stunde davor mindestens lief: tagsueber liegt mehr an als die Grundlast der Nacht
    const before = tr.points.filter((p) => p.t >= from - HOUR && p.t < from);
    const baseW = Math.max(this.base() ?? 0, before.length > 1 ? baseLoad(before, from) : 0);
    const mark = makeMark(
      tr.points.filter((p) => p.t < to),
      from,
      to,
      baseW,
      load,
    );
    // Was die neue Markierung nur am Rand beruehrt, wird gekuerzt statt geloescht (Fernseher ab dem Ende des Herds)
    await this.freshMarks();
    // Liegt eine ganz in der anderen und sind es verschiedene Geraete, liefen beide gleichzeitig (Backofen waehrend der
    // Waschmaschine): beide bleiben, egal welche zuerst markiert wurde
    const rest = this.marks()
      .filter((m) => m.at !== replace)
      .flatMap((m) => {
        if (m.to <= from || m.from >= to) return [m];
        const nested = (m.from <= from && m.to >= to) || (m.from >= from && m.to <= to);
        if (nested && m.load !== load && m.load !== NO_LOAD && load !== NO_LOAD) return [m];
        const [a, b] = m.from < from ? [m.from, from] : [to, m.to];
        return b - a >= 60_000
          ? [
              {
                ...makeMark(
                  tr.points.filter((p) => p.t < b),
                  a,
                  b,
                  baseW,
                  m.load,
                ),
                at: m.at,
              },
            ]
          : [];
      });
    await this.storeMarks([...rest, mark]);
    // Von Hand zugeordnet heisst: sicher dieses Geraet, also auch ein Lauf zum Lernen (in seinen festen Grenzen)
    const lim = this.limits()[load];
    const sample = lim ? runSample(tr.points, from, to, lim.timed ? 0 : lim.lo) : null;
    if (lim && sample && to < Date.now() - 5 * 60_000) {
      await this.addSample(load, {
        ...sample,
        w: Math.round(Math.min(lim.hi, Math.max(lim.lo, sample.w))),
      });
    }
  }

  /** Markierung loeschen, erkannt `at` (wann sie gesetzt wurde) */
  async unmark(at: number) {
    await this.freshMarks();
    await this.storeMarks(this.marks().filter((m) => m.at !== at));
  }

  /**
   * Vor dem Schreiben den Stand aus HA holen: geladen wird sonst nur einmal, und ein lange offener Tab oder ein zweites Geraet
   * schriebe seine alte Liste zurueck und loeschte, was anderswo inzwischen markiert wurde.
   */
  private async freshMarks() {
    const r = await this.send<{ value: LoadMark[] | null }>({
      type: 'frontend/get_system_data',
      key: MARKS_KEY,
    });
    this.marks.set(r.value ?? []);
  }

  private async storeMarks(list: LoadMark[]) {
    const value = [...list].sort((a, b) => a.from - b.from).slice(-MAX_MARKS);
    await this.send({ type: 'frontend/set_system_data', key: MARKS_KEY, value });
    this.marks.set(value);
    // HA rechnet nach der Aenderung neu und schreibt die Statistik; danach Woche und Monat neu lesen
    const day = this.trace()?.day;
    if (day) setTimeout(() => this.fetchLoadDays(day), 15_000);
  }

  /** Leistung von `from` bis jetzt */
  private history(from: number) {
    return this.send<Record<string, HistoryRow[]>>({
      type: 'history/history_during_period',
      start_time: new Date(from).toISOString(),
      entity_ids: [POWER_METER.power],
      minimal_response: true,
      no_attributes: true,
      significant_changes_only: false,
    }).then((r) => {
      const kw =
        this.ha.entity(POWER_METER.power)?.attributes['unit_of_measurement'] === 'kW' ? 1000 : 1;
      // Nicht erreichbar bleibt als NaN drin: daraus werden die Luecken
      return (r[POWER_METER.power] ?? []).map((x) => ({
        t: Math.max(from, rowTime(x)),
        w: Number(x.s) * kw,
      }));
    });
  }

  /**
   * Verlauf seit gestern 0 Uhr. Ist schon einer da, hier oder vom letzten Mal im Browser, nur das Neue seither. Sonst erst die
   * letzten Stunden, danach alles (ein Megabyte). HA liefert den Zustand zum Beginn mit, der die Zeilen ab dort ersetzt.
   */
  private fetchTrace(day: number): Promise<void> {
    // Laeuft schon eine Anfrage, keine zweite: Uebersicht und Energie fragen beim Start beide
    return (this.tracing ??= this.loadTrace(day)
      .catch((e) => this.ha.fail(e))
      .finally(() => (this.tracing = null)));
  }

  private async loadTrace(day: number) {
    const start = day - DAY;
    let old = this.traceFull ? this.trace() : null;
    if (!old) {
      const kept = await storeGet<{ upTo: number; rows: PowerPoint[] }>(TRACE_KEY);
      // Zu alt oder aus der Zukunft (Uhr verstellt): von vorn
      if (kept && kept.upTo > start && kept.upTo <= Date.now())
        old = { day, points: [], gaps: [], ...kept };
    }
    const asked = Date.now();
    if (old && old.upTo > start) {
      this.setTrace(day, asked, joinRows(old.rows, await this.history(old.upTo), start), true);
      return;
    }
    const first = Math.max(start, asked - FIRST_MS);
    this.setTrace(day, asked, await this.history(first), false);
    // Der Rest laeuft weiter, ohne dass jemand darauf wartet
    void this.history(start)
      .then((rows) => {
        const now = this.trace();
        this.setTrace(
          day,
          Math.max(asked, now?.upTo ?? 0),
          joinRows(
            rows,
            (now?.rows ?? []).filter((x) => x.t >= asked),
            start,
          ),
          true,
        );
      })
      .catch((e) => this.ha.fail(e));
  }

  private setTrace(day: number, upTo: number, rows: PowerPoint[], full: boolean) {
    this.traceFull = full;
    this.trace.set({ day, upTo, rows, ...meterGaps(rows) });
    if (!full || Date.now() - this.keptAt < KEEP_MS) return;
    this.keptAt = Date.now();
    void storePut(TRACE_KEY, { upTo, rows });
  }

  /**
   * Feste Grenzen je Geraet aus HA: was darueber oder darunter liegt, war nicht das Geraet allein (das Auto lud unerkannt
   * mit). `lo` ist zugleich die Schwelle fuer den Kern eines Laufs, an dem die Hoehe gemessen wird.
   */
  private limits(): Record<string, { lo: number; hi: number; timed: boolean }> {
    return this.result()?.limits ?? {};
  }

  /**
   * Erkannte Laeufe eines Geraets im Verlauf, die noch nicht gelernt sind, etwa weil nebenher etwas anderes lief. Mit
   * `adopt` uebernimmt man sie von Hand, wenn man weiss, dass es das Geraet war.
   */
  candidates(id: string) {
    const now = Date.now();
    const have = this.learned().loads[id] ?? [];
    const spans = this.shares()?.spans[id] ?? [];
    return spans.filter(
      (x) => x.to < now - 5 * 60_000 && !have.some((y) => Math.abs(y.at - x.from) <= 10 * 60_000),
    );
  }

  /**
   * Was beim Uebernehmen gespeichert wuerde, mit dem Verlauf des Laufs zum Ansehen. Mit Laufzeit aus HA (Trockner) zaehlt,
   * was die Erkennung ihm zugeordnet hat, denn neben ihm lief anderes; sonst die Hoehe des Kerns (ab `core` Watt ueber
   * dem, was vorher lief). Beides in den festen Grenzen des Geraets.
   */
  preview(id: string, from: number, to: number) {
    const tr = this.trace();
    const lim = this.limits()[id];
    const span = this.shares()?.spans[id]?.find((x) => x.from === from);
    if (!tr || !lim || !span) return null;
    const hours = (to - from) / HOUR;
    const given = (span.kwh * 1000) / Math.max(hours, 1 / 60);
    const measured = lim.timed ? null : runSample(tr.points, from, to, lim.lo);
    const w = Math.round(Math.min(lim.hi, Math.max(lim.lo, measured?.w ?? given)));
    const before = tr.points.filter((p) => p.t >= from - 30 * 60_000 && p.t < from);
    const local = before.length > 1 ? baseLoad(before, from) : (this.base() ?? 0);
    const pad = Math.max(5 * 60_000, (to - from) * 0.1);
    return {
      sample: {
        at: from,
        w,
        min: Math.round((to - from) / 6_000) / 10,
        kwh: Math.round(span.kwh * 1000) / 1000,
      },
      from: from - pad,
      to: Math.min(Date.now(), to + pad),
      runFrom: from,
      runTo: to,
      points: tr.points.filter((p) => p.t >= from - pad && p.t <= to + pad),
      local,
      level: local + w,
    };
  }

  /**
   * Lauf von Hand uebernehmen, genau so, wie `preview` ihn zeigt. Liegt dort noch keine Zuordnung, wird er zugleich fest
   * diesem Geraet zugeordnet, wie in „Zuordnen“ auf der Energie-Seite, damit Verlauf und Statistik dasselbe sagen.
   */
  async adopt(id: string, from: number, to: number) {
    const p = this.preview(id, from, to);
    if (!p) return;
    await this.addSample(id, p.sample);
    // Nur zuordnen, wo noch nichts von Hand steht: eine Zuordnung ersetzt alle, die sie beruehrt (die Station waescht
    // ihre Mopps auch, waehrend die Waschmaschine schleudert)
    if (!this.marks().some((m) => m.to > from && m.from < to)) await this.mark(from, to, id);
  }

  private async addSample(id: string, sample: RunSample) {
    await this.freshLearned();
    const cur = this.learned();
    const skip = {
      ...(cur.skip ?? {}),
      [id]: (cur.skip?.[id] ?? []).filter((x) => Math.abs(x - sample.at) > 10 * 60_000),
    };
    await this.storeLearned({
      ...cur,
      loads: { ...cur.loads, [id]: addSamples(cur.loads[id] ?? [], [sample], 20, 10 * 60_000) },
      skip,
    });
  }

  /** Wie bei den Markierungen: vor dem Schreiben den Stand aus HA, damit ein anderes Geraet nichts Gelerntes zuruecksetzt */
  private async freshLearned() {
    const r = await this.send<{ value: Learned | null }>({
      type: 'frontend/get_system_data',
      key: LEARN_KEY,
    });
    if (r.value)
      this.learned.set({
        loads: r.value.loads ?? {},
        lamps: r.value.lamps ?? {},
        skip: r.value.skip ?? {},
      });
  }

  private async storeLearned(value: Learned) {
    await this.send({ type: 'frontend/set_system_data', key: LEARN_KEY, value });
    this.learned.set(value);
  }

  /**
   * Gelerntes eines Geraets oder einer Lampe vergessen, danach gelten wieder die festen Werte. Die Laeufe von gestern und
   * heute kommen beim naechsten Lernen wieder, sie sind ja sauber; nur einzeln entfernte bleiben draussen.
   */
  async forget(id: string) {
    await this.freshLearned();
    const cur = this.learned();
    const loads = { ...cur.loads };
    const lampsLearned = { ...cur.lamps };
    delete loads[id];
    delete lampsLearned[id];
    await this.storeLearned({ ...cur, loads, lamps: lampsLearned });
  }

  /** Einen Lauf oder Schaltvorgang (`at`) entfernen und merken, dass er nicht wieder gelernt wird */
  async forgetSample(id: string, at: number) {
    await this.freshLearned();
    const cur = this.learned();
    const drop = <T extends { at: number }>(xs: T[] | undefined) =>
      (xs ?? []).filter((x) => x.at !== at);
    const loads = cur.loads[id] ? { ...cur.loads, [id]: drop(cur.loads[id]) } : cur.loads;
    const lampsLearned = cur.lamps[id] ? { ...cur.lamps, [id]: drop(cur.lamps[id]) } : cur.lamps;
    const skip = { ...(cur.skip ?? {}), [id]: [...(cur.skip?.[id] ?? []), at].slice(-50) };
    await this.storeLearned({ loads, lamps: lampsLearned, skip });
  }

  /** Freie Profile speichern */
  async saveFreeLoads(list: FreeLoad[]) {
    await this.send({ type: 'frontend/set_system_data', key: FREE_KEY, value: list });
    this.freeLoads.set(list);
  }
}
