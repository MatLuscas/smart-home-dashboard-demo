import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, effect, inject, signal, untracked } from '@angular/core';
import { DEVICE_NAMES, INTERNET, SERVER, UNBLOCKABLE_DEVICES } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { decimal, durationSince } from '../../../shared/utils/format';
import { HistoryRow } from '../../../core/history';
import { compareIp, stateSince } from './network.calc';

interface RegistryEntry { ei: string; di?: string; pl?: string; tk?: string }

/** Internet mit Speedtest und alle Geraete der FRITZ!Box: wer online ist, seit wann, und Internet sperren. */
@Component({
  selector: 'wd-network-settings',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './network-settings.component.html',
  styleUrl: './network-settings.component.scss',
})
export class NetworkSettingsComponent {
  protected readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  protected readonly testing = signal(false);
  protected readonly externalIp = INTERNET.externalIp;
  /** Sperr-Schalter je Geraete-Tracker: die Namen passen nicht zueinander, nur die Geraete-ID im Register von HA */
  private readonly blockSwitches = signal<Record<string, string>>({});

  private readonly loadSwitches = effect(() => {
    const connection = this.ha.connection();
    if (!connection) return;
    connection.sendMessagePromise<{ entities: RegistryEntry[] }>({ type: 'config/entity_registry/list_for_display' })
      .then(({ entities }) => {
        const fritz = entities.filter((e) => e.pl === 'fritz' && e.di);
        const out: Record<string, string> = {};
        for (const tracker of fritz.filter((e) => e.ei.startsWith('device_tracker.'))) {
          const toggle = fritz.find((e) => e.di === tracker.di && e.tk === 'internet_access');
          if (toggle) out[tracker.ei] = toggle.ei;
        }
        this.blockSwitches.set(out);
      })
      .catch(() => undefined);
  });

  /** Einmal beim Oeffnen: HA behaelt den Verlauf zehn Tage, weiter zurueck ist die Dauer eine Untergrenze */
  private readonly history = signal<Record<string, HistoryRow[]>>({});
  private readonly loadHistory = effect(() => {
    const connection = this.ha.connection();
    const ids = untracked(() => this.trackers().map((e) => e.entity_id));
    if (!connection || !ids.length) return;
    connection.sendMessagePromise<Record<string, HistoryRow[]>>({
      type: 'history/history_during_period', start_time: new Date(Date.now() - 10 * 86_400_000).toISOString(),
      entity_ids: ids, minimal_response: true, no_attributes: true, significant_changes_only: false,
    }).then((rows) => this.history.set(rows)).catch(() => undefined);
  });

  private trackers() {
    return Object.values(this.ha.states()).filter((e) => e.entity_id.startsWith('device_tracker.') && e.attributes['source_type'] === 'router');
  }

  protected readonly online = computed(() => this.ha.isOn(INTERNET.online));
  protected readonly now = computed(() => ({
    down: this.mbit(this.ha.value(INTERNET.download)),
    up: this.mbit(this.ha.value(INTERNET.upload)),
  }));

  protected readonly speed = computed(() => {
    const e = this.ha.entity(INTERNET.speedtest);
    const down = Number(e?.state);
    if (!e || isNaN(down)) return { down: '–', up: '–', ping: '–', when: 'Letzte Messung fehlgeschlagen' };
    return {
      down: down.toFixed(0),
      up: Number(e.attributes['up']).toFixed(0),
      ping: String(e.attributes['ping']),
      when: `Gemessen ${this.format(e.last_reported ?? e.last_updated)}`,
    };
  });

  protected readonly server = computed(() => {
    const percent = (id: string) => (this.ha.available(id) ? Math.round(Number(this.ha.value(id))) : null);
    const unit = (id: string) => this.ha.entity(id)?.attributes['unit_of_measurement'] ?? '';
    const amount = (id: string) => (this.ha.available(id) ? `${decimal(Number(this.ha.value(id)), 1)} ${unit(id)}` : '–');
    const time = (id: string) => (this.ha.available(id) ? this.format(this.ha.value(id)) : '–');
    const bars = [
      { label: 'Speicher', level: percent(SERVER.disk), text: `${amount(SERVER.diskUsed)} belegt · ${amount(SERVER.diskFree)} frei` },
      { label: 'Arbeitsspeicher', level: percent(SERVER.memory), text: `${amount(SERVER.memoryUsed)} belegt` },
    ];
    return {
      bars: bars.map((b) => ({ ...b, warn: (b.level ?? 0) >= SERVER.warnPercent })),
      cpu: percent(SERVER.cpu), temperature: percent(SERVER.temperature),
      booted: time(SERVER.bootedAt), lastBackup: time(SERVER.lastBackup), nextBackup: time(SERVER.nextBackup),
    };
  });

  protected readonly connectedSince = computed(() => this.format(this.ha.value(INTERNET.uptime)));

  /** Online zuerst, innerhalb nach IP */
  protected readonly devices = computed(() => {
    const now = this.data.now().getTime();
    const switches = this.blockSwitches();
    const history = this.history();
    return this.trackers()
      .map((e) => {
        const online = e.state === 'home';
        const { since, atLeast } = stateSince(history[e.entity_id] ?? [], e.state, new Date(e.last_changed).getTime());
        const toggle = UNBLOCKABLE_DEVICES.includes(e.entity_id) ? undefined : switches[e.entity_id];
        return {
          id: e.entity_id,
          name: DEVICE_NAMES[e.entity_id] ?? String(e.attributes['friendly_name'] ?? e.entity_id),
          ip: String(e.attributes['ip'] ?? ''),
          kind: String(e.attributes['connection_type'] ?? ''),
          online,
          since: `${online ? 'Online' : 'Offline'} seit ${atLeast ? 'über ' : ''}${durationSince(now - since)}`,
          toggle: toggle && this.ha.available(toggle) ? toggle : undefined,
          blocked: !!toggle && this.ha.value(toggle) === 'off',
        };
      })
      .sort((a, b) => Number(b.online) - Number(a.online) || compareIp(a.ip, b.ip));
  });
  protected readonly onlineCount = computed(() => this.devices().filter((d) => d.online).length);

  protected toggleBlock(d: { name: string; toggle?: string; blocked: boolean }) {
    if (!d.toggle) return;
    if (d.blocked) void this.ha.call('switch', 'turn_on', d.toggle);
    else if (confirm(`Internet für ${d.name} sperren? Im Heimnetz bleibt das Gerät erreichbar.`)) void this.ha.call('switch', 'turn_off', d.toggle);
  }

  protected async runSpeedtest() {
    this.testing.set(true);
    try {
      await this.ha.call('homeassistant', 'update_entity', INTERNET.speedtest);
    } catch {
      // Die Meldung kommt von HassService
    } finally {
      this.testing.set(false);
    }
  }

  /** Die FRITZ!Box meldet den Durchsatz in KiB/s. */
  private mbit(value: string) {
    const n = Number(value);
    return isNaN(n) ? '–' : decimal((n * 1024 * 8) / 1e6, 1);
  }

  private format(iso: string) {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '–';
    const today = d.toDateString() === new Date().toDateString();
    return today
      ? `heute, ${d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}`
      : d.toLocaleString('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
}
