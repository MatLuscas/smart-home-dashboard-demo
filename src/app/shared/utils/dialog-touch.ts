import { DestroyRef, inject } from '@angular/core';
import { leaveDialog } from './leave-dialog';
import { swipeCloses } from './swipe.calc';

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

/** Regler, Farbkreis, Verlauf und Tasten zum Halten brauchen die Bewegung selbst */
function ownsTouch(path: EventTarget[]) {
  return path.some((n) => (n instanceof HTMLInputElement && n.type === 'range')
    || (n instanceof Element && !(n instanceof HTMLDialogElement) && getComputedStyle(n).touchAction === 'none'));
}

/** Weg des Dialogs beim Herunterziehen; `anim` haelt ihn am Finger, ohne Styles am Element zu setzen */
interface Pull { dialog: HTMLDialogElement; anim: Animation; y: number; last: { y: number; t: number }; speed: number }

/** So weit reicht die angehaltene Animation, ein Pixel je Millisekunde */
const REACH = 2000;

/**
 * Wischen im offenen Dialog. Am Handy zieht es ihn nach unten und schliesst ihn, wenn sein Inhalt oben steht; nicht nach einer
 * Eingabe, sonst waere sie mit einem Wisch weg. Sonst zieht ein Wischen am Rand die ganze Seite mit, und die HA-App laedt dabei
 * neu: die App zieht ihren Scrollbereich selbst, das laesst sich nur verhindern, indem die Geste gar nicht erst bei ihr ankommt.
 */
export function blockDialogOverscroll() {
  let startX = 0; let startY = 0;
  let pull: Pull | null = null;
  /** Was die erste Bewegung entschieden hat, gilt bis zum Loslassen */
  let mode: 'open' | 'pull' | 'other' = 'other';
  const edited = new WeakSet<HTMLDialogElement>();
  const phone = window.matchMedia('(max-width: 767px)');
  const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  const dialogIn = (path: EventTarget[]) => path.find((n): n is HTMLDialogElement => n instanceof HTMLDialogElement);

  const input = (e: Event) => {
    const path = e.composedPath();
    const dialog = dialogIn(path);
    if (!dialog || edited.has(dialog) || (path[0] instanceof HTMLInputElement && path[0].type === 'range')) return;
    edited.add(dialog);
    dialog.addEventListener('close', () => edited.delete(dialog), { once: true });
  };
  const start = (e: TouchEvent) => {
    if (e.touches.length > 1) { release(false); mode = 'other'; return; }
    startX = e.touches[0]?.clientX ?? 0; startY = e.touches[0]?.clientY ?? 0;
    mode = 'open';
  };
  const move = (e: TouchEvent) => {
    const { clientX: x, clientY: y } = e.touches[0];
    if (pull) {
      if (e.cancelable) e.preventDefault();
      const dt = e.timeStamp - pull.last.t;
      if (dt > 0) pull.speed = (y - pull.last.y) / dt;
      pull.last = { y, t: e.timeStamp };
      pull.anim.currentTime = Math.min(REACH - 1, Math.max(0, y - pull.y));
      return;
    }
    const path = e.composedPath();
    const dialog = dialogIn(path);
    if (!dialog) return;
    // Regler ziehen selbst: ohne diese Bewegung lassen sie sich nur antippen
    if (path.some((n) => n instanceof HTMLInputElement && n.type === 'range')) return;
    const dx = x - startX; const dy = y - startY;
    const scrolls = canScroll(path, dy > 0);
    if (mode === 'open' && Math.hypot(dx, dy) > 6) {
      const free = phone.matches && e.cancelable && !scrolls && !edited.has(dialog) && !ownsTouch(path);
      mode = free && dy > Math.abs(dx) * 1.5 ? 'pull' : 'other';
      if (mode === 'pull') {
        const anim = dialog.animate([{ translate: '0 0' }, { translate: `0 ${REACH}px` }], { duration: REACH, fill: 'both' });
        anim.pause();
        pull = { dialog, anim, y, last: { y, t: e.timeStamp }, speed: 0 };
      }
    }
    if (e.cancelable && !scrolls) e.preventDefault();
  };
  const release = (closes: boolean) => {
    const p = pull;
    if (!p) return;
    pull = null;
    const at = Number(p.anim.currentTime ?? 0);
    p.anim.cancel();
    if (closes) return leaveDialog(p.dialog, at);
    p.dialog.animate([{ translate: `0 ${at}px` }, { translate: '0 0' }],
      { duration: calm.matches ? 1 : 260, easing: 'cubic-bezier(0.2, 0.9, 0.3, 1)' });
  };
  const end = (e: TouchEvent) => {
    if (!pull) return;
    // Vor dem Loslassen stillgehalten: der letzte Schwung zaehlt nicht mehr
    const speed = e.timeStamp - pull.last.t > 80 ? 0 : pull.speed;
    release(e.type === 'touchend' && swipeCloses(pull.last.y - pull.y, speed, pull.dialog.offsetHeight));
  };
  document.addEventListener('input', input);
  document.addEventListener('touchstart', start, { passive: true });
  document.addEventListener('touchmove', move, { passive: false });
  document.addEventListener('touchend', end);
  document.addEventListener('touchcancel', end);
  inject(DestroyRef).onDestroy(() => {
    document.removeEventListener('input', input);
    document.removeEventListener('touchstart', start);
    document.removeEventListener('touchmove', move);
    document.removeEventListener('touchend', end);
    document.removeEventListener('touchcancel', end);
  });
}
