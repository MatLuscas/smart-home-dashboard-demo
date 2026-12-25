import { createCustomElement } from '@angular/elements';
import { createApplication } from '@angular/platform-browser';
import { appConfig } from './app/app.config';
import { PanelComponent, lastLight } from './app/layout/panel/panel.component';
import { HassBackend, HassHost } from './app/core/backend/hass-backend';

/** Schriften liegen beim Dashboard statt bei Google. Sie muessen im Dokument geladen werden, @font-face wirkt nicht aus dem Shadow DOM heraus. */
function loadFonts() {
  if (document.getElementById('wohnung-dashboard-fonts')) return;
  const link = document.createElement('link');
  link.id = 'wohnung-dashboard-fonts';
  link.rel = 'stylesheet';
  link.href = new URL('./fonts/fonts.css?v=2', import.meta.url).href;
  document.head.appendChild(link);
}

loadFonts();
// Eigene Seite: sofort im richtigen Hell/Dunkel-Hintergrund, nicht erst nach dem Start von Angular
if (!document.querySelector('home-assistant')) {
  const light = lastLight();
  document.documentElement.classList.toggle('light', light);
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', light ? '#eef0f3' : '#0d0f12');
}
createApplication(appConfig)
  .then((app) => {
    if (!customElements.get('wohnung-dashboard')) {
      customElements.define('wohnung-dashboard', createCustomElement(PanelComponent, { injector: app.injector }));
    }
    // Eigenstaendige Seite (index.html) statt HA-Panel: das Backend aus app.config liefert die Daten,
    // in der Demo die Simulation, sonst die Verbindung zu Home Assistant.
    const el = document.querySelector('body > wohnung-dashboard') as HassHost | null;
    if (el && !document.querySelector('home-assistant')) {
      import('./standalone/touch').then((m) => m.setupStandaloneTouch(app));
      void app.injector.get(HassBackend).connect(el);
    }
  })
  .catch((err) => console.error(err));
