import { Hass } from '../hass.types';

/** Das Element des Dashboards auf einer eigenen Seite: das Backend setzt `hass` bei jeder Aenderung neu. */
export type HassHost = HTMLElement & { hass?: Hass; offline?: boolean };

/**
 * Woher das Dashboard seine Daten bekommt, wenn es nicht als Panel in Home Assistant laeuft (dort setzt HA `hass` selbst).
 * Zwei Umsetzungen: die echte WebSocket-Verbindung zu Home Assistant und die Simulation fuer die Demo.
 */
export abstract class HassBackend {
  abstract connect(host: HassHost): Promise<void> | void;
}
