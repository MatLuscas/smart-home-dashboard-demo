import { HassEntity } from '../../../core/hass.types';

/** Auswahl beim Dauerlicht: Stunden, 0 heisst bis Gute Nacht */
export const STEADY_CHOICES = [
  { hours: 1, label: '1 Stunde' },
  { hours: 3, label: '3 Stunden' },
  { hours: 0, label: 'Bis Gute Nacht' },
];

/** Vor 2001 steht im input_datetime kein Ende */
const NO_END_S = 978_307_200;

/** Ende des Dauerlichts in ms, null ohne Uhrzeit */
export function steadyEnd(e?: HassEntity): number | null {
  const s = Number(e?.attributes['timestamp']);
  return s > NO_END_S ? s * 1000 : null;
}

/** Gewaehlte Stunden: vom Setzen bis zum Ende; 0 ohne Ende */
export function steadyHours(e?: HassEntity): number {
  const end = steadyEnd(e);
  return end === null ? 0 : Math.round((end - new Date(e!.last_changed).getTime()) / 3_600_000);
}

/** "Bis 15:30" oder "Bis Gute Nacht" */
export function steadyFoot(e?: HassEntity): string {
  const end = steadyEnd(e);
  return end === null ? 'Bis Gute Nacht' : `Bis ${new Date(end).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`;
}
