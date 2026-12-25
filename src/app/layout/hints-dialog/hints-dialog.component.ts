import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, input, output, viewChild } from '@angular/core';
import { Jump } from '../../core/jump.service';
import { StatusChip } from '../../core/status.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { SoftCloseDirective } from '../../shared/directives/soft-close.directive';

/** Alle Hinweise als Liste, wenn oben nicht jeder Platz hat: ein Tipp springt zum Block, der Knopf erledigt */
@Component({
  selector: 'wd-hints-dialog',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SoftCloseDirective],
  templateUrl: './hints-dialog.component.html',
  styleUrl: './hints-dialog.component.scss',
})
export class HintsDialogComponent {
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  readonly hints = input.required<StatusChip[]>();
  readonly go = output<Jump>();

  open() {
    this.dlg().nativeElement.showModal();
  }
  protected close() {
    this.dlg().nativeElement.close();
  }
  protected closeOnBackdrop(ev: Event) {
    if (ev.target === this.dlg().nativeElement) this.close();
  }
  protected jump(to: Jump) {
    this.close();
    this.go.emit(to);
  }
}
