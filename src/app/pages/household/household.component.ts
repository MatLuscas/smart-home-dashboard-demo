import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, effect, inject, signal } from '@angular/core';
import { BRING_LISTS, DRYER } from '../../core/config';
import { DataService } from '../../core/data.service';
import { LaundryService } from '../../core/laundry.service';
import { HassService } from '../../core/hass.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { MachineTileComponent } from '../../shared/components/machine-tile/machine-tile.component';
import { EventsCardComponent } from '../../shared/components/events-card/events-card.component';
import { TasksCardComponent } from './tasks-card/tasks-card.component';
import { WasteCardComponent } from '../../shared/components/waste-card/waste-card.component';

interface TodoItem { uid: string; summary: string; status: 'needs_action' | 'completed'; description?: string }

/** Alltag: Bring-Einkaufsliste als Zeilen (antippen = gekauft), Aufgaben, Waesche (Waschmaschine und Trockner), Abholtermine, Termine. Handy suchen steht im Kopf. */
@Component({
  selector: 'wd-household',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, EventsCardComponent, MachineTileComponent, TasksCardComponent, WasteCardComponent],
  templateUrl: './household.component.html',
  styleUrl: './household.component.scss',
})
export class HouseholdComponent {
  protected readonly ha = inject(HassService);
  protected readonly data = inject(DataService);
  private readonly laundry = inject(LaundryService);

  protected readonly lists = BRING_LISTS;
  /** Wer unterwegs ist, dessen Handy liegt kaum in der Wohnung */
  protected readonly list = signal(BRING_LISTS[0].entity);
  protected readonly showBought = signal(false);
  private readonly items = signal<TodoItem[]>([]);

  protected readonly open = computed(() => this.items().filter((i) => i.status === 'needs_action'));
  protected readonly bought = computed(() => this.items().filter((i) => i.status === 'completed'));
  /** Waesche: links die Waschmaschine, sie kommt zuerst dran, rechts der Trockner; darunter Warnungen des Trockners */
  protected readonly machines = computed(() => [this.laundry.washer(), this.laundry.dryer()]);
  protected readonly warnings = computed(() => {
    const active = !!this.data.dryer()?.active;
    return DRYER.warnings.filter((w) => this.ha.isOn(w.entity) && (!('onlyActive' in w) || active)).map((w) => w.text);
  });
  /** HA meldet jede Aenderung der Liste, auch die aus der Bring-App */
  private readonly subscribe = effect((onCleanup) => {
    const connection = this.ha.connection();
    if (!connection) return;
    const entity = this.list();
    let stop: (() => void) | undefined;
    let gone = false;
    connection.subscribeMessage<{ items: TodoItem[] }>((m) => this.items.set(m.items ?? []), { type: 'todo/item/subscribe', entity_id: entity })
      .then((u) => { if (gone) u(); else stop = u; })
      .catch(() => this.items.set([]));
    onCleanup(() => { gone = true; stop?.(); });
  });

  /** Der Zusatz steht bei Bring in der Beschreibung des Artikels */
  protected add(field: HTMLInputElement, amount: HTMLInputElement) {
    const item = field.value.trim();
    if (!item) return;
    const description = amount.value.trim();
    field.value = '';
    amount.value = '';
    field.focus();
    void this.ha.call('todo', 'add_item', this.list(), description ? { item, description } : { item });
  }

  /** Gerade angetippte Eintraege: sie zeigen kurz den Haken (oder werden gruen), bevor die Liste sie verschiebt */
  protected readonly leaving = signal(new Set<string>());

  protected tick(i: TodoItem, done: boolean) {
    if (this.leaving().has(i.uid)) return;
    this.leaving.update((s) => new Set(s).add(i.uid));
    setTimeout(() => {
      this.setDone(i, done);
      // HA schickt die geaenderte Liste gleich nach; bis dahin bleibt der Eintrag markiert
      setTimeout(() => this.leaving.update((s) => { const n = new Set(s); n.delete(i.uid); return n; }), 1500);
    }, 450);
  }

  protected setDone(i: TodoItem, done: boolean) {
    void this.ha.call('todo', 'update_item', this.list(), { item: i.uid, status: done ? 'completed' : 'needs_action' });
  }

}
