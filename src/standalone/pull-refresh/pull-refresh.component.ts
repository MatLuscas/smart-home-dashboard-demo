import { ChangeDetectionStrategy, Component, DestroyRef, ViewEncapsulation, inject, signal } from '@angular/core';

const PULL = 100;
const HOLD_MS = 3000;
const RADIUS = 15;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Herunterziehen und halten: ab 100 px Ziehen fuellt sich der Ring in 3 s, dann wird neu geladen
 * (loader.js holt dabei immer die neueste Version). Loslassen vorher bricht ab.
 * Ohne Shadow DOM, weil seine Styles auch die Seite selbst festlegen (html, body).
 */
@Component({
  selector: 'wd-pull-refresh',
  encapsulation: ViewEncapsulation.None,
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { 'aria-hidden': 'true', '[style.--pull]': 'pull()' },
  templateUrl: './pull-refresh.component.html',
  styleUrl: './pull-refresh.component.scss',
})
export class PullRefreshComponent {
  protected readonly radius = RADIUS;
  protected readonly circumference = CIRCUMFERENCE;
  /** Wie weit gezogen wurde, 0 bis 1 */
  protected readonly pull = signal(0);
  /** Fortschritt des Haltens, 0 bis 1 */
  protected readonly hold = signal(0);

  private startY: number | undefined;
  private holdStart = 0;
  private frame = 0;

  constructor() {
    document.documentElement.classList.add('standalone');
    const listeners: [string, EventListener][] = [
      ['touchstart', (e) => this.start(e as TouchEvent)],
      ['touchmove', (e) => this.move(e as TouchEvent)],
      ['touchend', () => this.reset()],
      ['touchcancel', () => this.reset()],
    ];
    for (const [type, fn] of listeners) document.addEventListener(type, fn, { passive: true });
    inject(DestroyRef).onDestroy(() => {
      for (const [type, fn] of listeners) document.removeEventListener(type, fn);
    });
  }

  private start(e: TouchEvent) {
    this.startY = e.touches.length === 1 && this.atTop(e) ? e.touches[0].clientY : undefined;
  }

  /** In einem offenen Dialog bedeutet Ziehen nie Neuladen, auch wenn sein Inhalt oben steht */
  private atTop(e: TouchEvent) {
    return window.scrollY <= 0
      && !e.composedPath().some((n) => n instanceof HTMLDialogElement || (n instanceof HTMLElement && n.scrollTop > 0));
  }

  private move(e: TouchEvent) {
    if (this.startY === undefined) return;
    const dist = Math.max(0, e.touches[0].clientY - this.startY);
    this.pull.set(Math.min(dist / PULL, 1));
    if (dist >= PULL && !this.holdStart) {
      this.holdStart = Date.now();
      this.frame = requestAnimationFrame(this.tick);
    } else if (dist < PULL && this.holdStart) {
      this.holdStart = 0;
      cancelAnimationFrame(this.frame);
      this.hold.set(0);
    }
  }

  private readonly tick = () => {
    const p = Math.min((Date.now() - this.holdStart) / HOLD_MS, 1);
    this.hold.set(p);
    if (p >= 1) {
      this.startY = undefined;
      location.reload();
      return;
    }
    this.frame = requestAnimationFrame(this.tick);
  };

  private reset() {
    this.startY = undefined;
    this.holdStart = 0;
    cancelAnimationFrame(this.frame);
    this.pull.set(0);
    this.hold.set(0);
  }
}
