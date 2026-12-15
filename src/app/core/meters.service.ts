import { Injectable, effect, inject, signal } from '@angular/core';
import { CostSettings, DEFAULT_COSTS, HEATING_WEATHER, METERS, Meter } from './config';
import { HassService } from './hass.service';
import { MonthWeather, Reading, withSums } from './meters.calc';
import { powerTariffs } from './power.calc';

const DAY = 86_400_000;
const COSTS_KEY = 'wohnung_nebenkosten';
/** Sicherung, solange eine Zaehlerreihe neu geschrieben wird: HA kann einzelne Zeilen nicht loeschen, nur die ganze Reihe */
const REWRITE_KEY = 'wohnung_ablesung_sicherung';

/**
 * Abgelesene Zaehlerstaende als externe Statistik in HA. Pro Ablesung eine Stundenzeile mit
 * `state` (Zaehlerstand) und `sum` (Verbrauch seit der ersten Ablesung). Faellt der Stand,
 * wurde der Zaehler getauscht und der neue zaehlt ab 0. Bei jeder Aenderung wird die ganze Reihe
 * neu berechnet und importiert, so duerfen Ablesungen auch nachtraeglich dazwischen kommen.
 */
@Injectable({ providedIn: 'root' })
export class MetersService {
  private readonly ha = inject(HassService);
  readonly readings = signal<Record<string, Reading[]>>({});
  readonly loaded = signal(false);
  /** Preise und feste Posten, systemweit in HA gespeichert (frontend system data), sonst Startwerte. */
  readonly costs = signal<CostSettings>(DEFAULT_COSTS);
  /** Aussentemperatur je Monat (JJJJ-MM), erst geladen, wenn die Heizung angetippt wird */
  readonly weather = signal<Record<string, MonthWeather>>({});
  private weatherRequested = false;
  private loading = false;

  constructor() {
    effect(() => {
      if (this.ha.ready() && !this.loaded() && !this.loading) void this.load();
    });
  }

  private send<T>(msg: Record<string, unknown>): Promise<T> {
    return this.ha.hass()!.connection.sendMessagePromise<T>(msg);
  }

  async load() {
    this.loading = true;
    try {
      await this.finishRewrite();
      const res = await this.send<Record<string, { start: number; state: number; sum: number }[]>>({
        type: 'recorder/statistics_during_period', start_time: '2020-01-01T00:00:00Z',
        statistic_ids: METERS.map((m) => m.id), period: 'hour', types: ['state', 'sum'],
      });
      const out: Record<string, Reading[]> = {};
      for (const m of METERS) out[m.id] = (res[m.id] ?? []).map((r) => ({ t: r.start, state: r.state, sum: r.sum }));
      this.readings.set(out);
      const stored = await this.send<{ value: CostSettings | null }>({ type: 'frontend/get_system_data', key: COSTS_KEY }).catch(() => null);
      if (stored?.value) this.costs.set({ ...DEFAULT_COSTS, ...stored.value, power: { tariffs: powerTariffs(stored.value.power) } });
      this.loaded.set(true);
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.loading = false;
    }
  }

  /** Speichert die Staende eines Ablesetags (12 Uhr), leere Felder bleiben unveraendert. */
  async save(day: Date, values: Record<string, number>) {
    const t = new Date(day.getFullYear(), day.getMonth(), day.getDate(), 12).getTime();
    for (const m of METERS) {
      const v = values[m.id];
      if (v === undefined || Number.isNaN(v)) continue;
      const rest = (this.readings()[m.id] ?? []).filter((r) => r.t !== t);
      await this.write(m, [...rest, { t, state: v, sum: 0 }]);
    }
  }

  /** Tageswerte aus dem Wetterarchiv von Open-Meteo, zu Monaten zusammengefasst. */
  async loadWeather() {
    if (this.weatherRequested) return;
    this.weatherRequested = true;
    const { latitude, longitude, heatingLimit } = HEATING_WEATHER;
    const day = (d: Date) => d.toISOString().slice(0, 10);
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${latitude}&longitude=${longitude}`
      + `&start_date=${day(new Date(Date.now() - 800 * DAY))}&end_date=${day(new Date(Date.now() - DAY))}`
      + '&daily=temperature_2m_mean&timezone=Europe%2FBerlin';
    try {
      const { daily } = await (await fetch(url)).json() as { daily: { time: string[]; temperature_2m_mean: (number | null)[] } };
      const sums: Record<string, { total: number; days: number; hdd: number }> = {};
      daily.time.forEach((t, i) => {
        const v = daily.temperature_2m_mean[i];
        if (v === null) return;
        const m = (sums[t.slice(0, 7)] ??= { total: 0, days: 0, hdd: 0 });
        m.total += v; m.days++; m.hdd += Math.max(0, heatingLimit - v);
      });
      const out: Record<string, MonthWeather> = {};
      for (const [k, m] of Object.entries(sums)) out[k] = { mean: m.total / m.days, hdd: m.hdd };
      this.weather.set(out);
    } catch {
      this.weatherRequested = false;
    }
  }

  async saveCosts(costs: CostSettings) {
    await this.send({ type: 'frontend/set_system_data', key: COSTS_KEY, value: costs });
    this.costs.set(costs);
  }

  /** Loeschen heisst bei HA: ganze Reihe leeren und neu schreiben. Bricht das ab, stellt der naechste Start sie aus der Sicherung wieder her. */
  async remove(meter: Meter, t: number) {
    const rest = (this.readings()[meter.id] ?? []).filter((r) => r.t !== t);
    await this.send({ type: 'frontend/set_system_data', key: REWRITE_KEY, value: { id: meter.id, points: rest } });
    await this.send({ type: 'recorder/clear_statistics', statistic_ids: [meter.id] });
    await this.write(meter, rest);
    await this.send({ type: 'frontend/set_system_data', key: REWRITE_KEY, value: null });
  }

  private async finishRewrite() {
    const { value } = await this.send<{ value: { id: string; points: Reading[] } | null }>({ type: 'frontend/get_system_data', key: REWRITE_KEY });
    const meter = METERS.find((m) => m.id === value?.id);
    if (!value || !meter || !this.ha.isAdmin()) return;
    await this.write(meter, value.points);
    await this.send({ type: 'frontend/set_system_data', key: REWRITE_KEY, value: null });
  }

  private async write(meter: Meter, points: Reading[]) {
    const list = withSums(points);
    if (!list.length) {
      this.readings.update((r) => ({ ...r, [meter.id]: list }));
      return;
    }
    await this.send({
      type: 'recorder/import_statistics',
      metadata: {
        has_sum: true, mean_type: 0, name: meter.name, source: 'wohnung', statistic_id: meter.id,
        unit_of_measurement: meter.unit, unit_class: meter.unit === 'kWh' ? 'energy' : 'volume',
      },
      stats: list.map((r) => ({ start: new Date(r.t).toISOString(), state: r.state, sum: r.sum })),
    });
    // Erst nach der Antwort von HA: was hier steht, ist auch gespeichert
    this.readings.update((r) => ({ ...r, [meter.id]: list }));
  }
}
