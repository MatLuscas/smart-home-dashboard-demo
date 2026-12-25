import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { VACUUM } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { VacuumPlan, WEEK, daysText, newPlan, parsePlan, planError, roomsForSave } from './vacuum-plans.calc';
import { SegDragDirective } from '../../../shared/directives/seg-drag.directive';
import { afterClose } from '../../../shared/utils/after-close';
import { SoftCloseDirective } from '../../../shared/directives/soft-close.directive';

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Plaene fuer Robi: Tage, Zeitfenster, Raeume und ein Satz Einstellungen. Die Ausfuehrung liegt in HA. */
@Component({
  selector: 'wd-vacuum-plans',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SegDragDirective, SoftCloseDirective],
  templateUrl: './vacuum-plans.component.html',
  styleUrl: './vacuum-plans.component.scss',
})
export class VacuumPlansComponent {
  private readonly ha = inject(HassService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly week = WEEK;
  protected readonly rooms = VACUUM.rooms;
  protected readonly modes = VACUUM.modes;
  protected readonly fanModes = VACUUM.fanModes;
  protected readonly waterModes = VACUUM.waterModes;
  protected readonly showInfo = signal(false);
  protected readonly showCleaning = signal(false);
  /** Offener Plan im Dialog */
  protected readonly edit = signal<{ entity: string; plan: VacuumPlan; rooms: number[]; existing: boolean } | null>(null);

  private readonly slots = computed(() =>
    VACUUM.plans.filter((entity) => this.ha.entity(entity)).map((entity) => ({ entity, plan: parsePlan(this.ha.value(entity)) })));

  protected readonly available = computed(() => this.slots().length > 0);
  protected readonly freeSlot = computed(() => this.slots().find((s) => !s.plan)?.entity);

  protected readonly plans = computed(() => this.slots().flatMap(({ entity, plan }) => {
    if (!plan) return [];
    const roomNames = VACUUM.rooms.filter((r) => plan.rooms.includes(r.id)).map((r) => r.name);
    const mode = VACUUM.modes.find((m) => m.value === plan.mode)?.label ?? plan.mode;
    return [{
      entity, plan,
      title: `${daysText(plan.days)} · ab ${plan.from}`,
      detail: `${plan.rooms.length ? roomNames.join(', ') : 'Ganze Wohnung'} · ${mode} · ${plan.force ? `spätestens ${plan.forceFrom}` : `Start bis ${plan.to}`}`,
      ranToday: plan.last === today(),
    }];
  }));

  protected readonly error = computed(() => {
    const e = this.edit();
    if (!e) return '';
    return e.rooms.length ? planError(e.plan) : 'Mindestens einen Raum wählen';
  });

  /** Die eingeklappten Einstellungen in einer Zeile */
  protected cleaning(plan: VacuumPlan) {
    const mode = VACUUM.modes.find((m) => m.value === plan.mode)?.label ?? plan.mode;
    const fan = VACUUM.fanModes.find((o) => o[0] === plan.fan)?.[1] ?? plan.fan;
    const water = VACUUM.waterModes.find((o) => o[0] === plan.water)?.[1] ?? plan.water;
    return `${mode} · ${fan} · ${water}`;
  }

  protected add(entity: string) {
    this.open(entity, newPlan(), false);
  }

  protected open(entity: string, plan: VacuumPlan, existing = true) {
    const rooms = plan.rooms.length ? plan.rooms : VACUUM.rooms.map((r) => r.id);
    this.showCleaning.set(false);
    this.edit.set({ entity, plan: structuredClone(plan), rooms: [...rooms], existing });
    this.dlg().nativeElement.showModal();
  }

  protected patch(change: Partial<VacuumPlan>) {
    this.edit.update((e) => e && { ...e, plan: { ...e.plan, ...change } });
  }

  protected toggleDay(id: number) {
    const days = this.edit()!.plan.days;
    this.patch({ days: days.includes(id) ? days.filter((d) => d !== id) : [...days, id].sort((a, b) => a - b) });
  }

  protected toggleRoom(id: number) {
    this.edit.update((e) => e && { ...e, rooms: e.rooms.includes(id) ? e.rooms.filter((r) => r !== id) : [...e.rooms, id] });
  }

  protected value(e: Event) {
    return (e.target as HTMLInputElement).value;
  }

  protected flip(entity: string, plan: VacuumPlan) {
    this.write(entity, { ...plan, on: !plan.on }).catch(() => undefined);
  }

  protected async save() {
    const e = this.edit();
    if (!e || this.error()) return;
    const rooms = roomsForSave(e.rooms, VACUUM.rooms.map((r) => r.id));
    try {
      await this.write(e.entity, { ...e.plan, rooms });
      this.close();
    } catch {
      // Die Meldung kommt von HassService, der Dialog bleibt offen
    }
  }

  protected async remove() {
    const e = this.edit();
    if (!e || !confirm('Plan löschen?')) return;
    try {
      await this.ha.call('input_text', 'set_value', e.entity, { value: '' });
      this.close();
    } catch {
      // Die Meldung kommt von HassService
    }
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closed() {
    afterClose(this.dlg().nativeElement, () => this.edit.set(null));
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  private write(entity: string, plan: VacuumPlan) {
    return this.ha.call('input_text', 'set_value', entity, { value: JSON.stringify(plan) });
  }
}
