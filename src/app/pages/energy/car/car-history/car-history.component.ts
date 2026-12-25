import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, input, signal, viewChild } from '@angular/core';
import { HassService } from '../../../../core/hass.service';
import { PowerService, carLoadId } from '../../../../core/power.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { decimal } from '../../../../shared/utils/format';
import { ChargeRow, chargeMonths, chargeYear, monthName, sessionsIn } from '../car.calc';
import { SoftCloseDirective } from '../../../../shared/directives/soft-close.directive';

/** Aelter sind die Daten nicht, die Erkennung laeuft seit November 2026 */
const FIRST_YEAR = 2026;
const euro = (v: number) => `${decimal(v, 2)} €`;
const kwh = (v: number) => `≈ ${decimal(v, 1)} kWh`;
const hm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Laden nach Jahren: Summe, Durchschnitt und alle Monate; ein Monat zeigt seine Ladevorgaenge */
@Component({
  selector: 'wd-car-history',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SoftCloseDirective],
  templateUrl: './car-history.component.html',
  styleUrl: './car-history.component.scss',
})
export class CarHistoryComponent {
  private readonly ha = inject(HassService);
  private readonly power = inject(PowerService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  readonly car = input.required<string>();
  /** Stunden von heute, in der Statistik fehlen sie noch */
  readonly today = input<ChargeRow[]>([]);

  protected readonly year = signal(new Date().getFullYear());
  protected readonly month = signal<number | null>(null);
  private readonly loaded = signal<{ year: number; rows: ChargeRow[] } | null>(null);
  protected readonly ready = computed(() => this.loaded()?.year === this.year());
  protected readonly canBack = computed(() => this.year() > FIRST_YEAR);
  protected readonly canNext = computed(() => this.year() < new Date().getFullYear());

  private readonly rows = computed<ChargeRow[]>(() => {
    const l = this.loaded();
    if (!l || l.year !== this.year()) return [];
    const today = this.today();
    if (!today.length || l.year !== new Date(today[0].start).getFullYear()) return l.rows;
    return [...l.rows.filter((r) => r.start < today[0].start), ...today];
  });
  protected readonly view = computed(() => {
    const months = chargeMonths(this.rows(), this.year(), Date.now(), this.power.priceAt());
    const { total, average } = chargeYear(months);
    const peak = Math.max(0.01, ...months.map((m) => m.cost));
    return {
      total: { cost: euro(total.cost), kwh: kwh(total.kwh) },
      average: average && { cost: euro(average.cost), kwh: kwh(average.kwh) },
      months: months.map((m) => ({ month: m.month, name: monthName(m.month), note: m.note, kwh: kwh(m.kwh), cost: euro(m.cost), level: (m.cost / peak) * 100 })),
    };
  });
  protected readonly title = computed(() => { const m = this.month(); return m === null ? 'Laden' : `${monthName(m)} ${this.year()}`; });
  protected readonly sessions = computed(() => {
    const m = this.month();
    if (m === null) return [];
    const y = this.year();
    return sessionsIn(this.rows(), new Date(y, m, 1).getTime(), new Date(y, m + 1, 1).getTime(), this.power.priceAt()).map((s) => ({
      key: s.from, day: new Date(s.from).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' }),
      time: `${hm(s.from)} bis ${hm(s.to)}`, kwh: kwh(s.kwh), cost: euro(s.cost),
    }));
  });

  open() {
    this.month.set(null);
    this.show(new Date().getFullYear());
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  protected show(year: number) {
    this.year.set(year);
    this.power.carYear(carLoadId(this.car()), year)
      .then((rows) => { if (this.year() === year) this.loaded.set({ year, rows }); })
      .catch((e) => this.ha.fail(e));
  }
}
