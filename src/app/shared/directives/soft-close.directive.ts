import { Directive, ElementRef, inject } from '@angular/core';
import { leaveDialog } from '../utils/leave-dialog';

/** Jeder Dialog blendet aus, bevor er schliesst: ueber `close()`, den Knopf, einen Tipp daneben und Esc. */
@Directive({ selector: 'dialog', host: { '(cancel)': 'cancel($event)' } })
export class SoftCloseDirective {
  private readonly el = inject<ElementRef<HTMLDialogElement>>(ElementRef).nativeElement;

  constructor() {
    this.el.close = () => leaveDialog(this.el);
  }

  protected cancel(e: Event) {
    if (e.target !== this.el) return;
    e.preventDefault();
    leaveDialog(this.el);
  }
}
