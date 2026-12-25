import { DestroyRef, Signal, inject, signal } from '@angular/core';

/** Ob die Abfrage gerade passt, folgt Drehen und Groesse des Fensters */
export function mediaQuery(query: string): Signal<boolean> {
  const list = window.matchMedia(query);
  const on = signal(list.matches);
  const update = () => on.set(list.matches);
  list.addEventListener('change', update);
  inject(DestroyRef).onDestroy(() => list.removeEventListener('change', update));
  return on.asReadonly();
}
