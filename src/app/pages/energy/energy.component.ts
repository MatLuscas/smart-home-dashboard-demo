import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { ENERGY } from '../../core/config';
import { HassService } from '../../core/hass.service';
import { MeService } from '../../core/me.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { BrandComponent } from '../../shared/components/brand/brand.component';
import { CarComponent } from './car/car.component';
import { PowerComponent } from './power/power.component';
import { UtilitiesComponent } from './utilities/utilities.component';
import { SegDragDirective } from '../../shared/directives/seg-drag.directive';
import { SwapDirective } from '../../shared/directives/swap.directive';

type Section = 'power' | 'car' | 'costs';

/**
 * Energie in drei Reitern: Strom (IOmeter, Tarif), Auto (ein Auto je Ansicht, dazu die Wallbox) und Nebenkosten (Abrechnung und Zaehler).
 * Autos und Wallbox sind Platzhalter, bis Entitaeten eingetragen sind.
 */
@Component({
  selector: 'wd-energy',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [BrandComponent, CarComponent, IconComponent, PowerComponent, UtilitiesComponent, SegDragDirective, SwapDirective],
  templateUrl: './energy.component.html',
  styleUrl: './energy.component.scss',
})
export class EnergyComponent {
  private readonly ha = inject(HassService);
  private readonly me = inject(MeService);
  protected readonly sections: { id: Section; label: string; icon: string }[] = [
    { id: 'power', label: 'Strom', icon: 'bolt' }, { id: 'car', label: 'Auto', icon: 'car' }, { id: 'costs', label: 'Nebenkosten', icon: 'receipt' },
  ];
  protected readonly section = signal<Section>('power');
  protected readonly cars = computed(() => (this.ha.ready() ? ENERGY.cars : []));
  /** Von Hand gewaehltes Auto, sonst das eigene; solange das noch nichts meldet, eins mit Daten */
  protected readonly picked = signal('');
  protected readonly car = computed<(typeof ENERGY.cars)[number] | undefined>(() => {
    const cars = this.cars();
    const has = cars.filter((c) => !!c.chargeW || (!!c.soc && this.ha.available(c.soc)));
    const mine = this.me.person()?.name;
    return cars.find((c) => c.name === this.picked()) ?? has.find((c) => c.owner === mine) ?? has[0] ?? cars[0];
  });
}
