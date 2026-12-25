import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ViewEncapsulation, input } from '@angular/core';
import { IconComponent } from '../../../../shared/components/icon/icon.component';

/** Teile des Autos als Icon, das seinen Zustand zeigt und weich wechselt: Schloss, Fenster, Kofferraum, Sitzheizung, Sitzlueftung und Enteisen */
@Component({
  selector: 'wd-car-part',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, IconComponent],
  templateUrl: './car-part.component.html',
  styleUrl: './car-part.component.scss',
})
export class CarPartComponent {
  /** Unbekanntes kommt aus den gewoehnlichen Icons */
  readonly part = input.required<string>();
  readonly open = input(false);
  /** Stufe am Sitz, 0 bis 3 */
  readonly level = input(0);
  protected readonly heat = [11.5, 15.5, 19.5].map((x) => `M${x} 10c-1.2-1.3 1.2-2.7 0-4`);
  /** Waerme steigt an der Scheibe auf, wie das Zeichen im Auto */
  protected readonly rise = [8, 12, 16].map((x) => `M${x} 21c-1.6-2 1.6-3.6 0-5.6s1.2-3 0-5M${x - 1.5} 11.6l1.5-1.6 1.5 1.6`);
  protected readonly air = [10, 6.5, 3].map((y) => `M11 ${y}h5.5c1.5 0 1.5-1.6 3.5-1.6`);
}
