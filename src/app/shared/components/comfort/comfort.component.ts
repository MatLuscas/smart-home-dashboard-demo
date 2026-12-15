import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, input } from '@angular/core';

/** Abstand vom Wohlfuehlpunkt 21 °C / 50 %: ein Kreisradius entspricht 6 °C oder 30 %, der innere Kreis also 2 °C und 10 % */
export function comfort(t: number, rh: number) {
  const x = (t - 21) / 6;
  const y = (50 - rh) / 30;
  const text = rh > 60 ? 'Zu feucht' : rh < 40 ? 'Zu trocken' : t < 19 ? 'Zu kühl' : t > 23 ? 'Zu warm' : 'Angenehm';
  return { x, y, good: text === 'Angenehm', text };
}

/** Raumklima als Kreis im Kreis: je naeher der Punkt der Mitte, desto angenehmer; rechts warm, oben feucht. */
@Component({
  selector: 'wd-comfort',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './comfort.component.html',
  styleUrl: './comfort.component.scss',
})
export class ComfortComponent {
  readonly temperature = input.required<number>();
  readonly humidity = input.required<number>();

  protected readonly state = computed(() => {
    const c = comfort(this.temperature(), this.humidity());
    // Ausserhalb bleibt der Punkt am Rand, damit er sichtbar bleibt
    const len = Math.hypot(c.x, c.y);
    const k = len > 0.85 ? 0.85 / len : 1;
    return { ...c, dx: c.x * k * 48, dy: c.y * k * 48 };
  });
}
