import { Injectable, isDevMode } from '@angular/core';
import { HassBackend, HassHost } from './hass-backend';

/** Echte Verbindung zu Home Assistant ueber WebSocket. Die Bibliothek wird erst hier geladen, die Demo braucht sie nicht. */
@Injectable()
export class HomeAssistantBackend extends HassBackend {
  async connect(host: HassHost) {
    const m = await import('../../../standalone/connect');
    // Entwicklung (npm start) mit Token, sonst ueber die normale HA-Anmeldung
    await (isDevMode() ? m.connectDevHass(host) : m.connectWithLogin(host));
  }
}
