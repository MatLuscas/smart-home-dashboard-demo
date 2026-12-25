import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, viewChild } from '@angular/core';
import { TV, WEATHER } from '../../core/config';
import { appName, tvOn } from '../../shared/components/tv-remote/tv-remote.calc';
import { DataService, WEATHER_TEXT, weatherIcon, weekday } from '../../core/data.service';
import { HassService } from '../../core/hass.service';
import { MeService } from '../../core/me.service';
import { IconComponent } from '../../shared/components/icon/icon.component';
import { EventsCardComponent } from '../../shared/components/events-card/events-card.component';
import { FloorplanComponent } from '../../shared/components/floorplan/floorplan.component';
import { MusicCardComponent } from '../../shared/components/music-card/music-card.component';
import { WeatherDialogComponent } from '../../shared/components/weather-dialog/weather-dialog.component';
import { NowStripComponent } from './now-strip/now-strip.component';
import { RoomCardsComponent } from './room-cards/room-cards.component';
import { RingComponent } from '../../shared/components/ring/ring.component';
import { WasteCardComponent } from '../../shared/components/waste-card/waste-card.component';
import { SegDragDirective } from '../../shared/directives/seg-drag.directive';
import { UndoService } from '../../core/undo.service';

const TV_DARK = 'scene.fernsehen';
const TV_BRIGHT = 'scene.fernsehen_hell';

@Component({
  selector: 'wd-overview',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, RingComponent, FloorplanComponent, MusicCardComponent, WeatherDialogComponent, NowStripComponent, RoomCardsComponent, EventsCardComponent, WasteCardComponent, SegDragDirective],
  templateUrl: './overview.component.html',
  styleUrl: './overview.component.scss',
})
export class OverviewComponent {
  protected readonly ha = inject(HassService);
  protected readonly data = inject(DataService);
  protected readonly undo = inject(UndoService);
  private readonly me = inject(MeService);
  /** Nach „Alles aus“ holt derselbe Knopf die Lichter zurueck, bis wieder eines brennt */
  protected readonly canRestore = computed(() => this.undo.allOff() && this.data.lightsOn() === 0);

  private readonly el = inject(ElementRef<HTMLElement>);

  /**
   * Fernseher nur, solange er an ist und man selbst zu Hause (ohne zugeordnete Person immer): laufende App, ein Tipp
   * oeffnet die Fernbedienung, dazu die Lichtwahl. Die Szene startet von selbst mit dem Fernseher; gewaehlt ist die zuletzt
   * aufgerufene (Szenen merken sich ihren letzten Aufruf), Aus, solange keine ihrer Lampen brennt.
   */
  protected readonly tv = computed(() => {
    const on = tvOn(this.ha.value(TV.media)) && (!this.me.person() || this.me.home());
    const app = on ? appName(this.ha.entity(TV.media)?.attributes['app_id'] as string | undefined, TV.appNames) : '';
    const at = (id: string) => Date.parse(this.ha.value(id)) || 0;
    const lamps = this.tvLamps();
    const light: 'off' | 'dark' | 'bright' = !lamps.some((l) => this.ha.isOn(l)) ? 'off' : at(TV_BRIGHT) > at(TV_DARK) ? 'bright' : 'dark';
    return { on, app, light };
  });
  /** Die Lampen der beiden Szenen */
  private readonly tvLamps = computed(() => {
    const of = (id: string) => (this.ha.entity(id)?.attributes['entity_id'] as string[] | undefined) ?? [];
    return [...new Set([...of(TV_DARK), ...of(TV_BRIGHT)])];
  });
  protected readonly tvDark = TV_DARK;
  protected readonly tvBright = TV_BRIGHT;

  protected openRemote() {
    this.el.nativeElement.dispatchEvent(new CustomEvent('wd-tv-remote', { bubbles: true, composed: true }));
  }

  protected scene(entity: string) {
    this.ha.call('scene', 'turn_on', entity);
  }

  protected tvLightOff() {
    this.ha.call('homeassistant', 'turn_off', this.tvLamps());
  }

  protected readonly temperature = computed(() => Math.round(this.ha.entity(WEATHER)?.attributes['temperature'] ?? 0));
  protected readonly humidity = computed(() => Math.round(this.ha.entity(WEATHER)?.attributes['humidity'] ?? 0));
  protected readonly weatherText = computed(() => WEATHER_TEXT[this.ha.value(WEATHER)] ?? this.ha.value(WEATHER));
  protected readonly weatherIconNow = computed(() => weatherIcon(this.ha.value(WEATHER)));
  protected readonly weatherDialog = viewChild.required(WeatherDialogComponent);
  private readonly sunTime = (key: string) => {
    const t = this.ha.entity('sun.sun')?.attributes[key];
    return t ? new Date(String(t)).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '–';
  };
  protected readonly sunrise = computed(() => this.sunTime('next_rising'));
  protected readonly sunset = computed(() => this.sunTime('next_setting'));

  protected readonly warnings = computed(() => this.data.warnings().map((w) => {
    const fmt = (t: string) => new Date(t).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const upcoming = Date.parse(w.start) > Date.now();
    return { ...w, level: Math.min(Math.max(w.level, 1), 4), when: upcoming ? `Ab ${fmt(w.start)}` : w.end ? `Bis ${fmt(w.end)}` : '' };
  }));

  protected openWeather() {
    this.weatherDialog().open();
  }

  protected readonly days = computed(() =>
    this.data.forecast().slice(0, 5).map((f) => ({
      datetime: f.datetime, day: weekday(f.datetime), icon: weatherIcon(f.condition),
      hi: Math.round(f.temperature), lo: Math.round(f.templow ?? f.temperature),
    })),
  );

}
