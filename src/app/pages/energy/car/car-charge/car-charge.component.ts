import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { CarConfig } from '../../../../core/config';
import { DataService } from '../../../../core/data.service';
import { rowTime } from '../../../../core/history';
import { HassService } from '../../../../core/hass.service';
import { PowerService } from '../../../../core/power.service';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { SegDragDirective } from '../../../../shared/directives/seg-drag.directive';
import { SoftCloseDirective } from '../../../../shared/directives/soft-close.directive';
import { SwapDirective } from '../../../../shared/directives/swap.directive';
import { ChargePoint, chargeCurve, lastCharge } from './curve.calc';

const DAY = 86_400_000;
const hm = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

/** Ladekurve und Ladeziel, geht per Tipp auf den Akkubalken auf */
@Component({
  selector: 'wd-car-charge',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SegDragDirective, SoftCloseDirective, SwapDirective],
  templateUrl: './car-charge.component.html',
  styleUrl: './car-charge.component.scss',
})
export class CarChargeComponent {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly power = inject(PowerService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  readonly car = input.required<CarConfig>();
  readonly on = input(false);
  readonly goal = input<number | null>(null);
  readonly charging = input(false);
  readonly toggled = output<void>();
  protected readonly goals = [80, 90, 100];

  private readonly shown = signal(false);
  private readonly loaded = signal<{ id: string; points: ChargePoint[] } | null>(null);
  private readonly minute = computed(() => Math.floor(this.data.now().getTime() / 60_000));

  constructor() {
    // Offen jede Minute neu und sofort, wenn das Laden beginnt oder endet
    effect(() => {
      this.minute();
      this.charging();
      const id = this.car().chargePower;
      if (this.shown() && id) untracked(() => this.load(id));
    });
    inject(DestroyRef).onDestroy(() => this.shown.set(false));
  }

  private load(id: string) {
    this.power.stateRows([id], new Date(Date.now() - 3 * DAY))
      .then((r) => {
        const points = (r[id] ?? []).map((p) => ({ t: rowTime(p), kw: Number(p.s) })).filter((p) => Number.isFinite(p.kw));
        if (this.car().chargePower === id) this.loaded.set({ id, points });
      })
      .catch(() => { /* naechster Versuch in einer Minute, die Kurve behaelt ihren Stand */ });
  }

  protected readonly curve = computed(() => {
    const l = this.loaded();
    const last = l && l.id === this.car().chargePower ? lastCharge(l.points, this.data.now().getTime()) : null;
    if (!last) return null;
    const c = chargeCurve(last);
    const today = new Date(c.from).toDateString() === this.data.now().toDateString();
    return {
      ...c, start: hm(c.from), stop: this.charging() ? 'Jetzt' : hm(c.end),
      title: this.charging() ? 'Ladekurve' : `Zuletzt ${today ? 'heute' : new Date(c.from).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' })}`,
    };
  });

  protected setGoal(value: number) {
    const id = this.car().chargeLimit;
    if (id) void this.ha.call('number', 'set_value', id, { value });
  }

  open() {
    this.shown.set(true);
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closed() {
    this.shown.set(false);
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }
}
