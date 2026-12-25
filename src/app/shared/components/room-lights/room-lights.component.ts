import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input, linkedSignal, output } from '@angular/core';
import { Room } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { SegDragDirective } from '../../directives/seg-drag.directive';
import { lampColor } from '../../utils/lamp-color';

const MOODS = [{ name: 'Gedimmt', pct: 25 }, { name: 'Normal', pct: 60 }, { name: 'Hell', pct: 100 }];

/** Lampen eines Raums mit Schalter und Helligkeit, darueber die Stufen fuer alle, die an sind. Auf der Seite Raeume und im Raum-Dialog. */
@Component({
  selector: 'wd-room-lights',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegDragDirective],
  templateUrl: './room-lights.component.html',
  styleUrl: './room-lights.component.scss',
})
export class RoomLightsComponent {
  protected readonly ha = inject(HassService);
  readonly room = input.required<Room>();
  /** Tipp auf den Namen einer Lampe */
  readonly device = output<string>();

  private readonly ids = computed(() => [...this.room().members, ...(this.room().extras ?? [])]);

  /** Helligkeit je Lampe in Prozent; ausgeschaltet gilt die letzte, damit der Regler beim Ausblenden stehen bleibt */
  private readonly levels = linkedSignal<Record<string, number>, Record<string, number>>({
    source: () => Object.fromEntries(this.ids().flatMap((id) => {
      const b = this.ha.entity(id)?.attributes['brightness'];
      return b == null ? [] : [[id, Math.round((b / 255) * 100)]];
    })),
    computation: (now, prev) => ({ ...prev?.value, ...now }),
  });

  protected readonly devices = computed(() => this.ids().map((id) => {
    const e = this.ha.entity(id);
    const modes: string[] = id.startsWith('light.') ? (e?.attributes['supported_color_modes'] ?? []) : [];
    const capable = modes.some((m) => m !== 'onoff');
    return {
      id, name: this.ha.name(id), on: this.ha.isOn(id), available: this.ha.available(id), capable,
      // Ohne Helligkeit (gerade erst eingeschaltet) noch kein Regler, er spraenge sonst von 100 %
      dimmable: capable && e?.attributes['brightness'] != null,
      level: this.levels()[id] ?? 100, color: lampColor(e?.attributes),
    };
  }));

  protected readonly lit = computed(() => this.devices().filter((d) => d.dimmable && d.on));
  protected readonly moods = computed(() => {
    const lit = this.lit();
    if (!this.devices().some((d) => d.capable)) return [];
    return MOODS.map((m) => ({ ...m, active: lit.length > 0 && lit.every((d) => Math.abs(d.level - m.pct) <= 8) }));
  });

  /** Alle eingeschalteten dimmbaren Lampen auf eine Helligkeit */
  protected mood(pct: number) {
    const ids = this.lit().map((d) => d.id);
    if (!ids.length) return;
    void this.ha.call('light', 'turn_on', ids, { brightness_pct: pct });
  }

  protected setLevel(id: string, pct: string) {
    this.ha.call('light', 'turn_on', id, { brightness_pct: Number(pct) });
  }
}
