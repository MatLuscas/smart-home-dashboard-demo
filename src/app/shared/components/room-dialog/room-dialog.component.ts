import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, signal, viewChild } from '@angular/core';
import { Room } from '../../../core/config';
import { DeviceDialogComponent } from '../device-dialog/device-dialog.component';
import { IconComponent } from '../icon/icon.component';
import { RoomLightsComponent } from '../room-lights/room-lights.component';
import { SoftCloseDirective } from '../../directives/soft-close.directive';

/** Die Lampen eines Raums mit Helligkeit, geoeffnet durch langes Druecken auf die Raumkarte. */
@Component({
  selector: 'wd-room-dialog',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DeviceDialogComponent, IconComponent, RoomLightsComponent, SoftCloseDirective],
  templateUrl: './room-dialog.component.html',
  styleUrl: './room-dialog.component.scss',
})
export class RoomDialogComponent {
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly device = viewChild.required(DeviceDialogComponent);
  protected readonly room = signal<Room | null>(null);

  open(room: Room) {
    const d = this.dlg().nativeElement;
    if (d.open) return;
    this.room.set(room);
    d.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }
}
