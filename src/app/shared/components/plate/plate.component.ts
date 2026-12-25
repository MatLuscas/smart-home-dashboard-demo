import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, input } from '@angular/core';
import { PLATE, huBadge, plateLayout } from './plate.calc';

/** Autokennzeichen in Originalmassen, als hinteres Schild mit HU-Plakette, mit `front` nur mit dem Siegel */
@Component({
  selector: 'wd-plate',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './plate.component.html',
  styleUrl: './plate.component.scss',
})
export class PlateComponent {
  /** Ort, Buchstaben und Ziffern mit Leerzeichen getrennt */
  readonly value = input.required<string>();
  /** Naechste Hauptuntersuchung, JJJJ-MM */
  readonly hu = input<string>();
  readonly front = input(false);
  protected readonly box = `0 0 ${PLATE.width} ${PLATE.height}`;
  protected readonly layout = computed(() => plateLayout(this.value()));
  protected readonly badge = computed(() => huBadge(this.hu()));
  protected readonly stars = Array.from({ length: 12 }, (_, i) => ({ x: 24 + 13 * Math.sin((i * Math.PI) / 6), y: 32 - 13 * Math.cos((i * Math.PI) / 6) }));
}
