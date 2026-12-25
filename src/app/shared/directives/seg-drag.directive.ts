import { DestroyRef, Directive, ElementRef, inject, signal } from '@angular/core';
import { clamp, nearest } from './seg-drag.calc';

/** Ab so vielen Pixeln ist es ein Ziehen und kein Tippen mehr */
const SLOP = 4;
/** So lange bleibt der Schieber nach dem Loslassen am Ziel, bis Home Assistant die Auswahl bestaetigt hat */
const HOLD_MS = 2000;

interface Press {
  id: number;
  startX: number;
  /** Lage des Schiebers beim Druecken, im Umschalter */
  left: number;
  width: number;
}

/**
 * Umschalter `.seg`: Die Auswahl laesst sich zum naechsten Knopf ziehen. Erst beim Loslassen wird der Knopf darunter
 * ausgeloest, unterwegs schaltet nichts. Das Aussehen steht in _seg.scss.
 */
@Directive({
  selector: 'div.seg',
  host: {
    '[class.grab]': 'grab()',
    '[class.at]': '!!at()',
    '[style.--left.px]': 'at()?.left',
    '[style.--right.px]': 'at()?.right',
  },
})
export class SegDragDirective {
  private readonly el = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  protected readonly grab = signal(false);
  /** Lage des Schiebers, solange er nicht dem gewaehlten Knopf folgt */
  protected readonly at = signal<{ left: number; right: number } | null>(null);

  private press: Press | null = null;
  private dragged = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    // Direkt statt ueber host: sonst prueft Angular bei jeder Mausbewegung die ganze Seite
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', (e) => this.up(e));
    this.el.addEventListener('pointercancel', () => this.release());
    // Beim Ziehen nicht zugleich die Seite zum Neuladen herunterziehen
    this.el.addEventListener('touchmove', (e) => { if (this.dragged) e.stopPropagation(); }, { passive: true });
    // Der Klick, den der Browser nach dem Ziehen selbst schickt, zaehlt nicht. detail 0 kommt von der Tastatur
    this.el.addEventListener('click', (e) => {
      if (this.dragged && e.isTrusted && e.detail > 0) e.stopPropagation();
    }, true);
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  private buttons() {
    return [...this.el.querySelectorAll<HTMLElement>(':scope > button')];
  }

  private place(left: number, width: number) {
    this.at.set({ left, right: this.el.getBoundingClientRect().width - left - width });
  }

  private down(e: PointerEvent) {
    if (!e.isPrimary || e.button !== 0) return;
    this.dragged = false;
    this.release();
    const on = this.buttons().find((b) => b.classList.contains('on'));
    if (!on || !e.composedPath().includes(on)) return;
    const box = on.getBoundingClientRect();
    this.press = { id: e.pointerId, startX: e.clientX, left: box.left - this.el.getBoundingClientRect().left, width: box.width };
    this.grab.set(true);
  }

  private move(e: PointerEvent) {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const dx = e.clientX - p.startX;
    if (!this.dragged) {
      if (Math.abs(dx) < SLOP) return;
      this.dragged = true;
      this.el.setPointerCapture(p.id);
    }
    const seg = this.el.getBoundingClientRect();
    const boxes = this.buttons().map((b) => b.getBoundingClientRect());
    this.place(clamp(p.left + dx, boxes[0].left - seg.left, boxes[boxes.length - 1].right - seg.left - p.width), p.width);
  }

  private up(e: PointerEvent) {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    const at = this.at();
    this.press = null;
    this.grab.set(false);
    if (!this.dragged || !at) return;
    const seg = this.el.getBoundingClientRect();
    const buttons = this.buttons();
    const boxes = buttons.map((b) => b.getBoundingClientRect());
    const i = nearest(boxes.map((b) => b.left - seg.left + b.width / 2), at.left + p.width / 2);
    if (i < 0 || buttons[i].classList.contains('on')) {
      this.at.set(null);
      return;
    }
    this.place(boxes[i].left - seg.left, boxes[i].width);
    this.timer = setTimeout(() => this.at.set(null), HOLD_MS);
    buttons[i].click();
  }


  private release() {
    clearTimeout(this.timer);
    this.press = null;
    this.grab.set(false);
    this.at.set(null);
  }
}
