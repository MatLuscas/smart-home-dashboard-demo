import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, effect, inject, signal, viewChild } from '@angular/core';
import { PEOPLE, TASKS, TASKS_FOR, VACATION } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { TaskItem, describe, nextDue, rhythmText, toTask, withRhythm, withVacation } from './tasks.calc';
import { afterClose } from '../../../shared/utils/after-close';
import { SoftCloseDirective } from '../../../shared/directives/soft-close.directive';

const SOON = 2;

/**
 * Wiederkehrende Aufgaben im Haushalt: oben, was bis uebermorgen faellig ist, der Rest klappt auf.
 * Antippen oeffnet die Aufgabe mit Rhythmus, Verlauf, Erledigt und Loeschen; Neu legt sie im selben Dialog an.
 * Im Urlaub ruhen Aufgaben, die nicht ausdruecklich weiterlaufen; HA schiebt sie danach um die Urlaubstage (Automation aufgaben_nach_urlaub).
 */
@Component({
  selector: 'wd-tasks-card',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NgTemplateOutlet, SoftCloseDirective],
  templateUrl: './tasks-card.component.html',
  styleUrl: './tasks-card.component.scss',
  host: { '[class.hidden]': '!visible()' },
})
export class TasksCardComponent {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly rhythms = [0, ...TASKS.rhythms].map((every) => ({ every, label: rhythmText(every) }));
  private readonly items = signal<TaskItem[]>([]);
  /** Offener Dialog: eine Aufgabe (uid) oder 'new' */
  protected readonly editing = signal<string | null>(null);
  /** Im Dialog gewaehlt: Eigener Abstand, das Feld fuer die Tage steht dann da */
  protected readonly custom = signal(false);
  protected readonly showLater = signal(false);

  /** Wer gerade angemeldet ist, als Name aus PEOPLE */
  private readonly me = computed(() => {
    const id = this.ha.userId();
    return PEOPLE.find((p) => this.ha.entity(p.entity)?.attributes['user_id'] === id)?.name ?? '';
  });
  /** Zum Ausprobieren erst nur fuer die Personen in der privaten Konfiguration */
  protected readonly visible = computed(() => !!this.ha.entity(TASKS.entity) && TASKS_FOR.includes(this.me()));

  private readonly all = computed(() => {
    const now = this.data.now();
    const vacation = this.ha.isOn(VACATION);
    return this.items().map((i) => toTask(i, now, vacation)).sort((a, b) => a.days - b.days || a.name.localeCompare(b.name));
  });
  protected readonly later = computed(() => this.all().filter((t) => t.days > SOON));
  protected readonly soon = computed(() => this.all().filter((t) => t.days <= SOON));
  protected readonly empty = computed(() => !this.all().length);
  protected readonly task = computed(() => this.all().find((t) => t.uid === this.editing()) ?? null);

  // Termine der Autos liegen in derselben Liste, stehen aber beim Auto
  private readonly subscribe = effect((onCleanup) => {
    const connection = this.ha.connection();
    if (!connection || !this.visible()) return;
    let stop: (() => void) | undefined;
    let gone = false;
    connection.subscribeMessage<{ items: TaskItem[] }>((m) => this.items.set((m.items ?? []).filter((i) => !i.description?.startsWith('Auto: '))), { type: 'todo/item/subscribe', entity_id: TASKS.entity })
      .then((u) => { if (gone) u(); else stop = u; })
      .catch(() => this.items.set([]));
    onCleanup(() => { gone = true; stop?.(); });
  });

  protected isPreset(every: number) {
    return every === 0 || TASKS.rhythms.includes(every);
  }

  protected open(uid: string) {
    const t = this.all().find((x) => x.uid === uid);
    this.editing.set(uid);
    this.custom.set(!!t && !this.isPreset(t.every));
    this.dlg().nativeElement.showModal();
  }

  protected close() {
    this.dlg().nativeElement.close();
  }

  protected closed() {
    afterClose(this.dlg().nativeElement, () => this.editing.set(null));
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.close();
  }

  /** Der Abstand aus Auswahl und Feld; bei Eigener Abstand zaehlt das Feld */
  private every(select: HTMLSelectElement, days: HTMLInputElement | undefined) {
    return select.value === 'custom' ? Math.round(Number(days?.value)) : Number(select.value);
  }

  protected create(name: HTMLInputElement, select: HTMLSelectElement, days?: HTMLInputElement) {
    const item = name.value.trim();
    const every = this.every(select, days);
    if (!item || !(every >= 0) || (select.value === 'custom' && !every)) return;
    const due = every ? { due_date: nextDue(0, new Date()) } : {};
    void this.ha.call('todo', 'add_item', TASKS.entity, { item, ...due, description: describe(every) });
    this.close();
  }

  /** Neuer Abstand gilt sofort; die naechste Faelligkeit rechnet ab heute */
  protected setRhythm(select: HTMLSelectElement, days?: HTMLInputElement) {
    const t = this.task();
    if (select.value === 'custom' && !days?.value) { this.custom.set(true); return; }
    this.custom.set(select.value === 'custom');
    const every = this.every(select, days);
    if (!t || !(every >= 0)) return;
    const due = every ? { due_date: nextDue(every, new Date()) } : {};
    void this.ha.call('todo', 'update_item', TASKS.entity, { item: t.uid, ...due, description: withRhythm(every, this.descriptionOf(t.uid)) });
  }

  protected done(uid: string) {
    const t = this.all().find((x) => x.uid === uid);
    if (!t) return;
    const now = new Date();
    const due = t.every ? { due_date: nextDue(t.every, now) } : {};
    void this.ha.call('todo', 'update_item', TASKS.entity, { item: t.uid, ...due, description: describe(t.every, this.me(), now, this.descriptionOf(t.uid)) });
  }

  protected setInVacation(uid: string, on: boolean) {
    void this.ha.call('todo', 'update_item', TASKS.entity, { item: uid, description: withVacation(on, this.descriptionOf(uid)) });
  }

  protected remove(uid: string) {
    this.close();
    void this.ha.call('todo', 'remove_item', TASKS.entity, { item: uid });
  }

  private descriptionOf(uid: string) {
    return this.items().find((i) => i.uid === uid)?.description;
  }
}
