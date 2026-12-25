import { Injectable, computed, inject, signal } from '@angular/core';
import { BATTERY_LOW, COOKING, COVER, DRYER, CLIMATE_HINTS, GUEST, LOCK, MOVED_INSIDE, OUTER_CONTACTS, PEOPLE, POWER_METER, SPEAKERS, VACATION, VACUUM, WASTE, WASTE_NEXT, WEATHER } from './config';
import { DataService } from './data.service';
import { HassService } from './hass.service';
import { duration } from '../shared/utils/format';
import { VacuumService } from './vacuum.service';
import { Jump } from './jump.service';

/** So lange darf der Stromzaehler aussetzen, bevor es oben steht */
const METER_GRACE_MS = 10 * 60_000;

export interface StatusChip {
  id: string;
  text: string;
  /** Icon vorne, ohne Icon steht ein farbiger Punkt da (Tonnen) */
  icon?: string;
  /** Klassen fuer die Farbe, siehe Kopfzeile im Panel */
  style?: string;
  /** Mit Haken: ein Tipp erledigt den Hinweis */
  done?: { label: string; run: () => void };
  /** Ein Tipp springt zum passenden Block */
  go?: Jump;
}

/** Alles, was gerade auffaellt und deshalb oben als Hinweis steht, in fester Reihenfolge. */
@Injectable({ providedIn: 'root' })
export class StatusService {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly vacuum = inject(VacuumService);

  /** Eigene Seite: die Verbindung zu HA fehlt gerade (connect.ts versucht es weiter) */
  readonly disconnected = signal(false);

  /** Nur wenn jemand weg ist: dass alle da sind, ist der Normalfall */
  private readonly presence = computed(() => {
    const known = PEOPLE.filter((p) => this.ha.available(p.entity));
    const away = known.filter((p) => this.ha.value(p.entity) !== 'home');
    if (!away.length) return '';
    return away.length === PEOPLE.length ? 'Niemand zu Hause' : `${away.map((p) => p.name).join(', ')} unterwegs`;
  });

  private readonly playing = computed(() => {
    const p = SPEAKERS.find((s) => this.ha.value(s.entity) === 'playing');
    if (!p) return '';
    const title = this.ha.entity(p.entity)?.attributes['media_title'];
    return title ? `${p.name}: ${title}` : `${p.name} spielt`;
  });

  private readonly vacuumText = computed(() => {
    const error = this.vacuum.errorText();
    if (error) return `Robi${this.vacuum.stopped() ? ' gestoppt' : ''}: ${error}`;
    const st = this.vacuum.state();
    const text = this.vacuum.stationWork() === 'prep' ? 'feuchtet Mopps an' : st === 'cleaning' ? 'reinigt' : st === 'returning' ? 'fährt zurück' : st === 'paused' ? 'pausiert' : st === 'error' ? 'hat einen Fehler' : '';
    const room = this.vacuum.position()?.room;
    return text ? `Robi ${text}${room && st === 'cleaning' && !this.vacuum.stationWork() ? ' · ' + room : ''} · Akku ${Math.round(Number(this.ha.value(VACUUM.battery))) || 0} %` : '';
  });

  private readonly waste = computed(() => {
    const s = this.ha.value(WASTE_NEXT);
    return s.endsWith('heute') || s.endsWith('morgen') ? s : '';
  });

  /** Art der Tonne, die als Naechstes abgeholt wird: bestimmt die Farbe der Anzeige */
  private readonly wasteKind = computed(() => WASTE.find((w) => ['heute', 'morgen'].includes(this.ha.value(w.entity)))?.kind ?? '');

  /** Oben nur ab Stufe 2, leichter Frost steht im Winter sonst dauernd da */
  private readonly severeWarning = computed(() => this.data.warnings().find((w) => w.level >= 2)?.name ?? '');

  private readonly lowBattery = computed(() => {
    const low = this.data.batteries().filter((b) => b.level !== null && b.level < BATTERY_LOW);
    return low.length ? `Batterie: ${low[0].name} ${low[0].level} %${low.length > 1 ? ` +${low.length - 1}` : ''}` : '';
  });

  /** Es regnet oder gewittert, und ein Fenster oder die Balkontür steht offen */
  private readonly rainIn = computed(() => {
    if (!['rainy', 'pouring', 'lightning', 'lightning-rainy', 'hail'].includes(this.ha.value(WEATHER))) return '';
    return OUTER_CONTACTS.filter((c) => c.entity !== 'binary_sensor.wohnungstur' && this.ha.isOn(c.entity)).map((c) => c.label.replace(' offen', ''))[0] ?? '';
  });

  /** Nachts zwischen 23 und 5 Uhr ist die Haustür nicht abgeschlossen */
  private readonly lockOpenAtNight = computed(() => {
    const h = this.data.now().getHours();
    return (h >= 23 || h < 5) && this.ha.value(LOCK.entity) === 'unlocked';
  });

  /** Alle sind weg und es brennt noch Licht */
  private readonly emptyWithLights = computed(() => {
    const known = PEOPLE.filter((p) => this.ha.available(p.entity));
    return known.length > 0 && known.every((p) => this.ha.value(p.entity) !== 'home') && this.data.lightsOn() > 0;
  });

  /** Herd oder Backofen laufen, und niemand ist da; dieselben Ausnahmen wie die Nachricht (Automation herd_noch_an) */
  private readonly cookingAlone = computed(() => {
    const known = PEOPLE.filter((p) => this.ha.available(p.entity));
    if (!known.length || known.some((p) => this.ha.value(p.entity) === 'home') || this.ha.isOn(GUEST) || this.ha.isOn(MOVED_INSIDE)) return '';
    return COOKING.filter((c) => this.ha.isOn(c.entity)).map((c) => c.name).join(' und ');
  });

  /** Ab 22 Uhr (bis 5 Uhr) ist der Rollladen im Schlafzimmer noch offen */
  private readonly coverOpenAtNight = computed(() => {
    const h = this.data.now().getHours();
    return (h >= 22 || h < 5) && this.ha.value(COVER.entity) === 'open';
  });

  /** Der Stromzaehler meldet seit zehn Minuten nichts: Verlauf und Aufteilung haben dann eine Luecke (kurze Aussetzer nicht) */
  private readonly meterGone = computed(() => {
    const e = this.ha.entity(POWER_METER.power);
    if (!e || !['unavailable', 'unknown'].includes(e.state)) return false;
    return this.data.now().getTime() - new Date(e.last_changed).getTime() >= METER_GRACE_MS;
  });

  readonly chips = computed<StatusChip[]>(() => {
    const now = this.data.now().getTime();
    const lights = this.data.lightsOn();
    const dryer = this.data.dryer();
    const chips: (StatusChip | false)[] = [
      this.disconnected() && { id: 'offline', text: 'Keine Verbindung', icon: 'wifi', style: 'red' },
      !!this.cookingAlone() && { id: 'cooking', go: { view: 'energy' }, text: `${this.cookingAlone()} vermutlich noch an`, icon: 'pot', style: 'red' },
      // Steht schon weiter unten mit Knopf da
      lights > 0 && !this.emptyWithLights() && { id: 'lights', go: { view: 'rooms' }, text: `${lights} ${lights === 1 ? 'Licht' : 'Lichter'} an`, icon: 'bulb', style: 'amber' },
      !!this.playing() && { id: 'playing', go: { view: 'rooms' }, text: this.playing(), icon: 'music' },
      !!this.presence() && { id: 'presence', go: { view: 'household' }, text: this.presence(), icon: 'home' },
      !!dryer?.chip && { id: 'dryer', go: { view: 'household', target: 'laundry' }, text: dryer.chip, icon: 'dryer', style: dryer.finished ? 'green' : 'blue' },
      !dryer?.chip && this.ha.isOn(DRYER.laundryInside) && { id: 'laundry', go: { view: 'household', target: 'laundry' }, text: 'Wäsche im Trockner', icon: 'dryer', style: 'amber',
        done: { label: 'Wäsche rausgeholt', run: () => this.ha.call('input_boolean', 'turn_off', DRYER.laundryInside) } },
      !!this.vacuumText() && { id: 'vacuum', go: { view: 'vacuum' }, text: this.vacuumText(), icon: 'robot', style: this.vacuum.errorText() ? 'red' : '' },
      !!this.severeWarning() && { id: 'warning', go: { view: 'overview', target: 'weather' }, text: this.severeWarning(), icon: 'rain', style: 'red' },
      this.ha.isOn(VACATION) && { id: 'vacation', go: { view: 'settings', target: 'automations' }, text: 'Urlaub an', icon: 'plane' },
      this.ha.isOn(GUEST) && { id: 'guest', go: { view: 'settings', target: 'automations' }, text: 'Besuch da', icon: 'home', style: 'blue' },
      !!this.waste() && { id: 'waste', go: { view: 'household', target: 'waste' }, text: this.waste(), style: `waste-chip ${this.wasteKind() ? 'waste-' + this.wasteKind() : ''}` },
      this.meterGone() && { id: 'meter', go: { view: 'energy' }, text: 'Stromzähler nicht erreichbar', icon: 'bolt', style: 'amber' },
      !!this.lowBattery() && { id: 'battery', go: { view: 'settings', target: 'batteries' }, text: this.lowBattery(), icon: 'battery', style: 'red' },
      ...CLIMATE_HINTS.filter((h) => this.ha.isOn(h.entity)).map((h) => ({ id: h.entity, go: { view: 'rooms' } as Jump, text: h.label, icon: 'thermo', style: 'amber' })),
      this.data.airing()?.text === 'Lüften sinnvoll' && { id: 'airing', go: { view: 'rooms' }, text: 'Schlafzimmer lüften', icon: 'door', style: 'blue' },
      this.emptyWithLights() && { id: 'empty-lights', go: { view: 'rooms' }, text: 'Niemand da, Licht brennt', icon: 'bulb', style: 'amber',
        done: { label: 'Alle Lichter ausschalten', run: () => void this.data.allOff() } },
      this.coverOpenAtNight() && { id: 'cover-night', go: { view: 'rooms' }, text: 'Rollladen Schlafzimmer offen', icon: 'window', style: 'amber',
        done: { label: 'Rollladen schließen', run: () => void this.ha.call('cover', 'close_cover', COVER.entity) } },
      !!this.rainIn() && { id: 'rain-window', go: { view: 'overview', target: 'map' }, text: `Regen: ${this.rainIn()} schließen`, icon: 'rain', style: 'red' },
      this.lockOpenAtNight() && { id: 'lock-night', go: { view: 'overview', target: 'map' }, text: `${LOCK.name} nicht abgeschlossen`, icon: 'smartlock', style: 'amber' },
      ...OUTER_CONTACTS.filter((c) => this.ha.isOn(c.entity) && c.label.replace(' offen', '') !== this.rainIn()).map((c) => ({
        id: c.entity, go: { view: 'overview', target: 'map' } as Jump, text: `${c.label} · ${duration(now - new Date(this.ha.entity(c.entity)!.last_changed).getTime())}`, icon: 'door', style: 'red',
      })),
    ];
    return chips.filter((c): c is StatusChip => !!c);
  });
}
