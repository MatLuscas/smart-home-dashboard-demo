import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { Room, STEADY_SCRIPT } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { STEADY_CHOICES, steadyEnd, steadyFoot, steadyHours } from './steady.calc';
import { SegDragDirective } from '../../directives/seg-drag.directive';

/** Schalter "Automatisch ausschalten" eines Raums. Ist er aus, brennt Dauerlicht, und darunter steht, wie lange. */
@Component({
  selector: 'wd-auto-off',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SegDragDirective],
  templateUrl: './auto-off.component.html',
  styleUrl: './auto-off.component.scss',
})
export class AutoOffComponent {
  private readonly ha = inject(HassService);
  readonly room = input.required<Room>();
  protected readonly choices = STEADY_CHOICES;
  protected readonly on = computed(() => this.ha.isOn(this.room().autoOff ?? ''));
  /** Ohne das Feld in HA (vor dem Einspielen) gibt es keine Auswahl */
  private readonly until = computed(() => this.ha.entity(this.room().steadyUntil ?? ''));
  protected readonly steady = computed(() => (this.until() ? { open: !this.on(), hours: steadyHours(this.until()), text: steadyEnd(this.until()) === null ? '' : steadyFoot(this.until()) } : null));

  protected toggle() {
    this.ha.toggle(this.room().autoOff ?? '');
  }

  protected choose(hours: number) {
    this.ha.call('script', STEADY_SCRIPT, undefined, { stunden: hours });
  }
}
