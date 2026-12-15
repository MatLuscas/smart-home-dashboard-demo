import { ChangeDetectionStrategy, Component, ViewEncapsulation, inject, input } from '@angular/core';
import { HassService } from '../../../core/hass.service';
import { MachineTile } from '../../../core/laundry.service';
import { IconComponent } from '../icon/icon.component';
import { RingComponent } from '../ring/ring.component';

/** Inhalt einer Geraetekachel (Waschmaschine, Trockner), gebaut wie die Strom-Kachel; Huelle und Flaeche gibt die Ansicht vor */
@Component({
  selector: 'wd-machine-tile',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, RingComponent],
  templateUrl: './machine-tile.component.html',
  styleUrl: './machine-tile.component.scss',
})
export class MachineTileComponent {
  private readonly ha = inject(HassService);
  readonly tile = input.required<MachineTile>();

  /** Waesche raus: HA schaltet den Merker aus, beendet die Live-Aktivitaet und raeumt die Mitteilungen weg */
  protected markDone(entity: string) {
    this.ha.call('input_boolean', 'turn_off', entity);
  }
}
