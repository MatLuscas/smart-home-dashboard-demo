import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { DataService, eventDay, eventTime } from '../../../core/data.service';
import { IconComponent } from '../icon/icon.component';

const SHORT = 4;
/** Dauer von .reveal */
const FOLD_MS = 300;

/** Naechste Termine, erst die vier naechsten, der Rest klappt auf; bei wenig Platz scrollt die Liste in sich. */
@Component({
  selector: 'wd-events-card',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NgTemplateOutlet],
  templateUrl: './events-card.component.html',
  styleUrl: './events-card.component.scss',
  host: { '[class.open]': 'tall()' },
})
export class EventsCardComponent {
  private readonly data = inject(DataService);
  /** Die naechsten vier, der Rest auf Wunsch */
  protected readonly all = computed(() =>
    (this.data.events() ?? []).slice(0, 12).map((e) => ({ title: e.summary, day: eventDay(e), time: eventTime(e) })));
  protected readonly loading = computed(() => !this.data.events() && !this.data.eventsFailed());
  protected readonly failed = computed(() => !this.data.events() && this.data.eventsFailed());
  protected readonly rows = Array.from({ length: SHORT }, (_, i) => i);
  protected readonly expanded = signal(false);
  protected readonly events = computed(() => this.all().slice(0, SHORT));
  protected readonly rest = computed(() => this.all().slice(SHORT));
  /** So lange waechst die Karte ueber ihren Platz hinaus: beim Zuklappen, bis die Bewegung fertig ist */
  protected readonly tall = signal(false);
  private settle?: ReturnType<typeof setTimeout>;

  protected toggle() {
    const open = !this.expanded();
    this.expanded.set(open);
    clearTimeout(this.settle);
    if (open) this.tall.set(true);
    else this.settle = setTimeout(() => this.tall.set(false), FOLD_MS);
  }

  protected readonly more = computed(() => Math.max(0, this.all().length - SHORT));
}
