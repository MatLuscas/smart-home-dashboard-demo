import { Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Subject, map, merge, of, switchMap, timer } from 'rxjs';

/** Kurze Meldung unten am Bildschirm, wenn etwas nicht geklappt hat. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly shown = new Subject<string>();
  /** Eine neue Meldung ersetzt die alte und startet die 6 Sekunden neu */
  readonly message = toSignal(
    this.shown.pipe(switchMap((message) => merge(of(message), timer(6000).pipe(map(() => ''))))),
    { initialValue: '' },
  );

  show(message: string) {
    this.shown.next(message);
  }
}
