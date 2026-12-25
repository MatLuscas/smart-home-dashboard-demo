import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, inject, viewChild } from '@angular/core';
import { TV } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { IconComponent } from '../icon/icon.component';
import { Pad, appName, padKey, tvOn } from './tv-remote.calc';
import { SoftCloseDirective } from '../../directives/soft-close.directive';

/** So lange gedrueckt, beginnt eine Taste sich zu wiederholen, danach in diesem Takt */
const HOLD_MS = 450;
const REPEAT_MS = 180;

/**
 * Fernbedienung fuer den Fernseher: Ein und Aus, ein rundes Steuerkreuz zum Tippen oder Wischen mit OK in der Mitte,
 * Zurueck, Home und Menue, darunter wie auf einer echten Fernbedienung links die Lautstaerke- und rechts die Kanalwippe,
 * dazwischen Ton aus und Wiedergabe, unten Netflix und YouTube. Gehaltene Pfeile, Lautstaerke und Kanal wiederholen sich.
 */
@Component({
  selector: 'wd-tv-remote',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SoftCloseDirective],
  templateUrl: './tv-remote.component.html',
  styleUrl: './tv-remote.component.scss',
})
export class TvRemoteComponent {
  protected readonly ha = inject(HassService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly name = TV.name;
  protected readonly apps = TV.apps.map((a) => ({ ...a, logo: a.name.toLowerCase() }));
  protected readonly on = computed(() => tvOn(this.ha.value(TV.media)));
  protected readonly state = computed(() => {
    if (!this.on()) return 'Aus';
    const app = appName(this.ha.entity(TV.media)?.attributes['app_id'] as string | undefined, TV.appNames);
    return app ? `An · ${app}` : 'An';
  });

  private timer: ReturnType<typeof setTimeout> | undefined;
  /** Druck auf dem Steuerkreuz: Startpunkt und Mitte des Kreises */
  private press: { x: number; y: number; cx: number; cy: number; r: number; held: boolean } | null = null;

  constructor() {
    inject(DestroyRef).onDestroy(() => this.stop());
  }

  open() {
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.stop();
    this.dlg().nativeElement.close();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  protected power() {
    if (this.on()) this.ha.call('media_player', 'turn_off', TV.media);
    else this.ha.call('script', 'turn_on', TV.powerOn);
  }

  /** Startet eine App; ist der Fernseher aus, schaltet Android TV ihn dabei ein */
  protected launch(activity: string) {
    this.ha.call('remote', 'turn_on', TV.remote, { activity });
  }

  protected send(command: string) {
    this.ha.call('remote', 'send_command', TV.remote, { command });
  }

  /** Lautstaerke und Kanal: einmal beim Druecken, gehalten wiederholt */
  protected hold(e: PointerEvent, command: string) {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    this.send(command);
    this.repeat(() => command);
  }

  protected padDown(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const box = el.getBoundingClientRect();
    this.press = { x: e.clientX, y: e.clientY, cx: box.left + box.width / 2, cy: box.top + box.height / 2, r: box.width / 2, held: false };
    // Gehalten am Rand wiederholt den Pfeil; die Mitte wiederholt nicht, OK zweimal waere eine andere Auswahl
    const p = this.press;
    const key = padKey(0, 0, p.x - p.cx, p.y - p.cy, p.r);
    if (key !== 'DPAD_CENTER') this.repeat(() => { if (this.press) this.press.held = true; return key; });
  }

  protected padUp(e: PointerEvent) {
    const p = this.press;
    this.stop();
    if (!p || p.held) return;
    this.send(padKey(e.clientX - p.x, e.clientY - p.y, p.x - p.cx, p.y - p.cy, p.r));
  }

  protected stop() {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.press = null;
  }

  /** Die Pfeile des Steuerkreuzes lassen sich auch mit der Tastatur bedienen */
  protected padKey(e: KeyboardEvent) {
    const keys: Record<string, Pad> = { ArrowUp: 'DPAD_UP', ArrowDown: 'DPAD_DOWN', ArrowLeft: 'DPAD_LEFT', ArrowRight: 'DPAD_RIGHT', Enter: 'DPAD_CENTER', ' ': 'DPAD_CENTER' };
    const key = keys[e.key];
    if (!key) return;
    e.preventDefault();
    this.send(key);
  }

  private repeat(next: () => string) {
    clearTimeout(this.timer);
    const tick = () => {
      this.send(next());
      this.timer = setTimeout(tick, REPEAT_MS);
    };
    this.timer = setTimeout(tick, HOLD_MS);
  }
}
