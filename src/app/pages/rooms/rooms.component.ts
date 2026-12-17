import { ChangeDetectionStrategy, Component, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { BATTERY_LOW, CEILING_LAMPS, ROOMS, ROOM_CLIMATE, ROOM_DEVICES, SPEAKERS, TV } from '../../core/config';
import { DataService } from '../../core/data.service';
import { HassService } from '../../core/hass.service';
import { distribute, responsiveColumns } from '../../shared/utils/columns';
import { decimal } from '../../shared/utils/format';
import { lampColor } from '../../shared/utils/lamp-color';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ClimateDialogComponent } from '../../shared/components/climate-dialog/climate-dialog.component';
import { ComfortComponent, comfort } from '../../shared/components/comfort/comfort.component';
import { DeviceDialogComponent } from '../../shared/components/device-dialog/device-dialog.component';
import { TvRemoteComponent } from '../../shared/components/tv-remote/tv-remote.component';
import { tvOn } from '../../shared/components/tv-remote/tv-remote.calc';
import { PrinterComponent } from './printer/printer.component';

const MOODS = [{ name: 'Gedimmt', pct: 25 }, { name: 'Normal', pct: 60 }, { name: 'Hell', pct: 100 }];

/**
 * Alles pro Raum: Raumklima als Pille mit Komfort-Kreis im Kopf (lohnt Lueften, steht das dort), Lampen mit Helligkeitsregler,
 * Schalter fuers Ausschalten durch den Bewegungsmelder, Lautsprecher, Drucker und Batterien der Geraete dort.
 */
@Component({
  selector: 'wd-rooms',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ClimateDialogComponent, ComfortComponent, DeviceDialogComponent, IconComponent, PrinterComponent, TvRemoteComponent],
  templateUrl: './rooms.component.html',
  styleUrl: './rooms.component.scss',
})
export class RoomsComponent {
  protected readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  protected readonly climate = viewChild.required(ClimateDialogComponent);
  protected readonly device = viewChild.required(DeviceDialogComponent);
  protected readonly remote = viewChild.required(TvRemoteComponent);
  private readonly cols = responsiveColumns([1100, 700]);

  private readonly rooms = computed(() =>
    ROOMS.map((r) => {
      const extra = ROOM_DEVICES[r.id] ?? {};
      const ids = ROOM_CLIMATE[r.id];
      return {
        ...r, on: this.ha.isOn(r.toggle), printer: !!extra.printer,
        autoOff: r.autoOff && this.ha.entity(r.autoOff) ? { id: r.autoOff, on: this.ha.isOn(r.autoOff) } : null,
        tv: r.id === TV.room && this.ha.entity(TV.media) ? { name: TV.name, on: tvOn(this.ha.value(TV.media)) } : null,
        climate: ids && this.ha.available(ids.temperature) && this.ha.available(ids.humidity) ? this.climateOf(r.id, ids) : null,
        devices: [...r.members, ...(r.extras ?? [])].map((id) => {
          const e = this.ha.entity(id);
          const modes: string[] = e?.attributes['supported_color_modes'] ?? [];
          return {
            id, name: this.ha.name(id), on: this.ha.isOn(id), available: this.ha.available(id),
            dimmable: id.startsWith('light.') && modes.some((m) => m !== 'onoff'),
            level: Math.round(((e?.attributes['brightness'] ?? 255) / 255) * 100), color: lampColor(e?.attributes),
          };
        }),
        speakers: (extra.speakers ?? []).filter((id) => this.ha.entity(id)).map((entity) => {
          const st = this.ha.value(entity);
          const a = this.ha.entity(entity)?.attributes ?? {};
          const text = st === 'playing' ? [a['media_title'], a['media_artist']].filter(Boolean).join(' – ') || 'Spielt'
            : st === 'paused' ? 'Pausiert' : st === 'unavailable' ? 'Nicht erreichbar' : 'Bereit';
          const name = SPEAKERS.find((s) => s.entity === entity)?.name === 'Soundbar' ? 'Soundbar' : 'HomePod';
          return { entity, name, volume: Math.round(Number(a['volume_level'] ?? 0) * 100), playing: st === 'playing', available: this.ha.available(entity), text };
        }),
        batteries: this.data.batteries().filter((b) => extra.batteries?.includes(b.id) && b.level !== null)
          .map((b) => ({ ...b, low: (b.level ?? 100) < BATTERY_LOW })),
      };
    }).map((r) => {
      const least = r.batteries[0];
      const ceiling = CEILING_LAMPS.filter((l) => l.room === r.name).map((l) => l.entity);
      const on = r.devices.filter((d) => d.on).length + ceiling.filter((id) => this.ha.isOn(id)).length;
      const lit = r.devices.filter((d) => d.dimmable && d.on);
      return {
        ...r,
        moods: lit.length ? MOODS.map((m) => ({ ...m, active: lit.every((d) => Math.abs(d.level - m.pct) <= 8) })) : [], anyLow: r.batteries.some((b) => b.low),
        count: !on ? 'Aus' : r.devices.length + ceiling.length === 1 ? 'An' : `${on} von ${r.devices.length + ceiling.length} an`,
        summary: [...r.speakers.map((s) => (s.playing ? `${s.name} spielt` : s.name)), ...(r.printer ? ['Drucker'] : []), ...(least ? [`Batterie ${least.level} %`] : [])].join(' · '),
      };
    }),
  );

  /** Aufgeklappte Raeume: normal stehen dort nur die Lampen, der Rest ist eine Zeile */
  protected readonly open = signal(new Set<string>());

  protected toggle(id: string) {
    const next = new Set(this.open());
    if (!next.delete(id)) next.add(id);
    this.open.set(next);
  }

  protected readonly columns = computed(() =>
    distribute(this.rooms(), this.cols(), (r) => 2 + (r.moods.length ? 1 : 0) + (r.climate ? 1 : 0) + r.devices.length + (r.tv ? 1 : 0) + (r.autoOff ? 1 : 0)));

  private climateOf(room: string, ids: (typeof ROOM_CLIMATE)[string]) {
    const t = Number(this.ha.value(ids.temperature)); const rh = Number(this.ha.value(ids.humidity));
    const c = comfort(t, rh);
    // Lohnt Lueften oder steht das Fenster offen, zaehlt das mehr als der Komfort
    const a = this.data.airingOf(room);
    const air = a && (a.act || a.text === 'Lüftet') ? a : null;
    return {
      ids, t, rh, state: air ? air.text : c.text, air: !!air?.act,
      label: air?.act ? air.text : `${decimal(t, 1)}° · ${Math.round(rh)} %`,
    };
  }


  /** Alle eingeschalteten dimmbaren Lampen eines Raums auf eine Helligkeit */
  protected mood(room: string, pct: number) {
    const ids = this.rooms().find((r) => r.id === room)?.devices.filter((d) => d.dimmable && d.on).map((d) => d.id) ?? [];
    if (ids.length) void this.ha.call('light', 'turn_on', ids, { brightness_pct: pct });
  }

  protected setVolume(entity: string, pct: string) {
    void this.ha.call('media_player', 'volume_set', entity, { volume_level: Number(pct) / 100 });
  }

  protected setLevel(id: string, pct: string) {
    this.ha.call('light', 'turn_on', id, { brightness_pct: Number(pct) });
  }
}
