import { DestroyRef, inject, signal } from '@angular/core';

/** Spaltenzahl nach Fensterbreite (Grenzen absteigend, z. B. [1100, 700] = 3, 2 oder 1 Spalten). */
export function responsiveColumns(limits: number[]) {
  const count = () => limits.filter((w) => window.innerWidth <= w).length;
  const cols = signal(limits.length + 1 - count());
  const update = () => cols.set(limits.length + 1 - count());
  window.addEventListener('resize', update);
  inject(DestroyRef).onDestroy(() => window.removeEventListener('resize', update));
  return cols;
}

/**
 * Verteilt Karten auf Spalten, jede kommt in die gerade kuerzeste: jede Karte behaelt ihre eigene Hoehe.
 * Eigene Spalten statt CSS-Spalten, weil Safari Karten dort zerschneidet.
 */
export function distribute<T>(items: T[], cols: number, weight: (item: T) => number): T[][] {
  const out: T[][] = Array.from({ length: cols }, () => []);
  const heights = new Array<number>(cols).fill(0);
  for (const item of items) {
    const i = heights.indexOf(Math.min(...heights));
    out[i].push(item);
    heights[i] += weight(item);
  }
  return out;
}
