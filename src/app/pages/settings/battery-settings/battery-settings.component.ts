import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, effect, inject, signal } from '@angular/core';
import { BATTERY_LOW, ROOMS, ROOM_DEVICES } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { FloorplanComponent } from '../../../shared/components/floorplan/floorplan.component';

/**
 * Batterien: links der Grundriss mit einem Ring je Geraet an seinem Platz, rechts die Liste nach Raeumen,
 * in jedem Raum die leerste zuerst. Geraete ohne Raum stehen unter „Weitere“.
 * Antippen verbindet beide Seiten: der Ring zeigt den Namen, der Eintrag in der Liste wird blau und rueckt ins Bild.
 */
@Component({
  selector: 'wd-battery-settings',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FloorplanComponent],
  templateUrl: './battery-settings.component.html',
  styleUrl: './battery-settings.component.scss',
})
export class BatterySettingsComponent {
  private readonly data = inject(DataService);
  protected readonly low = BATTERY_LOW;
  private readonly host = inject(ElementRef<HTMLElement>);
  protected readonly selected = signal<string | null>(null);

  protected pick(id: string) {
    this.selected.set(this.selected() === id ? null : id);
  }

  private readonly reveal = effect(() => {
    const id = this.selected();
    if (!id) return;
    queueMicrotask(() => this.host.nativeElement.shadowRoot?.querySelector(`[data-id="${id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  });

  protected readonly groups = computed(() => {
    const all = this.data.batteries();
    const placed = new Set<string>();
    const rooms = ROOMS.map((r) => {
      const ids = ROOM_DEVICES[r.id]?.batteries ?? [];
      ids.forEach((id) => placed.add(id));
      return { name: r.name, items: all.filter((b) => ids.includes(b.id)) };
    });
    const rest = all.filter((b) => !placed.has(b.id));
    return [...rooms, { name: 'Weitere', items: rest }].filter((g) => g.items.length);
  });
}
