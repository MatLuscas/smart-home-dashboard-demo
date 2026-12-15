import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input, signal } from '@angular/core';
import { WASTE, WASTE_DAYS } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { upper } from '../../utils/format';

/** Tage bis zur Abholung aus dem Text des Sensors („heute“, „morgen“, „in 14 Tagen“); Unbekanntes ans Ende */
export function daysUntil(when: string) {
  if (when === 'heute') return 0;
  if (when === 'morgen') return 1;
  const n = /(\d+)/.exec(when);
  return n ? Number(n[1]) : 999;
}

/** Kurz fuer schmale Kacheln: „Heute“, „Morgen“, „14 Tage“ */
export function shortWhen(when: string) {
  const d = daysUntil(when);
  return d === 0 ? 'Heute' : d === 1 ? 'Morgen' : d === 999 ? upper(when) : `${d} Tage`;
}

/** Muelltonnen nach naechster Abholung, die naechste links; heute und morgen hervorgehoben. Die folgenden Termine stehen auf Wunsch dabei, am Handy klappt eine Kachel sie beim Antippen auf. */
@Component({
  selector: 'wd-waste-card',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './waste-card.component.html',
  styleUrl: './waste-card.component.scss',
})
export class WasteCardComponent {
  private readonly ha = inject(HassService);
  readonly showDates = input(false);
  /** Am Handy aufgeklappte Tonne */
  protected readonly open = signal<string | null>(null);

  protected toggle(entity: string) {
    this.open.set(this.open() === entity ? null : entity);
  }

  protected readonly bins = computed(() =>
    WASTE.map((b) => {
      const when = this.ha.value(b.entity);
      const attrs = this.ha.entity(WASTE_DAYS.find((w) => w.name === b.name)?.entity ?? '')?.attributes ?? {};
      const dates = Object.keys(attrs).filter((k) => /^\d{4}-\d{2}-\d{2}$/.test(k)).slice(1, 3)
        .map((d) => new Date(d).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' }));
      return { ...b, when: upper(when), short: shortWhen(when), dates, soon: when === 'heute' || when === 'morgen', days: daysUntil(when) };
    }).sort((a, b) => a.days - b.days),
  );
}
