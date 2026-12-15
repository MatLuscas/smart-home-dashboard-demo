import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { PRIVATE_KEY, PrivateConfig, applyPrivateConfig } from './config';
import { LIGHT_ADAPTIVE } from './config/home';
import { Hass, HassConnection, HassEntity } from './hass.types';
import { ToastService } from './toast.service';

/** So lange darf die Verbindung nach einem Fehler fehlen, bevor eine Meldung kommt */
const CONNECTION_GRACE_MS = 8000;

/** Haelt das von Home Assistant gesetzte `hass`-Objekt als Signal und bietet kleine Helfer fuer Zustand und Aktionen. */
@Injectable({ providedIn: 'root' })
export class HassService {
  private readonly toast = inject(ToastService);
  private connectionCheck: ReturnType<typeof setTimeout> | undefined;
  readonly hass = signal<Hass | undefined>(undefined);
  /** Bleibt ueber alle Zustandsaenderungen gleich: Effekte, die nur die Verbindung brauchen, lesen dies statt `hass` */
  readonly connection = computed(() => this.hass()?.connection);
  /** Private Konfiguration ist da: vorher gelten alle Entitaeten als unbekannt, also entsteht auch keine Ansicht */
  readonly ready = signal(false);
  readonly configMissing = signal(false);
  /** Nur Admins duerfen in HA Statistiken und Systemdaten schreiben */
  readonly isAdmin = signal(false);
  /** Wer angemeldet ist, als HA-Benutzer-ID: danach richtet sich, wer was sieht */
  readonly userId = signal('');
  readonly states = computed(() => (this.ready() ? (this.hass()?.states ?? {}) : {}));

  constructor() {
    effect(() => {
      const connection = this.connection();
      if (connection) untracked(() => void this.start(connection));
    });
  }

  private async start(connection: HassConnection) {
    if (this.ready()) return;
    try {
      const user = await connection.sendMessagePromise<{ id: string; is_admin: boolean }>({
        type: 'auth/current_user',
      });
      this.isAdmin.set(user.is_admin);
      this.userId.set(user.id);
      const { value } = await connection.sendMessagePromise<{ value: PrivateConfig | null }>({
        type: 'frontend/get_system_data',
        key: PRIVATE_KEY,
      });
      if (!value) throw new Error('fehlt');
      applyPrivateConfig(value);
      this.ready.set(true);
    } catch {
      this.configMissing.set(true);
    }
  }

  entity(id: string): HassEntity | undefined {
    return this.states()[id];
  }

  value(id: string): string {
    return this.entity(id)?.state ?? 'unavailable';
  }

  isOn(id: string): boolean {
    return this.value(id) === 'on';
  }

  available(id: string): boolean {
    const s = this.entity(id)?.state;
    return s !== undefined && s !== 'unavailable' && s !== 'unknown';
  }

  name(id: string): string {
    return this.entity(id)?.attributes['friendly_name'] ?? id;
  }

  /** Ein Fehler erscheint als Meldung; wer auf das Ergebnis wartet, bekommt ihn trotzdem. */
  call(
    domain: string,
    service: string,
    entityId?: string | string[],
    data: Record<string, unknown> = {},
  ) {
    const hass = this.hass();
    if (!hass) return Promise.resolve();
    const result = hass.callService(
      domain,
      service,
      data,
      entityId ? { entity_id: entityId } : undefined,
    );
    result.catch((e: { message?: string }) => this.fail(e));
    return result;
  }

  fail(e: { message?: string } | unknown) {
    // Ohne Text vom Server ist es fast immer die Verbindung: weg, noch im Aufbau oder offline
    const message = (e as { message?: string } | undefined)?.message;
    const code = (e as { code?: unknown } | undefined)?.code;
    const offline = typeof navigator !== 'undefined' && navigator.onLine === false;
    if (
      offline ||
      this.connection()?.connected === false ||
      e === 3 ||
      code === 3 ||
      !message ||
      /connection|network|fetch/i.test(message)
    ) {
      console.warn('Keine Verbindung', e);
      // Aus dem Hintergrund zurueck feuern Zeitgeber, bevor die Verbindung neu steht: erst melden, wenn sie danach noch fehlt
      clearTimeout(this.connectionCheck);
      this.connectionCheck = setTimeout(() => {
        if (this.connection()?.connected !== true) this.toast.show('Keine Verbindung, wird neu aufgebaut');
      }, CONNECTION_GRACE_MS);
      return;
    }
    this.toast.show(`Hat nicht geklappt: ${message}`);
  }

  toggle(entityId: string) {
    const domain = entityId.split('.')[0];
    if (domain === 'scene') return this.call('scene', 'turn_on', entityId);
    if (domain === 'script') return this.call('script', 'turn_on', entityId);
    if (this.adaptiveKelvin(entityId)) return this.call('script', 'licht_an', undefined, { lampen: [entityId] });
    return this.call('homeassistant', 'toggle', entityId);
  }

  /** Weiss fuer eine ausgeschaltete adaptive Lampe (input_text.licht_adaptiv), damit sie gleich richtig angeht; sonst undefined */
  adaptiveKelvin(entityId: string): number | undefined {
    if (this.value(entityId) !== 'off' || this.value('automation.licht_adaptiv') !== 'on') return undefined;
    if (!this.value(LIGHT_ADAPTIVE).split(',').map((e) => e.trim()).includes(entityId)) return undefined;
    return Number(this.value('sensor.licht_adaptiv_kelvin')) || undefined;
  }

  /** Oeffnet den HA-eigenen Detaildialog (wie langes Druecken auf eine Kachel). */
  moreInfo(host: HTMLElement, entityId: string) {
    host.dispatchEvent(
      new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }),
    );
  }
}
