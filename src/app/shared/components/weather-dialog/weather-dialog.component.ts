import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { HEATING_WEATHER, WEATHER, WORKPLACES } from '../../../core/config';
import { DataService, WEATHER_TEXT, weatherIcon, weekday } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { ForecastDay } from '../../../core/hass.types';
import { MeService } from '../../../core/me.service';
import { PlaceWeather, loadPlaceWeather } from '../../../core/place-weather';
import { sunTimes } from '../../../core/sun';
import { IconComponent } from '../icon/icon.component';
import { decimal } from '../../utils/format';
import { SegDragDirective } from '../../directives/seg-drag.directive';
import { SoftCloseDirective } from '../../directives/soft-close.directive';

const tempClass = (t: number) => (t <= 0 ? 'frost' : t <= 8 ? 'cold' : t <= 16 ? 'mild' : t <= 24 ? 'warm' : 'hot');
const W = 600;
const H = 120;
const DIRECTIONS = ['N', 'NO', 'O', 'SO', 'S', 'SW', 'W', 'NW'];
const clock = (d: Date) => d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });

interface HourItem {
  datetime: string; time: string; icon: string; temp: number; cls: string; rain: string; wind: string; humidity: string; day: string;
}
type Step = { sun: false; hour: HourItem } | { sun: true; key: string; icon: string; time: string; label: string };

/** Wetter wie in Apple Wetter: links jetzt mit Wind und Feuchte, Warnungen und 24 Stunden als Verlauf zum Wischen, rechts 7 Tage mit Stunden zum Aufklappen und der Arbeitsort mit 24 Stunden. */
@Component({
  selector: 'wd-weather-dialog',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SegDragDirective, SoftCloseDirective],
  templateUrl: './weather-dialog.component.html',
  styleUrl: './weather-dialog.component.scss',
})
export class WeatherDialogComponent {
  private readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly me = inject(MeService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly W = W;
  protected readonly H = H;

  /** Tag, dessen Stunden aufgeklappt sind */
  protected readonly openDay = signal('');
  /** Stelle im Verlauf, auf die gewischt wurde (Index in den 24 Stunden) */
  protected readonly scrub = signal<number | null>(null);
  protected readonly work = signal<{ name: string; place: string; weather: PlaceWeather | null }[]>([]);
  private readonly workPick = signal('');
  private workLoaded = 0;

  protected toggleDay(key: string) {
    this.openDay.set(this.openDay() === key ? '' : key);
  }

  private loadWork() {
    if (!WORKPLACES.length || Date.now() - this.workLoaded < 30 * 60_000) return;
    this.workLoaded = Date.now();
    this.work.set(WORKPLACES.map((w) => ({ name: w.name, place: w.place, weather: null })));
    WORKPLACES.forEach((w, i) => {
      loadPlaceWeather(w.latitude, w.longitude)
        .then((weather) => this.work.update((l) => l.map((x, j) => (j === i ? { ...x, weather } : x))))
        .catch(() => { this.workLoaded = 0; });
    });
  }

  /** Arbeitsort der angemeldeten Person, per Umschalter auch der der anderen */
  protected readonly workName = computed(() => this.workPick() || this.me.person()?.name || WORKPLACES[0]?.name || '');
  protected readonly workShown = computed(() => this.work().find((w) => w.name === this.workName()));
  protected pickWork(name: string) {
    this.workPick.set(name);
  }

  open() {
    this.loadWork();
    this.data.loadHourly();
    this.scrub.set(null);
    this.openDay.set('');
    this.dlg().nativeElement.showModal();
  }

  protected closeOnBackdrop(e: MouseEvent) {
    if (e.target === this.dlg().nativeElement) this.dlg().nativeElement.close();
  }

  private readonly attrs = computed(() => this.ha.entity(WEATHER)?.attributes ?? {});

  protected readonly now = computed(() => {
    const a = this.attrs();
    const today = this.data.forecast()[0];
    const feels = Number(a['apparent_temperature']);
    return {
      temp: Math.round(Number(a['temperature'] ?? 0)), text: WEATHER_TEXT[this.ha.value(WEATHER)] ?? this.ha.value(WEATHER),
      icon: weatherIcon(this.ha.value(WEATHER)), cls: tempClass(Number(a['temperature'] ?? 0)),
      feels: isNaN(feels) ? '' : `Gefühlt ${Math.round(feels)}°`,
      range: today ? `H ${Math.round(today.temperature)}° · T ${Math.round(today.templow ?? today.temperature)}°` : '',
    };
  });

  protected readonly warnings = computed(() => this.data.warnings().map((w) => {
    const fmt = (t: string) => new Date(t).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' });
    const upcoming = Date.parse(w.start) > Date.now();
    return { ...w, level: Math.min(Math.max(w.level, 1), 4), when: upcoming ? `Ab ${fmt(w.start)}` : w.end ? `Bis ${fmt(w.end)}` : '' };
  }));

  private readonly next24 = computed(() => {
    const from = this.data.now().getTime() - 3600_000;
    return this.data.hourly().filter((f) => Date.parse(f.datetime) >= from).slice(0, 24);
  });

  private hourOf(f: ForecastDay): HourItem {
    const d = new Date(f.datetime);
    const chance = f.precipitation_probability ?? this.data.rainChance()[d.getTime()] ?? 0;
    return {
      datetime: f.datetime, time: `${d.getHours()}`, icon: weatherIcon(f.condition), temp: Math.round(f.temperature), cls: tempClass(f.temperature),
      rain: chance >= 10 ? `${Math.round(chance)} %` : '', wind: f.wind_speed === undefined ? '' : `${Math.round(f.wind_speed)}`,
      humidity: f.humidity === undefined ? '' : `${Math.round(f.humidity)}`, day: weekday(f.datetime),
    };
  }

  /** Stunden mit Sonnenauf- und -untergang an ihrer Stelle, wie in Apple Wetter */
  private steps(list: ForecastDay[]): Step[] {
    if (!list.length) return [];
    const first = Date.parse(list[0].datetime);
    const last = Date.parse(list[list.length - 1].datetime);
    const events: { t: number; icon: string; label: string }[] = [];
    const start = new Date(first); start.setHours(12, 0, 0, 0);
    for (let day = new Date(start.getTime() - 86_400_000); day.getTime() <= last + 86_400_000; day = new Date(day.getTime() + 86_400_000)) {
      const s = sunTimes(day, HEATING_WEATHER.latitude, HEATING_WEATHER.longitude);
      if (!s) continue;
      events.push({ t: s.rise.getTime(), icon: 'sunrise', label: 'Aufgang' }, { t: s.set.getTime(), icon: 'sunset', label: 'Untergang' });
    }
    const inside = events.filter((e) => e.t > first && e.t < last).sort((a, b) => a.t - b.t);
    const out: Step[] = [];
    list.forEach((f) => {
      const t = Date.parse(f.datetime);
      while (inside.length && inside[0].t <= t) {
        const e = inside.shift()!;
        out.push({ sun: true, key: `${e.icon}${e.t}`, icon: e.icon, label: e.label, time: clock(new Date(e.t)) });
      }
      out.push({ sun: false, hour: this.hourOf(f) });
    });
    return out;
  }

  protected readonly hours = computed(() => this.steps(this.next24()));
  private readonly hourList = computed(() => this.next24().map((f) => this.hourOf(f)));

  /** Was zur gewischten Stelle gehoert, als Zeile ueber dem Verlauf */
  protected readonly readout = computed(() => {
    const i = this.scrub();
    const list = this.hourList();
    const h = i === null ? undefined : list[Math.min(i, list.length - 1)];
    if (!h) return null;
    return { ...h, label: `${h.day} ${h.time} Uhr` };
  });
  protected readonly activeHour = computed(() => this.readout()?.datetime ?? '');

  protected scrubTo(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    const r = el.getBoundingClientRect();
    const n = this.hourList().length;
    if (n < 2 || !r.width) return;
    this.scrub.set(Math.min(n - 1, Math.max(0, Math.round(((e.clientX - r.left) / r.width) * (n - 1)))));
  }

  protected scrubEnd() {
    this.scrub.set(null);
  }

  /** Temperaturkurve der naechsten Stunden (weich), Regenbalken, Hoch und Tief, Marker; Werte in Bildkoordinaten bzw. Prozent */
  protected readonly curve = computed(() => {
    const list = this.next24();
    const t = list.map((f) => f.temperature);
    if (t.length < 2) return null;
    const lo = Math.min(...t); const hi = Math.max(...t); const span = Math.max(hi - lo, 1);
    const pts = t.map((v, i) => ({ x: (i / (t.length - 1)) * W, y: 16 + (1 - (v - lo) / span) * (H - 52) }));
    // Catmull-Rom als Bezier: weicher Verlauf ohne Knicke
    let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[Math.max(0, i - 1)]; const p1 = pts[i]; const p2 = pts[i + 1]; const p3 = pts[Math.min(pts.length - 1, i + 2)];
      d += ` C${(p1.x + (p2.x - p0.x) / 6).toFixed(1)},${(p1.y + (p2.y - p0.y) / 6).toFixed(1)} ${(p2.x - (p3.x - p1.x) / 6).toFixed(1)},${(p2.y - (p3.y - p1.y) / 6).toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
    }
    const w = (W / t.length) * 0.55;
    const bars = list.map((f, i) => {
      const chance = f.precipitation_probability ?? this.data.rainChance()[Date.parse(f.datetime)] ?? 0;
      const h = (chance / 100) * 30;
      return { x: pts[i].x - w / 2, y: H - h, w, h };
    }).filter((b) => b.h >= 1);
    const iMax = t.indexOf(hi); const iMin = t.indexOf(lo);
    const mark = (i: number) => ({ text: `${Math.round(t[i])}°`, x: (pts[i].x / W) * 100, y: (pts[i].y / H) * 100 });
    const peaks = hi === lo ? [] : [{ ...mark(iMax), up: true }, { ...mark(iMin), up: false }];
    const ticks = list.map((f, i) => ({ h: new Date(f.datetime).getHours(), x: (i / (list.length - 1)) * 100 })).filter((x) => x.h % 6 === 0).map((x) => ({ label: String(x.h), x: x.x }));
    const i = this.scrub();
    const at = i === null ? null : pts[Math.min(i, pts.length - 1)];
    return { d, area: `${d} L${W},${H} L0,${H} Z`, bars, peaks, ticks, at: at ? { x: (at.x / W) * 100, y: (at.y / H) * 100 } : null };
  });

  protected readonly days = computed(() => {
    const all = this.data.forecast().slice(0, 7);
    if (!all.length) return [];
    const min = Math.min(...all.map((d) => d.templow ?? d.temperature)); const max = Math.max(...all.map((d) => d.temperature));
    const span = Math.max(max - min, 1);
    const today = new Date().toDateString();
    return all.map((d) => {
      const lo = d.templow ?? d.temperature;
      const key = new Date(d.datetime).toDateString();
      const noon = new Date(d.datetime); noon.setHours(12, 0, 0, 0);
      const sun = sunTimes(noon, HEATING_WEATHER.latitude, HEATING_WEATHER.longitude);
      return {
        datetime: d.datetime, key, steps: this.steps(this.data.hourly().filter((f) => new Date(f.datetime).toDateString() === key)),
        sunrise: sun ? clock(sun.rise) : '', sunset: sun ? clock(sun.set) : '',
        day: key === today ? 'Heute' : weekday(d.datetime), icon: weatherIcon(d.condition),
        hi: Math.round(d.temperature), lo: Math.round(lo), from: ((lo - min) / span) * 100, to: ((d.temperature - min) / span) * 100,
        wind: d.wind_speed === undefined ? '' : `${Math.round(d.wind_speed)}`,
        rain: d.precipitation ? `${decimal(d.precipitation, d.precipitation < 10 ? 1 : 0)} mm` : '',
        cls: tempClass(d.temperature),
      };
    });
  });

  protected readonly details = computed(() => {
    const a = this.attrs();
    const num = (k: string) => { const v = Number(a[k]); return a[k] === undefined || a[k] === null || isNaN(v) ? null : v; };
    const wind = num('wind_speed'); const bearing = num('wind_bearing'); const gust = num('wind_gust_speed');
    const humidity = num('humidity'); const uv = num('uv_index');
    const dir = bearing === null ? '' : ` ${DIRECTIONS[Math.round(bearing / 45) % 8]}`;
    // Nur was man vor dem Rausgehen wissen will: Wind, Feuchte und UV, sobald Sonnenschutz lohnt
    const tiles: { name: string; icon: string; value: string; sub?: string }[] = [
      wind !== null && { name: 'Wind', icon: 'wind', value: `${Math.round(wind)} ${a['wind_speed_unit'] ?? 'km/h'}${dir}`, sub: gust !== null && gust >= 40 ? `Böen ${Math.round(gust)}` : '' },
      humidity !== null && { name: 'Luftfeuchte', icon: 'drop', value: `${Math.round(humidity)} %` },
      uv !== null && uv >= 3 && { name: 'UV-Index', icon: 'sun', value: decimal(uv, 0) },
    ].filter((t): t is { name: string; icon: string; value: string; sub?: string } => !!t);
    return tiles;
  });
}
