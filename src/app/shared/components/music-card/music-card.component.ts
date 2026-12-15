import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject } from '@angular/core';
import { SPEAKERS, SPOTIFY } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { MeService } from '../../../core/me.service';
import { IconComponent } from '../icon/icon.component';

/**
 * Musik: Spotify (jedes media_player.spotify*, das HA kennt) mit Titel, Cover, Tasten, Lautstaerke, Zufall und Ausgabegeraet,
 * dazu "Alle pausieren" fuer die Lautsprecher. Ohne Spotify und ohne spielenden Lautsprecher ist sie nicht da.
 */
@Component({
  selector: 'wd-music-card',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent],
  templateUrl: './music-card.component.html',
  styleUrl: './music-card.component.scss',
  host: { '[class.hidden]': '!shown()' },
})
export class MusicCardComponent {
  private readonly ha = inject(HassService);

  private readonly meService = inject(MeService);
  private readonly me = this.meService.person;

  /** Gesteuert wird nur von zuhause aus */
  protected readonly home = this.meService.home;

  /** Der Spotify-Player der eigenen Person: aus der Konfiguration, sonst der, dessen Name ihren enthaelt. Kein fremder Player. */
  private readonly entity = computed(() => {
    const me = this.me();
    if (!me) return '';
    if (SPOTIFY[me.name]) return SPOTIFY[me.name];
    const name = me.name.toLowerCase();
    return Object.keys(this.ha.states()).find((id) => id.startsWith('media_player.spotify') && (id.includes(name) || this.ha.name(id).toLowerCase().includes(name))) ?? '';
  });

  protected readonly spotify = computed(() => {
    const id = this.entity();
    const e = id ? this.ha.entity(id) : undefined;
    if (!e || !['playing', 'paused', 'idle', 'on'].includes(e.state)) return null;
    const a = e.attributes;
    return {
      id, playing: e.state === 'playing', title: String(a['media_title'] ?? ''), artist: String(a['media_artist'] ?? ''),
      picture: String(a['entity_picture'] ?? ''), volume: Math.round(Number(a['volume_level'] ?? 0) * 100), shuffle: a['shuffle'] === true,
      source: String(a['source'] ?? ''), sources: (a['source_list'] as string[] | undefined) ?? [],
    };
  });

  private readonly playingSpeakers = computed(() => SPEAKERS.filter((s) => this.ha.value(s.entity) === 'playing').map((s) => s.entity));

  protected readonly shown = computed(() => !!this.spotify()?.title || this.playingSpeakers().length > 0);
  protected readonly speakersPlaying = computed(() => this.playingSpeakers().length);

  protected call(service: string, data: Record<string, unknown> = {}) {
    if (!this.home()) return;
    void this.ha.call('media_player', service, this.entity(), data);
  }

  protected pauseAll() {
    if (!this.home()) return;
    const ids = [...this.playingSpeakers(), ...(this.spotify()?.playing ? [this.entity()] : [])];
    if (ids.length) void this.ha.call('media_player', 'media_pause', ids);
  }
}
