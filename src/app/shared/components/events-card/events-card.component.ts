import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { DataService, eventDay, eventTime } from '../../../core/data.service';
import { IconComponent } from '../icon/icon.component';

const SHORT = 4;

/** Naechste Termine, erst die vier naechsten, der Rest klappt auf; bei wenig Platz scrollt die Liste in sich. */
@Component({
  selector: 'wd-events-card',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './events-card.component.html',
  styleUrl: './events-card.component.scss',
  host: { '[class.open]': 'expanded()' },
})
export class EventsCardComponent {
  private readonly data = inject(DataService);
  /** Die naechsten vier, der Rest auf Wunsch */
  protected readonly all = computed(() =>
    this.data.events().slice(0, 12).map((e) => ({ title: e.summary, day: eventDay(e), time: eventTime(e) })));
  protected readonly expanded = signal(false);
  protected readonly events = computed(() => (this.expanded() ? this.all() : this.all().slice(0, SHORT)));
  protected readonly more = computed(() => Math.max(0, this.all().length - SHORT));
}
