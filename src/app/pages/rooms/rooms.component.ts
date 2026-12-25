import {
  ChangeDetectionStrategy,
  Component,
  ViewEncapsulation,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import {
  BATTERY_LOW,
  CEILING_LAMPS,
  ROOMS,
  ROOM_CLIMATE,
  ROOM_DEVICES,
  SPEAKERS,
  TV,
} from '../../core/config';
import { DataService } from '../../core/data.service';
import { HassService } from '../../core/hass.service';
import { distribute, responsiveColumns } from '../../shared/utils/columns';
import { decimal } from '../../shared/utils/format';
import { AutoOffComponent } from '../../shared/components/auto-off/auto-off.component';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { ClimateDialogComponent } from '../../shared/components/climate-dialog/climate-dialog.component';
import { ComfortComponent, comfort } from '../../shared/components/comfort/comfort.component';
import { DeviceDialogComponent } from '../../shared/components/device-dialog/device-dialog.component';
import { TvRemoteComponent } from '../../shared/components/tv-remote/tv-remote.component';
import { tvOn } from '../../shared/components/tv-remote/tv-remote.calc';
import { PrinterComponent } from './printer/printer.component';
import { RoomLightsComponent } from '../../shared/components/room-lights/room-lights.component';

/**
 * Alles pro Raum: Raumklima als Pille mit Komfort-Kreis im Kopf (lohnt Lueften, steht das dort), Lampen mit Helligkeitsregler,
 * Schalter fuers Ausschalten durch den Bewegungsmelder, Lautsprecher, Drucker und Batterien der Geraete dort.
 */
@Component({
  selector: 'wd-rooms',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    AutoOffComponent,
    ClimateDialogComponent,
    ComfortComponent,
    DeviceDialogComponent,
    IconComponent,
    PrinterComponent,
    TvRemoteComponent,
    RoomLightsComponent,
  ],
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
        ...r,
        on: this.ha.isOn(r.toggle),
        printer: !!extra.printer,
        auto: r.autoOff && this.ha.entity(r.autoOff) ? r : null,
        tv:
          r.id === TV.room && this.ha.entity(TV.media)
            ? { name: TV.name, on: tvOn(this.ha.value(TV.media)) }
            : null,
        climate:
          ids && this.ha.available(ids.temperature) && this.ha.available(ids.humidity)
            ? this.climateOf(r.id, ids)
            : null,
        lamps: [...r.members, ...(r.extras ?? [])],
        // Mit Stufen fuer die Helligkeit ist die Karte eine Zeile hoeher; zaehlt immer, sonst wanderte sie beim Einschalten in die andere Spalte
        dims: [...r.members, ...(r.extras ?? [])].some((id) =>
          ((this.ha.entity(id)?.attributes['supported_color_modes'] ?? []) as string[]).some(
            (m) => m !== 'onoff',
          ),
        ),
        speakers: (extra.speakers ?? [])
          .filter((id) => this.ha.entity(id))
          .map((entity) => {
            const st = this.ha.value(entity);
            const a = this.ha.entity(entity)?.attributes ?? {};
            const text =
              st === 'playing'
                ? [a['media_title'], a['media_artist']].filter(Boolean).join(' – ') || 'Spielt'
                : st === 'paused'
                  ? 'Pausiert'
                  : st === 'unavailable'
                    ? 'Nicht erreichbar'
                    : 'Bereit';
            const name =
              SPEAKERS.find((s) => s.entity === entity)?.name === 'Soundbar'
                ? 'Soundbar'
                : 'HomePod';
            return {
              entity,
              name,
              volume: Math.round(Number(a['volume_level'] ?? 0) * 100),
              playing: st === 'playing',
              available: this.ha.available(entity),
              text,
            };
          }),
        batteries: this.data
          .batteries()
          .filter((b) => extra.batteries?.includes(b.id) && b.level !== null)
          .map((b) => ({ ...b, low: (b.level ?? 100) < BATTERY_LOW })),
      };
    }).map((r) => {
      const least = r.batteries[0];
      const ceiling = CEILING_LAMPS.filter((l) => l.room === r.name).map((l) => l.entity);
      const on =
        r.lamps.filter((id) => this.ha.isOn(id)).length +
        ceiling.filter((id) => this.ha.isOn(id)).length;
      return {
        ...r,
        anyLow: r.batteries.some((b) => b.low),
        count: !on
          ? 'Aus'
          : r.lamps.length + ceiling.length === 1
            ? 'An'
            : `${on} von ${r.lamps.length + ceiling.length} an`,
        summary: [
          ...r.speakers.map((s) => (s.playing ? `${s.name} spielt` : s.name)),
          ...(r.printer ? ['Drucker'] : []),
          ...(least ? [`Batterie ${least.level} %`] : []),
        ].join(' · '),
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
    distribute(
      this.rooms(),
      this.cols(),
      (r) =>
        2 +
        (r.dims ? 1 : 0) +
        (r.climate ? 1 : 0) +
        r.lamps.length +
        (r.tv ? 1 : 0) +
        (r.auto ? 1 : 0),
    ),
  );

  private climateOf(room: string, ids: (typeof ROOM_CLIMATE)[string]) {
    const t = Number(this.ha.value(ids.temperature));
    const rh = Number(this.ha.value(ids.humidity));
    const c = comfort(t, rh);
    // Lohnt Lueften oder steht das Fenster offen, zaehlt das mehr als der Komfort
    const a = this.data.airingOf(room);
    const air = a && (a.act || a.text === 'Lüftet') ? a : null;
    return {
      ids,
      t,
      rh,
      state: air ? air.text : c.text,
      air: !!air?.act,
      label: air?.act ? air.text : `${decimal(t, 1)}° · ${Math.round(rh)} %`,
    };
  }

  protected setVolume(entity: string, pct: string) {
    void this.ha.call('media_player', 'volume_set', entity, { volume_level: Number(pct) / 100 });
  }
}
