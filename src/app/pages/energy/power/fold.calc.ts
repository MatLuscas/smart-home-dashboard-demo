/** Hoehe der angehefteten Strom-Kachel am Handy: Zahl, heute und ein flacher Verlauf */
export const FOLDED = 220;

/** Hoehen im normalen Zustand: ganze Kachel, Titel samt Abstand, Block mit den Zahlen */
export interface Natural { height: number; title: number; summary: number }

/** Wie weit die Kachel geschrumpft ist: `by` in px, `p` von 0 (gross) bis 1 (klein) */
export interface Fold extends Natural { by: number; p: number }

/**
 * Die Kachel wird genau um das kleiner, was ueber die Kante hinausgescrollt ist (`past`), der Rest der Seite behaelt seinen
 * Platz: so laeuft alles darunter gleichmaessig weiter. null, solange sie ihre volle Groesse hat.
 */
export function foldAt(n: Natural, past: number): Fold | null {
  const room = n.height - FOLDED;
  if (past <= 0 || room <= 0) return null;
  const by = Math.min(past, room);
  return { ...n, by, p: Math.round((by / room) * 1000) / 1000 };
}
