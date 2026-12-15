import { Injectable, computed, inject } from '@angular/core';
import { DRYER, WASHER } from './config';
import { DataService } from './data.service';
import { HassService } from './hass.service';

/** Eine Geraetekachel: links Ring, Zustandssymbol oder Uhr, daneben gross die Zeit, darunter Name, unten ein Zusatz */
export interface MachineTile {
  id: string;
  icon: string;
  /** Ring mit Fortschritt statt Symbol */
  ring: boolean;
  progress: number;
  tone: '' | 'blue' | 'green' | 'amber' | 'red';
  big: string;
  label: string;
  foot: string;
  /** Laeuft, pausiert oder wartet auf den Start */
  active: boolean;
  /** Waesche liegt noch drin: Knopf, der den Merker in HA ausschaltet */
  done?: { label: string; entity: string };
}

const MIN = 60_000;
const TIME = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
const hhmm = (t: number) => TIME.format(t);
/** Kurz fuer die Kachel: „2:50 h“, unter einer Stunde „45 min“ */
export const shortDuration = (m: number) => {
  m = Math.max(1, Math.round(m));
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} h` : `${m} min`;
};
const minutes = (ms: number) => shortDuration(ms / MIN);

/**
 * Waesche: Waschmaschine und Trockner als Kacheln, fuer die Uebersicht und den Haushalt. Der Trockner meldet sich selbst,
 * die Waschmaschine erkennt HA am Strom (wohnung_waschmaschine).
 */
@Injectable({ providedIn: 'root' })
export class LaundryService {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);

  readonly dryer = computed<MachineTile>(() => {
    const d = this.data.dryer();
    const tile = { id: 'dryer', icon: 'dryer', ring: false, progress: 0, tone: '' as MachineTile['tone'], label: 'Trockner', foot: '', active: !!d?.active };
    if (!d) return { ...tile, big: '–', foot: 'Nicht erreichbar' };
    if (d.delayed) return { ...tile, icon: 'clock', tone: 'blue', big: d.end || '–', label: 'Trockner fertig', foot: d.start ? `Startet um ${d.start}` : '' };
    if (d.active) {
      const left = Number(this.ha.value(DRYER.remaining));
      const total = Number(this.ha.value(DRYER.duration));
      return {
        ...tile, ring: true, progress: total > 0 && !isNaN(left) ? ((total - left) / total) * 100 : 0, big: isNaN(left) ? '–' : shortDuration(left),
        label: d.running ? 'Trockner' : 'Trockner pausiert', foot: d.running && d.end ? `Fertig um ${d.end}` : '',
      };
    }
    const done = this.ha.isOn(DRYER.laundryInside) ? { label: 'Rausgeholt', entity: DRYER.laundryInside } : undefined;
    if (d.finished) return { ...tile, tone: 'green', big: 'Fertig', done };
    if (done) return { ...tile, tone: 'amber', big: 'Voll', done };
    return { ...tile, big: 'Aus' };
  });

  /**
   * Genau das, was HA meldet (wohnung_waschmaschine, an ihrer Steckdose erkannt): dieselbe Quelle wie die
   * Live-Aktivitaet und die Mitteilungen, auch das geschaetzte Ende (`ende_ca`) und, wenn kein Strom mehr kommt, das
   * vermutete (`geschleudert`), bis HA es bestaetigt. Fertig zeigt sie drei Stunden, danach wieder aus mit dem letzten Ende.
   */
  readonly washer = computed<MachineTile>(() => {
    const now = this.data.now().getTime();
    const tile = { id: 'washer', icon: 'washer', ring: false, progress: 0, tone: '' as MachineTile['tone'], label: 'Waschmaschine', foot: '', active: false };
    const done = this.ha.isOn(WASHER.laundryInside) ? { label: 'Ausgeräumt', entity: WASHER.laundryInside } : undefined;
    const attrs = this.ha.entity(WASHER.running)?.attributes ?? {};
    const heat = Date.parse(attrs['seit'] ?? '');
    const estimate = Date.parse(attrs['ende_ca'] ?? '');
    const spun = Date.parse(attrs['geschleudert'] ?? '');
    if (this.ha.isOn(WASHER.running) && !isNaN(heat) && !isNaN(estimate)) {
      const running = { ...tile, ring: true, active: true };
      if (!isNaN(spun)) return { ...running, progress: 99, big: 'Gleich fertig', foot: `Vermutlich um ${hhmm(spun)}, wird geprüft` };
      const left = estimate - now;
      return {
        ...running, progress: Math.min(99, ((now - heat) / Math.max(MIN, estimate - heat)) * 100),
        big: left > MIN ? `≈ ${minutes(left)}` : 'Gleich fertig', foot: `Fertig gegen ${hhmm(estimate)}`,
      };
    }
    const end = Date.parse(this.ha.value(WASHER.end));
    if (!isNaN(end) && now - end < 3 * 60 * MIN) return { ...tile, tone: 'green', big: 'Fertig', foot: `Um ${hhmm(end)}`, done };
    if (done) return { ...tile, tone: 'amber', big: 'Voll', foot: isNaN(end) ? '' : `Fertig um ${hhmm(end)}`, done };
    return { ...tile, big: 'Aus', foot: !isNaN(end) && now - end < 24 * 60 * MIN ? `Zuletzt ${hhmm(end)}` : '' };
  });
}
