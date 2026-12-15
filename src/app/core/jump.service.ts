import { Injectable, signal } from '@angular/core';

export type View = 'overview' | 'rooms' | 'vacuum' | 'energy' | 'household' | 'settings';

/** Ziel eines Sprungs: eine Seite und darauf ein Block mit `data-jump="…"` oder ein Bereich der Einstellungen */
export interface Jump {
  view: View;
  target?: string;
}

/** Aus einer Kachel heraus springen: das Panel faengt das Ereignis ab, auch durch Shadow-Roots hindurch */
export function jumpFrom(el: Element, jump: Jump) {
  el.dispatchEvent(new CustomEvent<Jump>('wd-navigate', { detail: jump, bubbles: true, composed: true }));
}

/** Das zuletzt angesprungene Ziel, fuer Seiten mit eigenen Bereichen (Einstellungen) */
@Injectable({ providedIn: 'root' })
export class JumpService {
  readonly target = signal<string | undefined>(undefined);
}

/** Sucht den Block auch in verschachtelten Shadow-Roots */
export function findJumpTarget(root: ParentNode, target: string): HTMLElement | null {
  const hit = root.querySelector<HTMLElement>(`[data-jump="${target}"]`);
  if (hit) return hit;
  for (const el of Array.from(root.querySelectorAll('*'))) {
    const found = el.shadowRoot && findJumpTarget(el.shadowRoot, target);
    if (found) return found;
  }
  return null;
}
