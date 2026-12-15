import { ApplicationRef, createComponent } from '@angular/core';
import { PullRefreshComponent } from './pull-refresh/pull-refresh.component';

/**
 * Nur fuer die eigene Seite (Home-Bildschirm-App auf dem iPhone): kein Zoomen und Herunterziehen zum Neuladen.
 * Steht im Code statt in index.html, weil iOS die index.html lange im Cache haelt.
 */
export function setupStandaloneTouch(app: ApplicationRef) {
  document.querySelector('meta[name="viewport"]')?.setAttribute('content',
    'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover');
  // Zwei-Finger-Zoom meldet Safari als gesture*
  for (const ev of ['gesturestart', 'gesturechange']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  const ring = createComponent(PullRefreshComponent, { environmentInjector: app.injector });
  app.attachView(ring.hostView);
  document.body.appendChild(ring.location.nativeElement);
  restoreAfterKeyboard();
}

/**
 * iOS laesst nach dem Schliessen der Tastatur die fixe Leiste unten manchmal auf halber Hoehe stehen (die Tastatur
 * ist weg, die App rechnet noch mit ihr). Ein Scrollen auf die aktuelle Position gleicht das wieder ab.
 */
function restoreAfterKeyboard() {
  const sync = () => setTimeout(() => window.scrollTo(window.scrollX, window.scrollY), 120);
  document.addEventListener('focusout', sync);
  window.visualViewport?.addEventListener('resize', sync);
}
