import { DestroyRef, inject } from '@angular/core';

/** Das Element im Pfad, das in dieser Richtung noch scrollen kann */
function canScroll(path: EventTarget[], down: boolean) {
  for (const n of path) {
    if (!(n instanceof HTMLElement)) continue;
    if (n.scrollHeight > n.clientHeight && /auto|scroll/.test(getComputedStyle(n).overflowY)) {
      const room = down ? n.scrollTop > 0 : n.scrollTop + n.clientHeight < n.scrollHeight - 1;
      if (room) return true;
    }
    if (n instanceof HTMLDialogElement) return false;
  }
  return false;
}

/**
 * Im offenen Dialog zieht ein Wischen am Rand sonst die ganze Seite mit, und die HA-App laedt dabei neu.
 * Die App zieht ihren Scrollbereich selbst, das laesst sich nur verhindern, indem die Geste gar nicht erst bei ihr ankommt.
 */
export function blockDialogOverscroll() {
  let startY = 0;
  const start = (e: TouchEvent) => { startY = e.touches[0]?.clientY ?? 0; };
  const move = (e: TouchEvent) => {
    const path = e.composedPath();
    if (!path.some((n) => n instanceof HTMLDialogElement)) return;
    // Regler ziehen selbst: ohne diese Bewegung lassen sie sich nur antippen
    if (path.some((n) => n instanceof HTMLInputElement && n.type === 'range')) return;
    if (e.cancelable && !canScroll(path, e.touches[0].clientY > startY)) e.preventDefault();
  };
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  inject(DestroyRef).onDestroy(() => {
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
  });
}
