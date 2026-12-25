import { DestroyRef, Directive, ElementRef, afterNextRender, inject, signal } from '@angular/core';

const MOVE_MS = 350;
/** Beim Laden steht alles gleich richtig da, erst danach bewegt sich die Hoehe */
const START_MS = 1000;

/**
 * Laesst die Hoehe gleichmaessig mit dem Inhalt mitwachsen, wenn darin etwas dazukommt, umbricht oder verschwindet: so ruckt
 * nichts, was darunter steht. Misst das eine Element darin; die Hoehe steht als --grow bereit (_grow.scss).
 */
@Directive({
  selector: '[wdGrow]',
  host: { class: 'grow-y', '[style.--grow.px]': 'height()', '[class.soft]': 'soft()', '[class.moving]': 'moving()' },
})
export class GrowDirective {
  protected readonly height = signal<number | null>(null);
  protected readonly soft = signal(false);
  protected readonly moving = signal(false);

  constructor() {
    const box = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyed = inject(DestroyRef);
    let settle: ReturnType<typeof setTimeout> | undefined;
    afterNextRender(() => {
      const inner = box.firstElementChild;
      if (!inner) return;
      const watch = new ResizeObserver(() => {
        const h = (inner as HTMLElement).offsetHeight;
        if (h === this.height()) return;
        this.height.set(h);
        if (!this.soft()) return;
        this.moving.set(true);
        clearTimeout(settle);
        settle = setTimeout(() => this.moving.set(false), MOVE_MS);
      });
      watch.observe(inner);
      const start = setTimeout(() => this.soft.set(true), START_MS);
      destroyed.onDestroy(() => { watch.disconnect(); clearTimeout(start); clearTimeout(settle); });
    });
  }
}
