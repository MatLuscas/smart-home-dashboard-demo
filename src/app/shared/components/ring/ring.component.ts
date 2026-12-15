import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, input } from '@angular/core';

/** Fortschritt als Ring mit Text in der Mitte (Restzeit, Ladestand). Blau laeuft, gruen ist fertig oder voll, rot ist fast leer. */
@Component({
  selector: 'wd-ring',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `<svg viewBox="0 0 100 100" aria-hidden="true">
      <circle cx="50" cy="50" r="42" class="track" />
      @if (value() > 0) {
        <circle cx="50" cy="50" r="42" class="value" [class]="tone()" [attr.stroke-dasharray]="dash()" transform="rotate(-90 50 50)" />
      }
    </svg>
    <span class="label"><ng-content /></span>`,
  styleUrl: './ring.component.scss',
})
export class RingComponent {
  /** 0 bis 100 */
  readonly value = input.required<number>();
  readonly tone = input<'blue' | 'green' | 'red'>('blue');
  protected readonly dash = computed(() => `${(263.9 * Math.min(100, Math.max(0, this.value()))) / 100} 263.9`);
}
