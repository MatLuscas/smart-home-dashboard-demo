import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, effect, inject, signal } from '@angular/core';
import { PRINTER } from '../../../core/config';
import { HassService } from '../../../core/hass.service';

/** Drucker mit Tonerstand; ist er aus, der letzte bekannte Stand. */
@Component({
  selector: 'wd-printer',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './printer.component.html',
  styleUrl: './printer.component.scss',
})
export class PrinterComponent {
  private readonly ha = inject(HassService);

  private readonly tonerIds = computed(() => {
    const all = Object.keys(this.ha.states());
    return PRINTER.toners.map((t) => all.find((k) => k.startsWith('sensor.buro_hp_drucker') && k.includes(t.match)));
  });
  /** Letzter bekannter Tonerstand aus der Langzeitstatistik, solange der Drucker aus ist (der Verlauf reicht nur 10 Tage). */
  private readonly lastToner = signal<{ levels: Record<string, number>; at: number } | null>(null);
  private tonerRequested = false;
  private readonly printerOff = computed(() => !this.ha.available(PRINTER.status));

  private readonly loadLastToner = effect(() => {
    const ids = this.tonerIds().filter((id): id is string => !!id);
    const connection = this.ha.connection();
    if (!connection || !ids.length || !this.printerOff() || this.tonerRequested) return;
    this.tonerRequested = true;
    connection.sendMessagePromise<Record<string, { start: number; mean: number }[]>>({
      type: 'recorder/statistics_during_period', start_time: new Date(Date.now() - 2 * 365 * 86_400_000).toISOString(),
      statistic_ids: ids, period: 'day', types: ['mean'],
    }).then((res) => {
      const levels: Record<string, number> = {};
      let at = 0;
      for (const id of ids) {
        const last = res[id]?.at(-1);
        if (last) { levels[id] = Math.round(last.mean); at = Math.max(at, last.start); }
      }
      if (at) this.lastToner.set({ levels, at });
    }).catch(() => undefined);
  });

  protected readonly printerState = computed(() => {
    if (this.printerOff()) {
      const at = this.lastToner()?.at;
      const day = at ? new Date(at).toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric', year: 'numeric' }) : '';
      return day ? `Aus oder nicht erreichbar · Toner vom ${day}` : 'Aus oder nicht erreichbar';
    }
    const s = this.ha.value(PRINTER.status);
    return ({ idle: 'bereit', printing: 'druckt', stopped: 'gestoppt' } as Record<string, string>)[s] ?? s;
  });

  protected readonly toners = computed(() => {
    const ids = this.tonerIds();
    return PRINTER.toners.map((t, i) => {
      const id = ids[i];
      if (id && this.ha.available(id)) return { ...t, level: Math.round(Number(this.ha.value(id))), stale: false };
      return { ...t, level: (id && this.lastToner()?.levels[id]) ?? null, stale: true };
    });
  });
}
