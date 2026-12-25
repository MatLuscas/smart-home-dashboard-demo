const CONTROL = 'button, a, [role="button"], dialog';

/** Der Knopf oder Dialog, zu dem ein Ereignis gehoert, auch durch Shadow-Roots hindurch */
export function controlOf(path: readonly EventTarget[]): Element | null {
  return (path.find((x) => (x as Element).matches?.(CONTROL)) as Element | undefined) ?? null;
}

/**
 * Ein Tipp zaehlt nur dort, wo er auch angefangen hat. Schiebt sich waehrend eines langen Drucks etwas unter den Finger
 * (eine neue Kachel, ein Dialog), schickt der Browser den Klick beim Loslassen sonst dorthin.
 */
export function blockStrayClicks(root: HTMLElement) {
  // undefined: seit dem letzten Klick nichts gedrueckt, etwa bei Tastatur oder Bedienungshilfen
  let from: Element | null | undefined;
  root.addEventListener('pointerdown', (e) => { if (e.isPrimary) from = controlOf(e.composedPath()); }, true);
  root.addEventListener('pointercancel', () => (from = undefined), true);
  root.addEventListener('click', (e) => {
    // detail 0: Tastatur oder .click() aus dem Code
    if (!e.detail) return;
    const start = from;
    from = undefined;
    if (start === undefined || start === controlOf(e.composedPath())) return;
    e.stopPropagation();
    e.preventDefault();
  }, true);
}
