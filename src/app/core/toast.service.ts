import { Injectable } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Subject, map, merge, of, switchMap, timer } from 'rxjs';

/** Kurze Meldung unten am Bildschirm: wenn etwas nicht geklappt hat. */
@Injectable({ providedIn: 'root' })
export class ToastService {
  private readonly shown = new Subject<string>();
  /** Eine neue Meldung ersetzt die alte und startet die Zeit neu */
  readonly message = toSignal(
    this.shown.pipe(switchMap((t) => merge(of(t), timer(6000).pipe(map(() => null))))),
    { initialValue: null },
  );

  show(text: string) {
    this.shown.next(text);
  }
}
