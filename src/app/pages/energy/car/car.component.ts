import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { ENERGY } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { PowerService, carLoadId } from '../../../core/power.service';
import { BrandComponent } from '../../../shared/components/brand/brand.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { PlateComponent } from '../../../shared/components/plate/plate.component';
import { SwapDirective } from '../../../shared/directives/swap.directive';
import { decimal } from '../../../shared/utils/format';
import { CarDatesService } from './car-dates.service';
import { CarDatesComponent } from './car-dates/car-dates.component';
import { CarActionsComponent } from './car-actions/car-actions.component';
import { CarChargeComponent } from './car-charge/car-charge.component';
import { CarClimateComponent } from './car-climate/car-climate.component';
import { CarPartComponent } from './car-part/car-part.component';
import { CarHistoryComponent } from './car-history/car-history.component';
import { ChargeRow, TripRow, TripUse, chargeEnd, earlyCharge, kmText, levelTone, sessionsIn, tripDays, tripUse, tripWeek } from './car.calc';

type Car = (typeof ENERGY.cars)[number];

const HOUR = 3_600_000;
const euro = (v: number) => `${decimal(v, 2)} €`;
const hm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

const useText = (u: TripUse | undefined) => (u
  ? [u.kwh >= 0.05 ? `${decimal(u.kwh, 1)} kWh` : '', u.fuel >= 0.05 ? `${decimal(u.fuel, 1)} l` : ''].filter(Boolean).join(' · ') : '');

/**
 * Ein Auto: Bild mit Fuellstaenden, Laden im laufenden Monat und die Wallbox. Nur was HA kennt, steht da; ein Auto ohne
 * Entitaeten und ohne Ladedaten ist ein Platzhalter.
 */
@Component({
  selector: 'wd-car',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BrandComponent, IconComponent, PlateComponent, SwapDirective, CarActionsComponent, CarChargeComponent, CarClimateComponent, CarDatesComponent, CarHistoryComponent, CarPartComponent],
  templateUrl: './car.component.html',
  styleUrl: './car.component.scss',
})
export class CarComponent {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly power = inject(PowerService);
  protected readonly todo = inject(CarDatesService);
  readonly car = input.required<Car>();

  private number(id: string | undefined) {
    if (!id || !this.ha.available(id)) return null;
    const v = Number(this.ha.value(id));
    return isNaN(v) ? null : v;
  }
  private km(id: string | undefined) {
    const v = this.number(id);
    return v === null ? '' : `${Math.round(v).toLocaleString('de-DE')} km`;
  }

  protected readonly image = computed(() => this.car().image ?? '');
  private readonly live = computed(() => this.power.loads().find((l) => l.id === carLoadId(this.car().name)));
  protected readonly charging = computed(() => {
    const c = this.car();
    if (c.charging && this.ha.available(c.charging)) return this.ha.isOn(c.charging);
    const now = this.data.now().getTime();
    return !!this.live()?.spans.some((s) => s.to > now - 2 * 60_000) || this.early() !== null;
  });
  /** Laden, das die Strom-Erkennung noch nicht zugeordnet hat: Beginn */
  private readonly early = computed(() =>
    earlyCharge(this.power.pending(), carLoadId(this.car().name), this.number(this.car().soc), this.data.now().getTime()));
  /** „≈ 17:30“, solange geladen wird */
  protected readonly full = computed(() => {
    const c = this.car();
    if (!this.charging()) return '';
    // Meldet das Auto selbst, wann es fertig ist, gilt das
    const told = Date.parse(this.ha.value(c.chargeEnd ?? ''));
    if (!isNaN(told)) return `≈ ${hm(told)}`;
    const now = this.data.now().getTime();
    const from = this.early() ?? this.live()?.spans.at(-1)?.from;
    const e = this.ha.entity(c.soc);
    if (from === undefined || !e) return '';
    // Das Auto meldet mit Verzoegerung; `data_captured_at` sagt, von wann der Stand wirklich ist
    const socAt = Date.parse(String(e.attributes['data_captured_at'] ?? e.last_changed));
    const end = chargeEnd({ soc: this.number(c.soc), socAt, from, watts: c.chargeW ?? 0, batteryKwh: c.batteryKwh }, now);
    return end === null ? '' : `≈ ${hm(Math.round(end / 300_000) * 300_000)}`;
  });
  protected readonly fullLabel = computed(() => ((this.number(this.car().chargeLimit) ?? 100) < 100 ? 'Ziel erreicht' : 'Voll geladen'));
  protected readonly levels = computed(() => {
    const c = this.car();
    return [
      { id: 'soc', name: 'Akku', icon: 'plug', value: this.number(c.soc), range: this.km(c.range), charging: this.charging() },
      { id: 'fuel', name: 'Tank', icon: 'fuel', value: this.number(c.fuel), range: this.km(c.fuelRange), charging: false },
    ].flatMap((l) => (l.value === null ? [] : [{ ...l, value: Math.round(l.value), tone: levelTone(l.value) }]));
  });
  /** Laden am Akkubalken: Schalter, Ziel und Leistung, soweit das Auto sie kennt */
  protected readonly control = computed(() => {
    const c = this.car();
    const has = (id: string | undefined): id is string => !!id && this.ha.available(id);
    if (!has(c.chargeSwitch)) return null;
    const goal = this.number(c.chargeLimit);
    const kw = this.number(c.chargePower) ?? 0;
    return { id: c.chargeSwitch, on: this.ha.isOn(c.chargeSwitch), goal: goal === null ? null : Math.round(goal), power: kw > 0 ? `${decimal(kw, 1)} kW` : '' };
  });
  protected toggleCharge() {
    const k = this.control();
    if (k) void this.ha.call('switch', k.on ? 'turn_off' : 'turn_on', k.id);
  }

  protected readonly odometerKm = computed(() => this.number(this.car().odometer));
  protected readonly odometer = computed(() => this.km(this.car().odometer));

  private readonly tripRows = signal<{ id: string; rows: TripRow[] }>({ id: '', rows: [] });
  private readonly tripUse = signal<{ id: string; days: Map<number, TripUse> }>({ id: '', days: new Map() });
  /** Alle zehn Minuten neu, die Statistik kommt stuendlich */
  private readonly tick = computed(() => Math.floor(this.data.now().getTime() / 600_000));
  private readonly odometerId = computed(() => (this.ha.ready() ? this.car().odometer : undefined));
  /** Haengt nur an Uhr und Auto: Was die Abfrage selbst liest, darf sie nicht neu ausloesen */
  private readonly loadTrips = effect(() => {
    this.tick();
    const id = this.odometerId();
    if (id) untracked(() => this.fetchTrips(id));
  });

  private fetchTrips(id: string) {
    const now = new Date();
    this.power.hourRows(id, new Date(now.getFullYear(), now.getMonth(), now.getDate() - 13))
      .then((rows) => { if (this.car().odometer === id) this.tripRows.set({ id, rows }); })
      .catch(() => { /* naechster Versuch in zehn Minuten, die Karte behaelt ihren Stand */ });
    const trip = this.car().trip;
    if (!trip) return;
    const from = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
    this.power.stateRows(Object.values(trip), from)
      .then((r) => {
        const rows = { start: r[trip.start] ?? [], km: r[trip.km] ?? [], kwh: r[trip.kwh] ?? [], fuel: r[trip.fuel] ?? [] };
        if (this.car().odometer === id) this.tripUse.set({ id, days: tripUse(rows, from.getTime()) });
      })
      .catch(() => { /* wie oben */ });
  }

  /** km je Tag, heute zuerst; null ohne Kilometerstand */
  protected readonly trips = computed(() => {
    const { id, rows } = this.tripRows();
    if (!id || id !== this.car().odometer) return null;
    const days = tripDays(rows, this.odometerKm(), this.data.now(), 14);
    if (!days.length) return null;
    const week = tripWeek(days);
    const shown = days.slice(0, 7);
    const use = this.tripUse().id === id ? this.tripUse().days : new Map<number, TripUse>();
    const used = shown.flatMap((d) => use.get(d.start) ?? []);
    // Ein reines E-Auto ohne gemeldete Fahrten: Verbrauch aus der Strecke, dazu die Kosten zum Strompreis
    const per100 = this.car().kwhPer100;
    const kwhOf = (km: number) => (km * (per100 ?? 0)) / 100;
    const price = this.power.price();
    const sum = (k: keyof TripUse) => used.reduce((a, u) => a + u[k], 0);
    const peak = Math.max(1, ...shown.map((d) => d.km));
    return {
      today: kmText(days[0].km), week: kmText(week.km), average: week.average === null ? '' : `Ø ${kmText(week.average)} pro Tag`,
      kwh: used.length ? `≈ ${decimal(sum('kwh'), 1)} kWh` : per100 ? `≈ ${decimal(kwhOf(week.km), 1)} kWh` : '',
      fuel: per100 ? euro(kwhOf(week.km) * price) : `${sum('fuel') >= 0.05 ? '≈ ' : ''}${decimal(sum('fuel'), 1)} l Benzin`,
      change: week.change === null ? '' : week.change === 0 ? 'Wie in der Vorwoche' : `${kmText(Math.abs(week.change))} ${week.change > 0 ? 'mehr' : 'weniger'} als in der Vorwoche`,
      days: shown.map((d, i) => ({
        key: d.start, km: d.km ? kmText(d.km) : '', level: (d.km / peak) * 100,
        name: i === 0 ? 'Heute' : new Date(d.start).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }),
        use: useText(use.get(d.start)) || (per100 && d.km ? `${decimal(kwhOf(d.km), 1)} kWh · ${euro(kwhOf(d.km) * price)}` : ''),
      })),
    };
  });

  /** Heute live wie in der Strom-Ansicht, die Statistik hat nur volle Stunden und kommt alle zehn Minuten */
  protected readonly today = computed<ChargeRow[]>(() => {
    const day = new Date(this.data.now()); day.setHours(0, 0, 0, 0);
    return (this.live()?.hours ?? []).map((change, h) => ({ start: day.getTime() + h * HOUR, end: day.getTime() + (h + 1) * HOUR, change }));
  });

  /** Laden im laufenden Monat, geschaetzt aus dem Leistungsverlauf, gemessen an der Steckdose samt Ladeverlust */
  protected readonly charge = computed(() => {
    const c = this.car();
    if (!c.chargeW) return null;
    const now = this.data.now();
    const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
    const from = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
    const price = this.power.priceAt();
    const rows: ChargeRow[] = [...(this.power.carHours()[carLoadId(c.name)] ?? []).filter((r) => r.start < day0), ...this.today()];
    const month = rows.filter((r) => r.start >= from);
    const kwh = month.reduce((a, r) => a + Math.max(0, r.change ?? 0), 0);
    const cost = month.reduce((a, r) => a + Math.max(0, r.change ?? 0) * price(r.start), 0);
    const mine = sessionsIn(rows, from, Infinity, price);
    const spans = this.live()?.spans ?? [];
    const early = this.early();
    const pend = early === null ? 0 : Math.min(this.power.pending()?.kwh ?? 0, (c.chargeW * 1.1 * (now.getTime() - early)) / HOUR / 1000);
    const open = early === null ? [] : [{
      key: early, running: true, kwh: `≈ ${decimal(pend, 1)} kWh`, cost: euro(pend * price(early)),
      day: early >= day0 ? 'Heute' : 'Gestern', time: `Seit ${hm(early)}`,
    }];
    return {
      month: now.toLocaleDateString('de-DE', { month: 'long' }),
      kwh: `≈ ${decimal(kwh, 1)} kWh`, cost: euro(cost), count: String(mine.length),
      average: mine.length ? `Ø ${decimal(mine.reduce((a, s) => a + s.kwh, 0) / mine.length, 1)} kWh` : '',
      sessions: [...open, ...sessionsIn(rows, 0, Infinity, price).slice(0, 4 - open.length).map((s) => {
        // Die Statistik kennt nur volle Stunden; in den letzten 24 Stunden steht die genaue Zeit im Verlauf
        const exact = spans.filter((r) => r.to > s.from && r.from < s.to);
        const start = exact[0]?.from ?? s.from; const end = exact[exact.length - 1]?.to ?? s.to;
        const running = this.charging() && now.getTime() - end < 2 * 60_000;
        return {
          key: s.from, running, kwh: `≈ ${decimal(s.kwh, 1)} kWh`, cost: euro(s.cost),
          day: start >= day0 ? 'Heute' : new Date(start).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }),
          time: running ? `Seit ${hm(start)}` : `${hm(start)} bis ${hm(end)}`,
        };
      })],
    };
  });

  /** Fahrten oder Laden, nie beide offen; ohne Fahrten ist Laden immer offen */
  private readonly picked = signal<'trips' | 'charge' | null>('trips');
  protected readonly opened = computed(() => (this.trips() ? this.picked() : 'charge'));
  protected flip(card: 'trips' | 'charge') {
    this.picked.set(this.picked() === card ? null : card);
  }

  protected readonly empty = computed(() => !this.levels().length && !this.charge());

  protected readonly wallbox = computed(() => {
    const w = ENERGY.wallbox;
    const today = this.number(w.energyToday) ?? 0;
    const power = this.number(w.power);
    return { connected: power !== null, active: (power ?? 0) > 0.05, power: `${decimal(power ?? 0, 1)} kW`, today: `${decimal(today, 1)} kWh`, cost: euro(today * this.power.price()) };
  });
}
