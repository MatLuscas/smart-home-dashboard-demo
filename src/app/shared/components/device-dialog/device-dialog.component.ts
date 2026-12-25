import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { LIGHT_ADAPTIVE, LIGHT_ADAPTIVE_PAUSE, ROOMS } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { PowerService, lampLoadId, lampWatts } from '../../../core/power.service';
import { decimal } from '../../utils/format';
import { HistoryListComponent } from '../history-list/history-list.component';
import { IconComponent } from '../icon/icon.component';
import { lampColor } from '../../utils/lamp-color';
import { AutoOffComponent } from '../auto-off/auto-off.component';
import { adaptiveList, tempWord, wheelToHs } from './light.calc';
import { SegDragDirective } from '../../directives/seg-drag.directive';
import { SoftCloseDirective } from '../../directives/soft-close.directive';

type Mode = 'white' | 'color' | 'adaptive';
const DAY = 86_400_000;

/** Eine Lampe oder Steckdose: Schalter, Helligkeit, Weiss, Farbe und Adaptiv, soweit sie es kann, darunter zugeklappt ihr Verlauf der letzten zwei Tage. */
@Component({
  selector: 'wd-device-dialog',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AutoOffComponent, HistoryListComponent, IconComponent, SegDragDirective, SoftCloseDirective],
  templateUrl: './device-dialog.component.html',
  styleUrl: './device-dialog.component.scss',
})
export class DeviceDialogComponent {
  protected readonly ha = inject(HassService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly id = signal('');
  protected readonly entities = computed(() => (this.id() ? [this.id()] : []));
  protected readonly from = signal(0);
  protected readonly to = signal(0);
  /** Nur die Anzeige waehrend des Ziehens, geschickt wird beim Loslassen */
  protected readonly drag = signal<[number, number] | null>(null);
  private readonly chosen = signal<Mode | null>(null);
  /** Der Verlauf steht zugeklappt unter der Steuerung und laedt erst beim Aufklappen */
  protected readonly history = signal(false);
  protected readonly asked = signal(false);
  protected readonly log = viewChild(HistoryListComponent);

  protected toggleHistory() {
    this.asked.set(true);
    this.history.update((open) => !open);
  }

  private readonly power = inject(PowerService);

  private readonly attrs = computed(() => this.ha.entity(this.id())?.attributes ?? {});

  /**
   * Was die Lampe braucht, sobald es gelernt ist: jetzt (nach Helligkeit) und im laufenden Monat aus der Statistik. Die
   * Zahlen kommen nur, wenn eine Ansicht den Strom schon geladen hat (Uebersicht, Energie).
   */
  protected readonly usage = computed(() => {
    const full = lampWatts(this.power.learned().lamps[this.id()]);
    if (full === null) return null;
    const now = this.on() ? full * (this.dimmable() ? this.level() / 100 : 1) : 0;
    const month = new Date(); month.setDate(1); month.setHours(0, 0, 0, 0);
    const kwh = (this.power.loadDays()[lampLoadId(this.id())] ?? []).filter((r) => r.start >= month.getTime()).reduce((a, r) => a + Math.max(0, r.change ?? 0), 0);
    const label = new Date().toLocaleDateString('de-DE', { month: 'long' });
    return `${this.on() ? `${decimal(now, now < 10 ? 1 : 0)} W · ` : ''}${label} ${decimal(kwh, 2)} kWh · ${decimal(kwh * this.power.price(), 2)} €`;
  });
  private readonly modes = computed<string[]>(() => (this.id().startsWith('light.') ? this.attrs()['supported_color_modes'] ?? [] : []));
  protected readonly name = computed(() => this.ha.name(this.id()));
  /** Steht die Lampe in einem Raum mit Bewegungsmelder-Schalter, laesst sich dort Dauerlicht waehlen */
  protected readonly autoOff = computed(() => {
    const room = ROOMS.find((r) => r.autoOff && [r.toggle, ...r.members, ...(r.extras ?? [])].includes(this.id()));
    return room?.autoOff && this.ha.entity(room.autoOff) ? room : null;
  });
  protected readonly on = computed(() => this.ha.isOn(this.id()));
  protected readonly dimmable = computed(() => this.modes().some((m) => m !== 'onoff'));
  /** Gerade erst eingeschaltet kennt HA die Helligkeit noch nicht, der Regler spraenge sonst von 100 % */
  protected readonly showLevel = computed(() => this.dimmable() && this.on() && this.attrs()['brightness'] != null);
  protected readonly hasWhite = computed(() => this.modes().includes('color_temp'));
  protected readonly hasColor = computed(() => this.modes().some((m) => ['hs', 'xy', 'rgb', 'rgbw', 'rgbww'].includes(m)));
  protected readonly canAdapt = computed(() => this.hasWhite() && !!this.ha.entity(LIGHT_ADAPTIVE));
  protected readonly level = computed(() => Math.round(((this.attrs()['brightness'] ?? 255) / 255) * 100));
  protected readonly kelvin = computed(() => this.attrs()['color_temp_kelvin'] ?? this.attrs()['min_color_temp_kelvin'] ?? 2700);
  protected readonly tempWord = computed(() => tempWord(this.kelvin()));
  protected readonly color = computed(() => lampColor(this.attrs()));
  protected readonly kelvinMin = computed(() => this.attrs()['min_color_temp_kelvin'] ?? 2000);
  protected readonly kelvinMax = computed(() => this.attrs()['max_color_temp_kelvin'] ?? 6500);
  private readonly adaptive = computed(() => adaptiveList(this.ha.value(LIGHT_ADAPTIVE)));
  protected readonly paused = computed(() => adaptiveList(this.ha.value(LIGHT_ADAPTIVE_PAUSE)).includes(this.id()));

  protected readonly mode = computed<Mode>(() => {
    const c = this.chosen();
    if (c) return c;
    if (this.adaptive().includes(this.id())) return 'adaptive';
    return this.hasColor() && this.attrs()['color_mode'] !== 'color_temp' && (!this.hasWhite() || !!this.attrs()['hs_color']) ? 'color' : 'white';
  });
  protected readonly tabs = computed(() => [
    ...(this.hasWhite() ? [{ id: 'white' as Mode, label: 'Weiß' }] : []),
    ...(this.hasColor() ? [{ id: 'color' as Mode, label: 'Farbe' }] : []),
    ...(this.canAdapt() ? [{ id: 'adaptive' as Mode, label: 'Adaptiv' }] : []),
  ]);
  /** Position auf dem Rad: Farbton als Winkel, Saettigung als Abstand von der Mitte */
  protected readonly marker = computed(() => {
    const [h, s] = this.drag() ?? (this.attrs()['hs_color'] as [number, number] | undefined) ?? [0, 0];
    const a = ((h - 90) * Math.PI) / 180;
    return { x: 50 + Math.cos(a) * (s / 2), y: 50 + Math.sin(a) * (s / 2), hue: h, sat: s };
  });

  open(id: string) {
    const now = Date.now();
    this.id.set(id);
    this.chosen.set(null);
    this.history.set(false);
    this.asked.set(false);
    this.from.set(now - 2 * DAY);
    this.to.set(now);
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  protected setLevel(pct: string) {
    const kelvin = this.ha.adaptiveKelvin(this.id());
    this.ha.call('light', 'turn_on', this.id(), { brightness_pct: Number(pct), ...(kelvin ? { color_temp_kelvin: kelvin } : {}) });
  }

  protected setKelvin(kelvin: string) {
    this.setAdaptive(false);
    this.ha.call('light', 'turn_on', this.id(), { color_temp_kelvin: Number(kelvin) });
  }

  protected setMode(m: Mode) {
    this.chosen.set(m);
    this.setAdaptive(m === 'adaptive');
  }

  private setAdaptive(on: boolean) {
    const list = this.adaptive();
    const has = list.includes(this.id());
    if (has === on) return;
    const next = on ? [...list, this.id()] : list.filter((x) => x !== this.id());
    this.ha.call('input_text', 'set_value', LIGHT_ADAPTIVE, { value: next.join(',') });
  }

  private pointTo(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.drag.set(wheelToHs(e.clientX - box.left, e.clientY - box.top, box.width));
  }

  protected press(e: PointerEvent) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.pointTo(e);
  }

  protected move(e: PointerEvent) {
    if (this.drag()) this.pointTo(e);
  }

  protected release() {
    const hs = this.drag();
    if (!hs) return;
    this.setAdaptive(false);
    this.ha.call('light', 'turn_on', this.id(), { hs_color: hs }).finally(() => this.drag.set(null));
  }

  /** Das Rad laesst sich auch ohne Zeiger bedienen: links und rechts der Farbton, hoch und runter die Saettigung */
  protected key(e: KeyboardEvent) {
    const m = this.marker();
    const next: Record<string, [number, number]> = {
      ArrowLeft: [(m.hue + 345) % 360, m.sat], ArrowRight: [(m.hue + 15) % 360, m.sat],
      ArrowUp: [m.hue, Math.min(100, m.sat + 10)], ArrowDown: [m.hue, Math.max(0, m.sat - 10)],
    };
    const hs = next[e.key];
    if (!hs) return;
    e.preventDefault();
    this.drag.set(hs);
    this.release();
  }
}
