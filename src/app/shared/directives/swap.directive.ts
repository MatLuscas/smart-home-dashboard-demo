import { Directive, input, linkedSignal } from '@angular/core';

/**
 * Blendet den Inhalt ein, sobald sich der Wert aendert: anderer Zeitraum, anderer Zaehler, anderes Auto. Beim ersten Mal
 * steht er gleich da. Zwei gleiche Bewegungen im Wechsel (_shared.scss), damit sie jedes Mal neu anfaengt.
 */
@Directive({
  selector: '[wdSwap]',
  host: { '[class.swap-a]': 'count() % 2 === 1', '[class.swap-b]': 'count() > 0 && count() % 2 === 0' },
})
export class SwapDirective {
  readonly wdSwap = input.required<unknown>();
  protected readonly count = linkedSignal<unknown, number>({ source: this.wdSwap, computation: (_, prev) => (prev ? prev.value + 1 : 0) });
}
