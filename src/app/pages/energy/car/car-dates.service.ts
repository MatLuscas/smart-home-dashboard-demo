import { Injectable, effect, inject, signal } from '@angular/core';
import { TASKS } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { CarDateItem, carDates } from './car.calc';

/** Termine aller Autos aus der Aufgabenliste von HA, fuer den Dialog und die Plakette am Kennzeichen */
@Injectable({ providedIn: 'root' })
export class CarDatesService {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  readonly items = signal<CarDateItem[]>([]);

  private readonly subscribe = effect((onCleanup) => {
    const connection = this.ha.connection();
    if (!connection || !this.ha.ready()) return;
    let stop: (() => void) | undefined;
    let gone = false;
    connection.subscribeMessage<{ items: CarDateItem[] }>((m) => this.items.set(m.items ?? []), { type: 'todo/item/subscribe', entity_id: TASKS.entity })
      .then((u) => { if (gone) u(); else stop = u; })
      .catch(() => this.items.set([]));
    onCleanup(() => { gone = true; stop?.(); });
  });

  /** Monat der naechsten Hauptuntersuchung (JJJJ-MM), '' ohne Termin */
  hu(car: string) {
    return carDates(this.items(), car, this.data.now()).find((d) => /^(tüv|hu|hauptuntersuchung)\b/i.test(d.name))?.due.slice(0, 7) ?? '';
  }
}
