import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input, output } from '@angular/core';
import { CarConfig } from '../../../../core/config';
import { HassService } from '../../../../core/hass.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { RingComponent } from '../../../../shared/components/ring/ring.component';
import { SwapDirective } from '../../../../shared/directives/swap.directive';
import { decimal } from '../../../../shared/utils/format';
import { CarTile } from '../car-actions/car-actions.component';
import { CarRunService } from '../car-run.service';
import { CarPartComponent } from '../car-part/car-part.component';

const MIN = 16;
const MAX = 28;
const MILD = 21;
const degrees = (v: number) => (Number.isFinite(v) ? `${decimal(v, v % 1 ? 1 : 0)} °C` : '');

/** Klima eines Autos mit Zieltemperatur */
@Component({
  selector: 'wd-car-climate',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, CarPartComponent, IconComponent, RingComponent, SwapDirective],
  templateUrl: './car-climate.component.html',
  styleUrl: './car-climate.component.scss',
})
export class CarClimateComponent {
  protected readonly ha = inject(HassService);
  private readonly runs = inject(CarRunService);
  readonly car = input.required<CarConfig>();
  /** Enteisen, Sitzheizung und Sitzlueftung */
  readonly extras = input<CarTile[]>([]);
  readonly act = output<CarTile>();
  protected readonly min = MIN;
  protected readonly max = MAX;

  protected readonly climate = computed(() => {
    const id = this.car().climate;
    if (!id || !this.ha.available(id)) return null;
    const a = this.ha.entity(id)?.attributes ?? {};
    const target = Number(a['temperature']);
    const inside = Number(a['current_temperature'] ?? NaN);
    const on = this.ha.value(id) !== 'off';
    const run = this.runs.of(id, this.car().climateRun);
    return {
      id, on, target: Number.isFinite(target) ? target : null, targetText: degrees(target),
      // Unter 21 °C wird die Zahl blau, darueber rot, nach 3 Grad ganz
      warm: target > MILD, tint: Math.min(1, Math.abs(target - MILD) / 3) * 100,
      inside: degrees(Math.round(inside)),
      state: on ? (run?.text ?? 'Klima an') : 'Klima aus', left: on ? (run?.left ?? null) : null,
    };
  });

  protected readonly seats = computed(() => this.extras().filter((t) => t.icon.startsWith('seat')));
  protected readonly others = computed(() => this.extras().filter((t) => !t.icon.startsWith('seat')));

  protected setTarget(id: string, value: number) {
    void this.ha.call('climate', 'set_temperature', id, { temperature: Math.min(MAX, Math.max(MIN, value)) });
  }
}
