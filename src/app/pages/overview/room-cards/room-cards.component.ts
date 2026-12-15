import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject } from '@angular/core';
import { CEILING_LAMPS, ROOMS, ROOM_CLIMATE } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { ComfortComponent } from '../../../shared/components/comfort/comfort.component';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { decimal } from '../../../shared/utils/format';

/**
 * Raumkarten: ein Tipp schaltet den ganzen Raum, an ist die Kachel bernsteinfarben, Balken = Anteil der eingeschalteten Lampen (wie "x von y an").
 * Mit Klimasensor steht der Komfort-Kreis dabei, am Handy ohne die Werte. Lange druecken schaltet bei Raeumen mit
 * Bewegungsmelder-Schalter (autoOff) Dauerlicht an oder aus.
 */
@Component({
  selector: 'wd-room-cards',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ComfortComponent, IconComponent],
  templateUrl: './room-cards.component.html',
  styleUrl: './room-cards.component.scss',
})
export class RoomCardsComponent {
  protected readonly ha = inject(HassService);

  protected readonly rooms = computed(() =>
    ROOMS.map((r) => {
      // Mit dem, was das Raumlicht nicht schaltet (Deckenlicht Schlafzimmer, Deckenlampen nur am Strom erkannt): zaehlt mit,
      // der Tipp schaltet weiter nur das Raumlicht
      const lamps = [...r.members, ...(r.extras ?? []), ...CEILING_LAMPS.filter((l) => l.room === r.name).map((l) => l.entity)];
      const on = lamps.filter((m) => this.ha.isOn(m));
      const level = Math.round((on.length / lamps.length) * 100);
      const ids = ROOM_CLIMATE[r.id];
      const t = ids && this.ha.available(ids.temperature) && this.ha.available(ids.humidity) ? Number(this.ha.value(ids.temperature)) : null;
      const rh = ids ? Number(this.ha.value(ids.humidity)) : 0;
      const climate = t === null ? null : { t, rh, text: `${decimal(t, 1)}° · ${Math.round(rh)} %` };
      return {
        ...r, on: on.length > 0, level,
        sub: on.length === 0 ? 'Aus' : lamps.length === 1 ? 'An' : `${on.length} von ${lamps.length} an`, climate,
        short: on.length === 0 ? 'Aus' : lamps.length === 1 ? 'An' : `${on.length}/${lamps.length}`,
      };
    }),
  );

  private pressTimer?: ReturnType<typeof setTimeout>;
  private longPressed = false;

  protected pressStart(autoOff?: string) {
    this.longPressed = false;
    clearTimeout(this.pressTimer);
    if (!autoOff || !this.ha.entity(autoOff)) return;
    this.pressTimer = setTimeout(() => {
      this.longPressed = true;
      navigator.vibrate?.(15);
      this.ha.toggle(autoOff);
    }, 500);
  }

  protected pressEnd() {
    clearTimeout(this.pressTimer);
  }

  /** Nach einem langen Druck folgt noch ein Klick, der den Raum nicht schalten darf */
  protected tap(toggle: string) {
    if (this.longPressed) { this.longPressed = false; return; }
    this.ha.toggle(toggle);
  }

  protected menu(ev: Event, autoOff?: string) {
    if (!autoOff || !this.ha.entity(autoOff)) return;
    ev.preventDefault();
  }
}
