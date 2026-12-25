const leaving = new WeakSet<HTMLDialogElement>();
const LEAVE_MS = 180;

/**
 * Dialog erst nach unten ausblenden, dann schliessen. Nur mit CSS ginge es in Safari hart zu: der Browser nimmt ihn beim Schliessen
 * sofort aus der obersten Ebene. `from` ist, wie weit ihn der Finger schon gezogen hat.
 */
export function leaveDialog(d: HTMLDialogElement, from = 0) {
  if (!d.open || leaving.has(d)) return;
  // SoftCloseDirective ersetzt `close` am Element
  const shut = () => HTMLDialogElement.prototype.close.call(d);
  if (document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches) return shut();
  leaving.add(d);
  const to = from ? d.offsetHeight + 200 : 24;
  const timing: KeyframeAnimationOptions = { duration: LEAVE_MS, easing: 'ease-in', fill: 'forwards' };
  const anims = [d.animate([{ translate: `0 ${from}px`, opacity: 1 }, { translate: `0 ${to}px`, opacity: 0 }], timing)];
  try {
    anims.push(d.animate([{ opacity: 1 }, { opacity: 0 }], { ...timing, pseudoElement: '::backdrop' }));
  } catch { /* dann verschwindet der Hintergrund am Ende */ }
  // Nach der Uhr: im Hintergrund meldet sich eine Animation nicht mehr
  setTimeout(() => {
    leaving.delete(d);
    shut();
    // Die Uebergaenge aus _dialog.scss laufen noch, bis dahin bleibt er unsichtbar
    setTimeout(() => anims.forEach((a) => a.cancel()), d.open ? 0 : 200);
  }, LEAVE_MS);
}
