import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject } from '@angular/core';
import { VACUUM } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { upper } from '../../../shared/utils/format';
import { VacuumAction, VacuumService } from '../../../core/vacuum.service';
import { SegDragDirective } from '../../../shared/directives/seg-drag.directive';

const STATE_TEXT: Record<string, string> = {
  docked: 'an der Station', cleaning: 'reinigt', returning: 'fährt zur Station', paused: 'pausiert',
  idle: 'bereit', error: 'Fehler', unavailable: 'nicht erreichbar',
};
const BUSY_TEXT: Record<VacuumAction, string> = {
  start: 'startet …', resume: 'startet …', pause: 'hält an …', stop: 'stoppt …', dock: 'fährt zur Station …',
};

/** Saugroboter: Status, Modus, Raumauswahl. Raeume antippen, dann Start (ohne Auswahl = ganze Wohnung). */
@Component({
  selector: 'wd-vacuum-card',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SegDragDirective],
  templateUrl: './vacuum-card.component.html',
  styleUrl: './vacuum-card.component.scss',
})
export class VacuumCardComponent {
  protected readonly ha = inject(HassService);
  private readonly vacuum = inject(VacuumService);
  protected readonly entity = VACUUM.entity;
  protected readonly stopButton = VACUUM.stop;
  protected readonly modes = VACUUM.modes;
  protected readonly rooms = VACUUM.rooms;

  protected readonly state = this.vacuum.state;
  protected readonly busy = this.vacuum.busy;
  protected readonly stopped = this.vacuum.stopped;
  /** Station waescht nach einer Reinigung die Mopps: solange nimmt er keinen neuen Auftrag an */
  protected readonly washing = computed(() => this.vacuum.stationWork() === 'after');
  protected readonly available = computed(() => this.ha.available(VACUUM.entity));
  protected readonly docked = computed(() => this.state() === 'docked');
  protected readonly active = this.vacuum.active;
  protected readonly canPause = this.vacuum.canPause;
  protected readonly error = computed(() => this.vacuum.error());
  protected readonly status = computed(() => {
    const room = this.vacuum.position()?.room;
    const busy = this.busy();
    const text = busy ? BUSY_TEXT[busy]
      : this.stopped() ? `Gestoppt: ${this.vacuum.errorText()}`
      : this.vacuum.errorCode() || this.vacuum.notice() ? this.vacuum.errorText()
      : this.vacuum.stationWork() === 'prep' ? 'Feuchtet Mopps an'
      : this.vacuum.stationWork() === 'after' ? 'Station wäscht Mopps'
      : this.vacuum.stationWork() === 'dry' ? 'Trocknet Mopps'
      : STATE_TEXT[this.state()] ?? this.state();
    return upper(room && this.state() !== 'docked' && !this.vacuum.stationWork() ? `${text} · ${room}` : text);
  });
  protected readonly battery = computed(() => Math.round(Number(this.ha.value(VACUUM.battery))) || 0);
  protected readonly mode = computed(() => this.ha.value(VACUUM.mode));
  protected readonly startLabel = computed(() => {
    const names = this.rooms.filter((r) => this.selected().has(r.id)).map((r) => r.name);
    return names.length > 2 ? `${names.length} Räume` : names.join(' + ');
  });

  protected readonly selected = this.vacuum.selected;
  protected readonly job = this.vacuum.jobRooms;
  protected readonly jobNames = computed(() => this.rooms.filter((r) => this.job().has(r.id)).map((r) => r.name).join(', '));
  protected toggleRoom(id: number) {
    this.vacuum.toggleRoom(id);
  }

  protected setMode(value: string) {
    this.ha.call('select', 'select_option', VACUUM.setMode, { option: value });
  }

  protected run(action: VacuumAction) {
    this.vacuum.run(action);
  }
}
