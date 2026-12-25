import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { HassService } from '../../../core/hass.service';
import { LogKind, logbookEntities } from '../../../core/logbook';
import { HistoryListComponent } from '../../../shared/components/history-list/history-list.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { SegDragDirective } from '../../../shared/directives/seg-drag.directive';

const KINDS: { id: LogKind | 'all'; label: string }[] = [
  { id: 'all', label: 'Alles' },
  { id: 'light', label: 'Licht' },
  { id: 'door', label: 'Türen' },
  { id: 'motion', label: 'Bewegung' },
];
/** So weit reicht der Verlauf in HA */
const OLDEST = 9;
const DAY_NAME = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });

/** Was in der Wohnung passiert ist, Tag fuer Tag. Antippen einer Zeile zeigt nur noch dieses Geraet. */
@Component({
  selector: 'wd-history-settings',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [HistoryListComponent, IconComponent, SegDragDirective],
  templateUrl: './history-settings.component.html',
  styleUrl: './history-settings.component.scss',
})
export class HistorySettingsComponent {
  protected readonly ha = inject(HassService);
  protected readonly kinds = KINDS;
  protected readonly oldest = OLDEST;
  protected readonly kind = signal<LogKind | 'all'>('all');
  protected readonly back = signal(0);
  protected readonly only = signal<string | null>(null);
  private readonly loadedAt = Date.now();

  protected readonly entities = computed(() => {
    const only = this.only();
    return only ? [only] : logbookEntities();
  });
  private readonly dayStart = computed(() => {
    const d = new Date(this.loadedAt);
    d.setDate(d.getDate() - this.back());
    d.setHours(0, 0, 0, 0);
    return d;
  });
  protected readonly from = computed(() => this.dayStart().getTime());
  protected readonly to = computed(() => {
    const end = new Date(this.dayStart());
    end.setDate(end.getDate() + 1);
    return this.back() === 0 ? Date.now() : end.getTime();
  });
  protected readonly dayLabel = computed(() => {
    const b = this.back();
    return b === 0 ? 'Heute' : b === 1 ? 'Gestern' : DAY_NAME.format(this.dayStart());
  });
}
