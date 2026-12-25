import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, inject, input, signal, viewChild } from '@angular/core';
import { CarConfig } from '../../../../core/config';
import { HassService } from '../../../../core/hass.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { SoftCloseDirective } from '../../../../shared/directives/soft-close.directive';
import { SwapDirective } from '../../../../shared/directives/swap.directive';
import { CarRunService } from '../car-run.service';
import { CarPartComponent } from '../car-part/car-part.component';

export interface CarTile { /** Restzeit in Prozent fuer den Ring */ left: number | null; climate?: boolean; not?: string; id: string; name: string; icon: string; open: boolean; level: number; /** Gerade nichts zu tun */ still: boolean; tone: string; state: string; label: string }

/** Schloss und Schnellaktionen eines Autos, geht per Tipp auf das Foto auf */
@Component({
  selector: 'wd-car-actions',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [NgTemplateOutlet, CarPartComponent, IconComponent, SoftCloseDirective, SwapDirective],
  templateUrl: './car-actions.component.html',
  styleUrl: './car-actions.component.scss',
})
export class CarActionsComponent {
  private readonly ha = inject(HassService);
  private readonly runs = inject(CarRunService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  /** Nicht required: die Karte liest lock() und any(), bevor Angular den Wert hier setzt */
  readonly car = input<CarConfig>();
  /** Taster haben keinen Zustand, sie leuchten nach dem Druck kurz auf */
  protected readonly pressed = signal('');
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.timer));
  }

  readonly lock = computed(() => {
    const id = this.car()?.lock;
    if (!id || !this.ha.available(id)) return null;
    const state = this.ha.value(id);
    return { id, open: state !== 'locked' && state !== 'locking', busy: state === 'locking' || state === 'unlocking' };
  });

  /** Alle Kacheln: Name, Zustand als Text und Farbe. Offen ist bernstein, das offene Schloss rot, an ist blau */
  protected readonly all = computed<CarTile[]>(() => {
    const l = this.lock();
    const lock: CarTile[] = l ? [{
      id: l.id, name: 'Schloss', icon: 'lock', open: l.open, left: null, level: 0, still: l.busy, tone: l.open ? 'red' : 'green',
      state: l.busy ? (l.open ? 'Schließt auf' : 'Schließt ab') : l.open ? 'Offen' : 'Abgeschlossen', label: l.open ? 'Auto abschließen' : 'Auto aufschließen',
    }] : [];
    // Ein button steht bis zum ersten Druck auf unknown, das zaehlt als da
    const rest = (this.car()?.actions ?? []).filter((a) => !!this.ha.entity(a.entity) && this.ha.value(a.entity) !== 'unavailable').map((a): CarTile => {
      const tile = { climate: a.climate, not: a.not, id: a.entity, name: a.name, icon: a.icon, open: false, left: null, level: 0, still: false };
      const run = a.climate ? this.runs.of(a.entity, a.run) : null;
      if (a.sensor && this.ha.available(a.sensor)) {
        const open = this.ha.isOn(a.sensor);
        return {
          ...tile, open, still: !open && !a.opens, tone: open ? 'amber' : 'green', state: open ? 'Offen' : 'Geschlossen',
          label: open ? `${a.name} schließen` : a.opens ? `${a.name} öffnen` : `${a.name} geschlossen`,
        };
      }
      if (a.entity.startsWith('select.')) {
        const level = Math.max(0, this.options(a.entity).indexOf(this.ha.value(a.entity)));
        const state = level ? `Stufe ${level}` : 'Aus';
        return { ...tile, level, left: level ? (run?.left ?? null) : null, tone: !level ? '' : a.icon === 'seat-heat' ? 'red' : 'blue', state, label: `${a.name}: ${state}${level && run ? `, ${run.text}` : ''}` };
      }
      const on = a.entity.startsWith('switch.') ? this.ha.isOn(a.entity) : this.pressed() === a.entity;
      const state = a.entity.startsWith('switch.') ? (on ? 'An' : 'Aus') : '';
      return { ...tile, left: on ? (run?.left ?? null) : null, tone: !on ? '' : a.icon === 'defrost' ? 'red' : 'blue', state, label: state ? `${a.name}: ${state}${on && run ? `, ${run.text}` : ''}` : a.name };
    });
    return [...lock, ...rest];
  });

  protected readonly tiles = computed(() => this.all().filter((t) => !t.climate));
  /** Zeichen auf dem Foto: was offen ist, sonst das Schloss */
  readonly signs = computed(() => {
    const open = this.all().filter((t) => t.open);
    return open.length ? open : this.all().filter((t) => t.icon === 'lock');
  });
  readonly signKey = computed(() => this.signs().map((t) => t.id).join());
  /** Was zum Klima gehoert, zeigt die Klima-Kachel */
  readonly climate = computed(() => this.all().filter((t) => t.climate));
  readonly any = computed(() => this.tiles().length > 0);

  private options(id: string) {
    return (this.ha.entity(id)?.attributes['options'] as string[] | undefined) ?? [];
  }

  open() {
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  act(t: CarTile) {
    if (t.still) return;
    const [domain] = t.id.split('.');
    if (domain === 'lock') void this.ha.call('lock', t.open ? 'lock' : 'unlock', t.id);
    else if (domain === 'switch') void this.ha.call('switch', this.ha.isOn(t.id) ? 'turn_off' : 'turn_on', t.id);
    else if (domain === 'select') {
      const options = this.options(t.id);
      if (!options.length) return;
      // Wie im Auto: gleich volle Stufe, dann Tipp fuer Tipp herunter bis aus
      const next = (t.level || options.length) - 1;
      const off = t.not ? this.options(t.not)[0] : undefined;
      if (next && t.not && off !== undefined && this.ha.value(t.not) !== off) void this.ha.call('select', 'select_option', t.not, { option: off });
      void this.ha.call('select', 'select_option', t.id, { option: options[next] });
    } else {
      void this.ha.call('button', 'press', t.id);
      this.pressed.set(t.id);
      clearTimeout(this.timer);
      this.timer = setTimeout(() => this.pressed.set(''), 900);
    }
  }
}
