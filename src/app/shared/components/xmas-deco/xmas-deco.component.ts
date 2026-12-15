import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, input } from '@angular/core';
import { WEATHER } from '../../../core/config';
import { HassService } from '../../../core/hass.service';

/** Fester Zufall: dieselbe Seite sieht bei jedem Laden gleich aus */
function seeded(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
}

const rnd = seeded(1225);
/** Schneeflocken: Ort, Dauer, Versatz und Groesse aus dem Zufall, als CSS-Variablen. Sonst fallen die ersten LIGHT_SNOW, bei echtem Schnee alle */
const LIGHT_SNOW = 36;
/** Wetterlagen, bei denen es draussen schneit */
const SNOWING = ['snowy', 'snowy-rainy'];
const FLAKES = Array.from({ length: 90 }, () => {
  const dur = 10 + rnd() * 12;
  return { x: rnd() * 100, dur, delay: -rnd() * dur, size: 3 + rnd() * 4, drift: (rnd() - 0.5) * 80 };
});
/** Genug Birnen fuer jeden Bildschirm, was nicht passt, schneidet die Leiste ab */
const BULBS = Array.from({ length: 48 }, (_, i) => `bulb c${i % 4}`);

/**
 * Weihnachtsdeko der Seite (Einstellung Weihnachtsdeko), faengt keine Tipps ab. part="garland": Lichterkette am oberen Rand,
 * ueber allem. part="snow": leiser Schneefall hinter dem Inhalt, man sieht ihn nur zwischen den Karten. part="ground": Schneedecke am
 * unteren Rand, vor dem Inhalt. Schneit es draussen (Wetter), fallen mehr und groessere Flocken und die Decke wird hoeher.
 */
@Component({
  selector: 'wd-xmas-deco',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { '[class]': 'part()', '[class.heavy]': 'heavy()' },
  templateUrl: './xmas-deco.component.html',
  styleUrl: './xmas-deco.component.scss',
})
export class XmasDecoComponent {
  readonly part = input.required<'garland' | 'snow' | 'ground'>();
  private readonly ha = inject(HassService);
  protected readonly heavy = computed(() => SNOWING.includes(this.ha.value(WEATHER)));
  protected readonly flakes = computed(() => (this.heavy() ? FLAKES.map((f) => ({ ...f, size: f.size * 1.4, dur: f.dur * 0.8, delay: f.delay * 0.8 })) : FLAKES.slice(0, LIGHT_SNOW)));
  protected readonly bulbs = BULBS;
}
