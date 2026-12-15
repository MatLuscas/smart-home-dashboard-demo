import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ViewEncapsulation,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { HistoryRow, rowTime } from '../../core/history';
import { ENERGY } from '../../core/config';
import { decimal } from '../../shared/utils/format';
import { HassService } from '../../core/hass.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { PowerService, carLoadId } from '../../core/power.service';
import { chargeSessions } from '../../core/power.calc';
import { PowerComponent } from './power/power.component';
import { UtilitiesComponent } from './utilities/utilities.component';

type Section = 'power' | 'car' | 'costs';

/** Verbrauch eines Autos je 100 km, bis die Autos selbst in HA sind */
const KWH_PER_100KM = 17;
const euro = (v: number) => `${decimal(v, 2)} €`;
const DAY = 86_400_000;

type CarRange = 'day' | 'week' | 'month';

/**
 * Energie in drei Reitern: Strom (IOmeter, Tarif), Auto (Autos, Wallbox, Kosten) und Nebenkosten (Abrechnung und Zaehler).
 * Autos und Wallbox sind Platzhalter, bis in config.ts Entitaeten eingetragen sind. Kosten rechnen mit dem Strompreis aus dem Strom-Teil.
 */
@Component({
  selector: 'wd-energy',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, PowerComponent, UtilitiesComponent],
  templateUrl: './energy.component.html',
  styleUrl: './energy.component.scss',
})
export class EnergyComponent {
  protected readonly ha = inject(HassService);
  protected readonly sections: { id: Section; label: string }[] = [
    { id: 'power', label: 'Strom' },
    { id: 'car', label: 'Auto' },
    { id: 'costs', label: 'Nebenkosten' },
  ];
  protected readonly section = signal<Section>('power');
  /** Preis je kWh: eigener Tarif, sonst aus der Kostenstatistik von HA */
  private readonly power = inject(PowerService);
  protected readonly carRanges: { id: CarRange; label: string }[] = [
    { id: 'day', label: 'Tag' },
    { id: 'week', label: 'Woche' },
    { id: 'month', label: 'Monat' },
  ];
  /** Balken der Autos je Tag (14 Tage), Woche (8 Wochen) oder Monat (6 Monate) */
  protected readonly carRange = signal<CarRange>('month');
  private readonly kwhPrice = this.power.price;

  protected readonly hasCharge = computed(() => Object.values(this.charge()).some(Boolean));
  protected readonly per100 = computed(() => decimal(KWH_PER_100KM * this.kwhPrice(), 2));

  /**
   * Laden je Auto: der laufende Tag, die Woche oder der Monat, Balken dafuer und die letzten Ladevorgaenge. Fruehere Tage
   * aus der Statistik, die die Strom-Ansicht schreibt, heute live aus dem Verlauf wie dort. Geschaetzt aus dem Leistungsverlauf, gemessen an der Steckdose samt Ladeverlust.
   */
  protected readonly charge = computed(() => {
    const p = this.kwhPrice();
    const days = this.power.loadDays();
    const hours = this.power.carHours();
    const range = this.carRange();
    const now = new Date();
    const day0 = new Date(now);
    day0.setHours(0, 0, 0, 0);
    // Zeitraeume als [Beginn, Ende), der letzte ist der laufende
    const periods: { from: number; to: number; name: string; title: string }[] = [];
    // Strich wie bei Strom: Tage vor jedem Montag, Wochen bei neuem Monat, Monate bei neuem Jahr
    const newBlock = (t: number, prev: number) => {
      const d = new Date(t);
      const p = new Date(prev);
      if (range === 'day') return d.getDay() === 1;
      if (range === 'week') return d.getMonth() !== p.getMonth();
      return d.getFullYear() !== p.getFullYear();
    };
    if (range === 'day') {
      for (let k = 13; k >= 0; k--) {
        const d = new Date(day0);
        d.setDate(d.getDate() - k);
        const e = new Date(d);
        e.setDate(e.getDate() + 1);
        periods.push({
          from: d.getTime(),
          to: e.getTime(),
          name: d.toLocaleDateString('de-DE', { weekday: 'narrow' }),
          title: k ? d.toLocaleDateString('de-DE', { weekday: 'long' }) : 'Heute',
        });
      }
    } else if (range === 'week') {
      const monday = new Date(day0);
      monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
      for (let k = 7; k >= 0; k--) {
        const d = new Date(monday);
        d.setDate(d.getDate() - 7 * k);
        const e = new Date(d);
        e.setDate(e.getDate() + 7);
        periods.push({
          from: d.getTime(),
          to: e.getTime(),
          name: `KW ${isoWeek(d)}`,
          title: k ? `KW ${isoWeek(d)}` : 'Diese Woche',
        });
      }
    } else {
      for (let k = 5; k >= 0; k--) {
        const d = new Date(now.getFullYear(), now.getMonth() - k, 1);
        const e = new Date(now.getFullYear(), now.getMonth() - k + 1, 1);
        periods.push({
          from: d.getTime(),
          to: e.getTime(),
          name: d.toLocaleDateString('de-DE', { month: 'short' }),
          title: d.toLocaleDateString('de-DE', { month: 'long' }),
        });
      }
    }
    const out: Record<
      string,
      {
        kwh: string;
        cost: string;
        count: string;
        avg: string;
        per100: string;
        label: string;
        consumption: string;
        barsLabel: string;
        bars: {
          key: number;
          name: string;
          value: string;
          level: number;
          now: boolean;
          sep: boolean;
        }[];
        sessions: { key: number; day: string; time: string; kwh: string; cost: string }[];
      }
    > = {};
    const hm = (t: number) =>
      new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const live = this.power.loads();
    for (const c of ENERGY.cars.filter((x) => x.chargeW)) {
      const id = carLoadId(c.name);
      // Heute live wie in der Strom-Ansicht, die Statistik hat nur volle Stunden und kommt alle zehn Minuten
      const liveCar = live.find((l) => l.id === id);
      const todayHours = liveCar?.hours ?? new Array<number>(24).fill(0);
      const spans = liveCar?.spans ?? [];
      const today = day0.getTime();
      const rows = [
        ...(days[id] ?? []).filter((r) => r.start < today),
        { start: today, end: today + DAY, change: todayHours.reduce((a, v) => a + v, 0) },
      ];
      const values = periods.map((q) =>
        rows
          .filter((r) => r.start >= q.from && r.start < q.to)
          .reduce((a, r) => a + Math.max(0, r.change ?? 0), 0),
      );
      const peak = Math.max(1, ...values);
      const current = periods[periods.length - 1];
      const kwh = values[values.length - 1];
      const sessions = chargeSessions([
        ...(hours[id] ?? []).filter((r) => r.start < today),
        ...todayHours.map((v, h) => ({
          start: today + h * 3_600_000,
          end: today + (h + 1) * 3_600_000,
          change: v,
        })),
      ]);
      const mine = sessions.filter((x) => x.to > current.from);
      out[c.name] = {
        label: current.title,
        kwh: `≈ ${decimal(kwh, 1)} kWh`,
        cost: euro(kwh * p),
        count: String(mine.length),
        avg: mine.length
          ? `Ø ${decimal(mine.reduce((a, x) => a + x.kwh, 0) / mine.length, 1)} kWh`
          : '',
        per100: euro(KWH_PER_100KM * p),
        consumption: `${KWH_PER_100KM} kWh`,
        barsLabel: periods.map((q, i) => `${q.title} ${Math.round(values[i])} kWh`).join(', '),
        bars: periods.map((q, i) => ({
          key: q.from,
          name: q.name,
          now: i === periods.length - 1,
          sep: i > 0 && newBlock(q.from, periods[i - 1].from),
          value: values[i] >= 0.5 ? String(Math.round(values[i])) : '',
          level: (values[i] / peak) * 100,
        })),
        sessions: sessions.slice(0, 4).map((x) => {
          // Die Statistik kennt nur volle Stunden; in den letzten 24 Stunden steht die genaue Zeit im Verlauf
          const exact = spans.find((r) => r.to > x.from && r.from < x.to);
          const from = exact?.from ?? x.from;
          const to = exact?.to ?? x.to;
          return {
            key: x.from,
            day: new Date(from).toLocaleDateString('de-DE', {
              weekday: 'short',
              day: 'numeric',
              month: 'numeric',
            }),
            time: `${hm(from)}–${Date.now() - to < 2 * 60_000 ? 'jetzt' : hm(to)}`,
            kwh: `≈ ${decimal(x.kwh, 1)} kWh`,
            cost: euro(x.kwh * p),
          };
        }),
      };
    }
    return out;
  });

  protected readonly cars = computed(() =>
    ENERGY.cars.map((c) => {
      const soc = Number(this.ha.value(c.soc));
      const connected = !!c.soc && this.ha.available(c.soc);
      const has = (id?: string): id is string => !!id && this.ha.available(id);
      const climateOn = has(c.climate) && this.ha.value(c.climate) !== 'off';
      const target = Number(this.ha.entity(c.climate)?.attributes['temperature']);
      const inside = Number(this.ha.entity(c.climate)?.attributes['current_temperature']);
      const charging = !!c.charging && this.ha.isOn(c.charging);
      const end = has(c.chargeEnd) ? new Date(this.ha.value(c.chargeEnd)) : null;
      const where = this.ha.value(c.location);
      return {
        name: c.name,
        owner: c.owner,
        connected,
        soc: Math.round(soc),
        charging,
        range: has(c.range) ? `${Math.round(Number(this.ha.value(c.range)))} km` : '–',
        climateEntity: has(c.climate) ? c.climate : '',
        climateOn,
        target: Number.isFinite(target) ? target : null,
        targetLabel: Number.isFinite(target) ? `${decimal(target, target % 1 ? 1 : 0)} °` : '',
        climate: !c.climate
          ? '–'
          : climateOn
            ? Number.isFinite(inside)
              ? `An · ${decimal(inside, 1)} °C`
              : 'An'
            : 'Aus',
        lockEntity: c.lock,
        unlocked: !!c.lock && this.ha.value(c.lock) === 'unlocked',
        lock: c.lock ? (this.ha.value(c.lock) === 'locked' ? 'Zu' : 'Offen') : '–',
        doorsOpen: has(c.doors) && this.ha.isOn(c.doors),
        doors: has(c.doors) ? (this.ha.isOn(c.doors) ? 'Offen' : 'Zu') : '',
        location: has(c.location)
          ? where === 'home'
            ? 'Zuhause'
            : where === 'not_home'
              ? 'Unterwegs'
              : where
          : '',
        power:
          charging && has(c.chargePower)
            ? `${decimal(Number(this.ha.value(c.chargePower)), 1)} kW`
            : '',
        full:
          charging && end && !Number.isNaN(end.getTime())
            ? `Voll um ${end.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`
            : '',
        limitEntity: has(c.chargeLimit) ? c.chargeLimit : '',
        limit: Math.round(Number(this.ha.value(c.chargeLimit ?? ''))),
        switchEntity: has(c.chargeSwitch) ? c.chargeSwitch : '',
        switchOn: has(c.chargeSwitch) && this.ha.isOn(c.chargeSwitch),
        image: c.image ?? '',
        odometer: has(c.odometer)
          ? `${Math.round(Number(this.ha.value(c.odometer))).toLocaleString('de-DE')} km`
          : '',
        plugged: charging || (has(c.chargeSwitch) && this.ha.isOn(c.chargeSwitch)),
        socTone: soc < 10 ? 'red' : soc < 20 ? 'amber' : 'green',
        inside: Number.isFinite(inside) ? `${decimal(inside, 1)} °C` : '',
        curve: this.curve()[c.name] ?? null,
        actions: (c.actions ?? [])
          // Ein button steht bis zum ersten Druck auf unknown, das zaehlt als da
          .filter((a) => !!this.ha.entity(a.entity) && this.ha.value(a.entity) !== 'unavailable')
          .map((a) => ({
            ...a,
            toggle: a.entity.startsWith('switch.'),
            on: a.entity.startsWith('switch.') && this.ha.isOn(a.entity),
          })),
      };
    }),
  );
  protected readonly limits = [80, 90, 100];

  /** Jede Minute: Ladekurve und Fahrten neu lesen */
  private readonly minute = signal(Date.now());
  /** Ladeleistung seit Beginn des Ladens je Auto, aus dem Verlauf */
  private readonly curveRows = signal<Record<string, { t: number; kw: number }[]>>({});
  /** Gefahrene km je Tag je Auto aus der Statistik des Kilometerstands */
  private readonly kmRows = signal<Record<string, { start: number; km: number }[]>>({});
  /** Laufende Ladevorgaenge als Schluessel: aendert sich nur, wenn eins beginnt oder endet */
  private readonly chargeStarts = computed(() =>
    ENERGY.cars
      .filter((c) => c.charging && c.chargePower && this.ha.isOn(c.charging))
      .map((c) => `${c.name}|${Date.parse(this.ha.entity(c.charging)?.last_changed ?? '')}`)
      .join(';'),
  );

  constructor() {
    const timer = setInterval(() => this.minute.set(Date.now()), 60_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
    effect(() => {
      const key = this.chargeStarts();
      this.minute();
      if (this.ha.ready()) untracked(() => void this.loadCurves(key));
    });
    effect(() => {
      const t = this.minute();
      if (!this.ha.ready()) return;
      const empty = !Object.keys(untracked(this.kmRows)).length;
      if (empty || Math.floor(t / 60_000) % 10 === 0) untracked(() => void this.loadKm());
    });
  }

  private async loadCurves(key: string) {
    const hass = this.ha.hass();
    if (!hass || !key) return this.curveRows.set({});
    const out: Record<string, { t: number; kw: number }[]> = {};
    for (const part of key.split(';')) {
      const [name, start] = part.split('|');
      const c = ENERGY.cars.find((x) => x.name === name);
      const from = Number(start);
      if (!c?.chargePower || !Number.isFinite(from)) continue;
      const res = await hass.connection.sendMessagePromise<Record<string, HistoryRow[]>>({
        type: 'history/history_during_period',
        start_time: new Date(from).toISOString(),
        entity_ids: [c.chargePower],
        minimal_response: true,
        no_attributes: true,
        significant_changes_only: false,
      });
      out[name] = (res[c.chargePower] ?? [])
        .map((r) => ({ t: Math.max(from, rowTime(r)), kw: Number(r.s) }))
        .filter((r) => Number.isFinite(r.kw));
    }
    this.curveRows.set(out);
  }

  private async loadKm() {
    const hass = this.ha.hass();
    const cars = ENERGY.cars.filter((c) => c.odometer);
    if (!hass || !cars.length) return;
    const day0 = new Date();
    day0.setHours(0, 0, 0, 0);
    const res = await hass.connection.sendMessagePromise<
      Record<string, { start: number; change?: number | null }[]>
    >({
      type: 'recorder/statistics_during_period',
      start_time: new Date(day0.getTime() - 6 * DAY).toISOString(),
      statistic_ids: cars.map((c) => c.odometer!),
      period: 'day',
      types: ['change'],
    });
    const out: Record<string, { start: number; km: number }[]> = {};
    for (const c of cars)
      out[c.name] = (res[c.odometer!] ?? []).map((r) => ({
        start: r.start,
        km: Math.max(0, r.change ?? 0),
      }));
    this.kmRows.set(out);
  }

  /** Ladekurve als Linie und Flaeche (Breite 200, Hoehe 48), mit dem jetzigen Wert am Ende */
  private readonly curve = computed(() => {
    const out: Record<string, { line: string; area: string; peak: string; label: string }> = {};
    for (const c of ENERGY.cars) {
      const rows = this.curveRows()[c.name];
      if (!rows?.length || !c.chargePower || !c.charging || !this.ha.isOn(c.charging)) continue;
      const now = Date.now();
      const pts = [...rows, { t: now, kw: Number(this.ha.value(c.chargePower)) || 0 }];
      const from = pts[0].t;
      const span = Math.max(60_000, now - from);
      const top = Math.max(11, ...pts.map((x) => x.kw)) * 1.1;
      const x = (t: number) => ((t - from) / span) * 200;
      const y = (kw: number) => 48 - (kw / top) * 46;
      // Stufen: die Leistung gilt bis zum naechsten Wert
      let line = `M0 ${y(pts[0].kw).toFixed(1)}`;
      for (let i = 1; i < pts.length; i++) {
        line += ` H${x(pts[i].t).toFixed(1)} V${y(pts[i].kw).toFixed(1)}`;
      }
      line += ' H200';
      const peak = Math.max(...pts.map((p) => p.kw));
      const mins = Math.round(span / 60_000);
      out[c.name] = {
        line,
        area: `${line} V48 H0 Z`,
        peak: `${decimal(peak, 1)} kW`,
        label: `Seit ${mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`}`,
      };
    }
    return out;
  });

  /** Fahrten je Tag: km aus dem Kilometerstand, kWh mit dem Verbrauch je 100 km, Kosten zum Strompreis */
  protected readonly trips = computed(() => {
    const p = this.kwhPrice();
    return ENERGY.cars
      .filter((c) => this.kmRows()[c.name]?.length)
      .map((c) => {
        const rows = [...this.kmRows()[c.name]].sort((a, b) => b.start - a.start).slice(0, 7);
        const peak = Math.max(1, ...rows.map((r) => r.km));
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        const km = rows.reduce((a, r) => a + r.km, 0);
        const kwh = (km * KWH_PER_100KM) / 100;
        return {
          name: c.name,
          km: `${Math.round(km).toLocaleString('de-DE')} km`,
          kwh: `${decimal(kwh, 1)} kWh`,
          cost: euro(kwh * p),
          days: rows.map((r) => {
            const e = (r.km * KWH_PER_100KM) / 100;
            return {
              key: r.start,
              day:
                r.start === today.getTime()
                  ? 'Heute'
                  : new Date(r.start).toLocaleDateString('de-DE', {
                      weekday: 'short',
                      day: 'numeric',
                      month: 'numeric',
                    }),
              km: `${Math.round(r.km)} km`,
              level: (r.km / peak) * 100,
              kwh: r.km ? `${decimal(e, 1)} kWh` : '–',
              cost: r.km ? euro(e * p) : '–',
            };
          }),
        };
      });
  });
  /** Liefert ein Auto seine Ladeleistung selbst, steht die Wallbox dort mit drin und braucht keine eigene Karte */
  protected readonly carCharging = computed(() =>
    ENERGY.cars.some((c) => !!c.chargePower && this.ha.available(c.chargePower)),
  );

  protected action(a: { entity: string; toggle: boolean; on: boolean }) {
    if (a.toggle) void this.ha.call('switch', a.on ? 'turn_off' : 'turn_on', a.entity);
    else void this.ha.call('button', 'press', a.entity);
  }

  /** Vorklimatisieren an oder aus; die Zieltemperatur bleibt, wie sie im Auto steht */
  protected climate(id: string, on: boolean) {
    void this.ha.call('climate', on ? 'turn_off' : 'turn_on', id);
  }

  protected setTarget(id: string, value: number) {
    void this.ha.call('climate', 'set_temperature', id, {
      temperature: Math.min(28, Math.max(16, value)),
    });
  }

  protected readonly wallbox = computed(() => {
    const w = ENERGY.wallbox;
    const connected = !!w.power && this.ha.available(w.power);
    const today = Number(this.ha.value(w.energyToday)) || 0;
    return {
      connected,
      power: connected ? `${decimal(Number(this.ha.value(w.power)), 1)} kW` : '–',
      today: `${decimal(today, 1)} kWh`,
      cost: `${decimal(today * this.kwhPrice(), 2)} €`,
    };
  });
}

/** Kalenderwoche nach ISO 8601 */
function isoWeek(d: Date) {
  const t = new Date(d);
  t.setHours(0, 0, 0, 0);
  t.setDate(t.getDate() + 3 - ((t.getDay() + 6) % 7));
  const jan4 = new Date(t.getFullYear(), 0, 4);
  return 1 + Math.round(((t.getTime() - jan4.getTime()) / DAY - 3 + ((jan4.getDay() + 6) % 7)) / 7);
}
