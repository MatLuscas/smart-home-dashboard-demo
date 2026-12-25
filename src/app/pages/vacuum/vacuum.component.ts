import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal } from '@angular/core';
import { VACUUM } from '../../core/config';
import { DataService } from '../../core/data.service';
import { HassService } from '../../core/hass.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { VacuumService } from '../../core/vacuum.service';
import { FloorplanComponent } from '../../shared/components/floorplan/floorplan.component';
import { VacuumCardComponent } from './vacuum-card/vacuum-card.component';
import { VacuumPlansComponent } from './vacuum-plans/vacuum-plans.component';
import { SegDragDirective } from '../../shared/directives/seg-drag.directive';

const DRY_KEY = 'wd_vacuum_drying';
function readStore(key: string) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** Einstellungen: Anzeige-Select (liest den Wert) und Aktions-Select (setzt ihn), wie Xiaomi Miot sie anlegt. */
const SETTINGS = [
  { label: 'Saugkraft', read: 'select.robi_fan_mode', write: 'select.robi_set_fan_mode',
    options: VACUUM.fanModes },
  { label: 'Wassermenge', read: 'select.robi_water_mode', write: 'select.robi_set_water_mode',
    options: VACUUM.waterModes },
  { label: 'Teppich', read: 'select.robi_carpet_clean_prefer', write: 'select.robi_carpet_clean_prefer',
    options: [['Adaptive', 'Auto'], ['Evade', 'Meiden'], ['Ignore', 'Ignorieren']] },
];
const RUN_MODE: Record<string, string> = { BothWork: 'Saugen, wischen', OnlySweep: 'Saugen', OnlyMop: 'Wischen' };
const SWITCHES = [
  { label: 'Mopp nach dem Wischen trocknen', entity: 'switch.robi_drying_switch' },
  { label: 'Nicht stören (nachts leise)', entity: 'switch.robi_disturb_switch' },
];

/** Eigene Seite fuer den Saugroboter: Raeume auf der Karte waehlen, Status, Einstellungen, letzte Reinigung. */
@Component({
  selector: 'wd-vacuum',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, FloorplanComponent, VacuumCardComponent, VacuumPlansComponent, SegDragDirective],
  templateUrl: './vacuum.component.html',
  styleUrl: './vacuum.component.scss',
})
export class VacuumComponent {
  protected readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  protected readonly vacuum = inject(VacuumService);
  protected readonly station = VACUUM.station;
  protected readonly feedback = signal('');
  /** Sofort angezeigte Auswahl, bis HA den neuen Wert meldet (der Roboter braucht ein paar Sekunden) */
  private readonly pending = signal<Record<string, string>>({});
  private feedbackTimer?: ReturnType<typeof setTimeout>;

  protected readonly settings = computed(() =>
    SETTINGS.filter((s) => this.ha.entity(s.read)).map((s) => ({ ...s, value: this.current(s.read) })),
  );
  protected readonly switches = computed(() =>
    SWITCHES.filter((w) => this.ha.entity(w.entity)).map((w) => ({ ...w, on: this.current(w.entity) === 'on' })),
  );
  protected readonly lastRun = computed(() => {
    const [time, mode, rooms] = this.ha.value(VACUUM.lastRun).split('|');
    const start = time ? new Date(time) : undefined;
    const ids = (rooms ?? '').split(',').filter(Boolean).map(Number);
    const names = VACUUM.rooms.filter((r) => ids.includes(r.id)).map((r) => r.name);
    const when = start && !isNaN(start.getTime())
      ? `${start.toLocaleDateString('de-DE', { weekday: 'short' }).replace('.', '')} ${start.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })} ${start.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}` : '–';
    return [
      { label: 'Zuletzt', value: when, num: false },
      { label: 'Art', value: RUN_MODE[mode] ?? '–', num: false },
      { label: 'Räume', value: time ? (names.join(', ') || 'Ganze Wohnung') : '–', num: false },
      { label: 'Umfang', value: `${Number(this.ha.value(VACUUM.cleanArea)) || 0} m² · ${Math.round((Number(this.ha.value(VACUUM.cleanTime)) || 0) / 60)} min`, num: true },
    ];
  });

  private current(id: string) {
    const p = this.pending()[id];
    const v = this.ha.value(id);
    return p !== undefined && p !== v ? p : v;
  }

  private hold(id: string, value: string) {
    this.pending.update((p) => ({ ...p, [id]: value }));
    setTimeout(() => this.pending.update((p) => Object.fromEntries(Object.entries(p).filter(([k]) => k !== id))), 15_000);
  }

  protected choose(read: string, write: string, option: string) {
    this.hold(read, option);
    this.ha.call('select', 'select_option', write, { option });
  }

  protected flip(entity: string, on: boolean) {
    this.hold(entity, on ? 'off' : 'on');
    this.ha.call('switch', on ? 'turn_off' : 'turn_on', entity);
  }

  protected press(aiid: number, on: boolean, text: string) {
    this.ha.call('xiaomi_miot', 'call_action', VACUUM.entity, { siid: VACUUM.station.siid, aiid, params: [on] });
    this.say(text);
  }

  /** Trocknet er? Der Roboter meldet das nicht eindeutig: robot_status mit "dry", sonst der eigene Start (gilt fuer die eingestellte Trockenzeit). */
  private readonly dryingSince = signal(Number(readStore(DRY_KEY)) || 0);
  protected readonly drying = computed(() => {
    const vac = this.ha.entity(VACUUM.entity);
    if (/dry/i.test(String(vac?.attributes['robotic_vacuum.robot_status'] ?? ''))) return true;
    const minutes = Number(vac?.attributes['robotic_vacuum.drying_time']) || 120;
    this.data.now();
    return this.vacuum.state() === 'docked' && Date.now() - this.dryingSince() < minutes * 60_000;
  });

  protected dry(on: boolean) {
    const since = on ? Date.now() : 0;
    this.dryingSince.set(since);
    try { localStorage.setItem(DRY_KEY, String(since)); } catch { /* privat */ }
    this.press(VACUUM.station.dryMop, on, on ? 'Trocknen gestartet' : 'Trocknen gestoppt');
  }

  protected ping() {
    this.ha.call('button', 'press', VACUUM.seek);
    this.say('Robi piept');
  }

  private say(text: string) {
    this.feedback.set(text);
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => this.feedback.set(''), 4000);
  }
}
