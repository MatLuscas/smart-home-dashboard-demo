import { ChangeDetectionStrategy, Component, ElementRef, ViewEncapsulation, computed, inject, signal, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EMPTY, Subject, catchError, from, switchMap } from 'rxjs';
import { PEOPLE } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { ComfortComponent, comfort } from '../comfort/comfort.component';
import { IconComponent } from '../icon/icon.component';
import { HistoryRow, onPeriods, rowTime } from '../../../core/history';
import { decimal } from '../../utils/format';
import { Point, Range, combine, timeTicks, untilNow } from './climate.calc';
import { SegDragDirective } from '../../directives/seg-drag.directive';
import { SoftCloseDirective } from '../../directives/soft-close.directive';
import { SwapDirective } from '../../directives/swap.directive';

interface Series { label: string; unit: string; digits: number; points: Point[]; ranges: Range[] }
interface Band { kind: 'open' | 'away'; from: number; to: number }
export interface ClimateIds { temperature: string; humidity: string; windows: string[]; second?: { temperature: string; humidity: string } }

const BAND_ICON = { open: 'window', away: 'away' };

const RANGES = [
  { id: 'h3', label: '3h', days: 3 / 24, period: 'history' },
  { id: 'h6', label: '6h', days: 6 / 24, period: 'history' },
  { id: 'day', label: '24h', days: 1, period: 'history' },
  { id: 'week', label: '7d', days: 7, period: 'hour' },
  { id: 'month', label: '30d', days: 30, period: 'hour' },
];
const DEFAULT_RANGE = RANGES[2];
const W = 600;
const H = 140;

/** Temperatur- und Feuchteverlauf eines Raums, je ein Diagramm mit eigener Achse, dahinter markiert: Fenster offen und niemand zu Hause. */
@Component({
  selector: 'wd-climate-dialog',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ComfortComponent, IconComponent, SegDragDirective, SoftCloseDirective, SwapDirective],
  templateUrl: './climate-dialog.component.html',
  styleUrl: './climate-dialog.component.scss',
})
export class ClimateDialogComponent {
  private readonly ha = inject(HassService);
  private readonly dlg = viewChild.required<ElementRef<HTMLDialogElement>>('dlg');
  protected readonly W = W;
  protected readonly H = H;
  protected readonly ranges = RANGES;
  /** Stehen da, bis die Daten kommen, sonst springt der Dialog beim Laden in der Hoehe */
  protected readonly placeholders = ['Temperatur', 'Luftfeuchte'];
  protected readonly title = signal('');
  protected readonly showLegend = signal(false);
  protected readonly range = signal(DEFAULT_RANGE);
  /** Position des Fadenkreuzes als Anteil der Breite, beide Diagramme teilen sie sich */
  protected readonly active = signal<number | null>(null);
  protected readonly series = signal<Series[]>([]);
  /** Zeitraum, zu dem `series` gehoert; bis die neuen Werte da sind, bleibt das alte Diagramm mit seiner Achse stehen */
  private readonly drawn = signal(DEFAULT_RANGE);
  private readonly bands = signal<Band[]>([]);
  private ids: ClimateIds | null = null;
  private readonly current = signal<ClimateIds | null>(null);
  private readonly load = new Subject<void>();

  constructor() {
    // Nur die zuletzt angeforderte Antwort zaehlt: wer schnell umschaltet, sieht sonst den falschen Zeitraum
    this.load.pipe(
      switchMap(() => from(this.fetch()).pipe(catchError((e) => { this.ha.fail(e); return EMPTY; }))),
      takeUntilDestroyed(),
    ).subscribe((result) => {
      if (!result) return;
      this.bands.set(result.bands);
      this.active.set(null);
      this.drawn.set(result.range);
      this.series.set(result.series);
    });
  }

  open(title: string, ids: ClimateIds) {
    this.title.set(title);
    this.ids = ids;
    this.current.set(ids);
    this.showLegend.set(false);
    this.range.set(DEFAULT_RANGE);
    // Sonst steht bis zur Antwort noch der Verlauf des vorigen Raums da
    this.series.set([]);
    this.bands.set([]);
    this.dlg().nativeElement.showModal();
    this.load.next();
  }

  protected setRange(r: (typeof RANGES)[number]) {
    this.range.set(r);
    this.load.next();
  }

  protected closeOnBackdrop(e: Event) {
    if (e.target === this.dlg().nativeElement) this.dlg().nativeElement.close();
  }

  protected hover(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.active.set(Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)));
  }

  protected readonly now = computed(() => {
    const ids = this.current();
    if (!ids || !this.ha.available(ids.temperature) || !this.ha.available(ids.humidity)) return null;
    const t = Number(this.ha.value(ids.temperature)); const rh = Number(this.ha.value(ids.humidity));
    return { t, rh, state: comfort(t, rh).text, temp: `${decimal(t, 1)} °C`, hum: `${Math.round(rh)} %` };
  });

  protected readonly charts = computed(() => {
    const r = this.drawn();
    const fmt = new Intl.DateTimeFormat('de-DE', r.days <= 1 ? { hour: '2-digit', minute: '2-digit' } : { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
    const active = this.active();
    // Gemeinsame Zeitachse, damit dieselbe Stelle in beiden Diagrammen dieselbe Uhrzeit ist
    const times = this.series().flatMap((x) => x.points.map((p) => p.t));
    const t0 = times.length ? Math.min(...times) : 0;
    const span = times.length ? Math.max(1, Math.max(...times) - t0) : 1;
    return this.series().map((s) => {
      const pts = s.points;
      const num = (v: number) => `${decimal(v, s.digits)} ${s.unit}`;
      if (pts.length < 2) return { label: s.label, summary: '', path: '', min: '', max: '', ticks: [], tip: null, bands: [], area: '' };
      const vals = [...pts.map((p) => p.v), ...s.ranges.flatMap((x) => [x.lo, x.hi])];
      const lo = Math.min(...vals); const hi = Math.max(...vals);
      // Etwas Luft um die Linie, und eine flache Kurve soll nicht die ganze Hoehe fuellen
      const pad = Math.max((hi - lo) * 0.1, s.digits ? 0.25 : 1);
      const a = lo - pad; const b = hi + pad;
      const px = (p: Point) => ((p.t - t0) / span) * W;
      const py = (p: Point) => H - ((p.v - a) / (b - a)) * H;
      const path = pts.map((p, i) => `${i ? 'L' : 'M'}${px(p).toFixed(1)} ${py(p).toFixed(1)}`).join('');
      const yOf = (v: number) => py({ t: 0, v }).toFixed(1);
      const xOf = (t: number) => px({ t, v: 0 }).toFixed(1);
      const area = s.ranges.length > 1 ? [
        ...s.ranges.map((x, i) => `${i ? 'L' : 'M'}${xOf(x.t)} ${yOf(x.hi)}`),
        ...[...s.ranges].reverse().map((x) => `L${xOf(x.t)} ${yOf(x.lo)}`), 'Z',
      ].join('') : '';
      let tip: { x: number; y: number; value: string; time: string; notes: string[] } | null = null;
      if (active !== null) {
        const t = t0 + active * span;
        const near = pts.reduce((m, p) => (Math.abs(p.t - t) < Math.abs(m.t - t) ? p : m));
        const notes = this.bands().filter((x) => x.from <= near.t && near.t <= x.to).map((x) => BAND_ICON[x.kind]);
        const span2 = s.ranges.find((x) => x.t === near.t);
        tip = { x: (px(near) / W) * 100, y: (py(near) / H) * 100, value: num(near.v) + (span2 ? ` (${decimal(span2.lo, s.digits)}–${decimal(span2.hi, s.digits)})` : ''), time: fmt.format(near.t), notes };
      }
      const tEnd = t0 + span;
      const ticks = timeTicks(t0, tEnd, r.days).map((x) => ({ ...x, x: ((x.t - t0) / span) * 100 }));
      const bands = this.bands().filter((x) => x.to > t0 && x.from < tEnd).map((x) => {
        const from = Math.max(x.from, t0); const to = Math.min(x.to, tEnd);
        return { kind: x.kind, icon: BAND_ICON[x.kind], left: ((from - t0) / span) * 100, width: ((to - from) / span) * 100 };
      });
      return {
        label: s.label, path, area, tip, bands, summary: `${num(lo)} bis ${num(hi)}`,
        min: num(a), max: num(b), ticks,
      };
    });
  });

  /** HA behaelt den Verlauf der Zustaende nur rund zehn Tage, aeltere Abschnitte der 30 Tage bleiben also ohne Markierung */
  private async loadBands(hass: NonNullable<ReturnType<HassService['hass']>>, ids: ClimateIds, start_time: string): Promise<Band[]> {
    const people = PEOPLE.map((p) => p.entity);
    const res = await hass.connection.sendMessagePromise<Record<string, HistoryRow[]>>({
      type: 'history/history_during_period', start_time, entity_ids: [...ids.windows, ...people], minimal_response: true, no_attributes: true,
    });
    const when = rowTime;
    const out: Band[] = ids.windows.flatMap((id) => onPeriods(res[id] ?? []).map((p) => ({ kind: 'open' as const, from: p.from, to: p.to ?? Date.now() })));
    // Zustand aller Personen entlang der Zeit: unbekannt zaehlt nicht als weg
    const events = people.flatMap((id) => (res[id] ?? []).map((r) => ({ id, t: when(r), s: r.s }))).sort((a, b) => a.t - b.t);
    const now: Record<string, string> = {};
    let from: number | null = null;
    for (const e of events) {
      now[e.id] = e.s;
      const away = people.every((id) => now[id] !== undefined && now[id] !== 'home' && now[id] !== 'unknown' && now[id] !== 'unavailable');
      if (away && from === null) from = e.t;
      else if (!away && from !== null) { out.push({ kind: 'away', from, to: e.t }); from = null; }
    }
    if (from !== null) out.push({ kind: 'away', from, to: Date.now() });
    return out;
  }

  private async fetch() {
    const ids = this.ids; const hass = this.ha.hass();
    if (!ids || !hass) return null;
    const r = this.range();
    const start = Date.now() - r.days * 86_400_000;
    const start_time = new Date(start).toISOString();
    const statistic_ids = [ids.temperature, ids.humidity, ...(ids.second ? [ids.second.temperature, ids.second.humidity] : [])];
    const fromHistory = async () => {
      const res = await hass.connection.sendMessagePromise<Record<string, HistoryRow[]>>({
        type: 'history/history_during_period', start_time, entity_ids: statistic_ids, minimal_response: true, no_attributes: true,
      });
      return (id: string) => (res[id] ?? []).map((p) => ({ t: Math.max((p.lc ?? p.lu) * 1000, start), v: Number(p.s) })).filter((p) => !isNaN(p.v));
    };
    let pts: (id: string) => Point[];
    if (r.period === 'history') {
      pts = await fromHistory();
    } else {
      const res = await hass.connection.sendMessagePromise<Record<string, { start: number; mean: number | null }[]>>({
        type: 'recorder/statistics_during_period', start_time, statistic_ids, period: r.period, types: ['mean'],
      });
      pts = (id) => (res[id] ?? []).filter((p) => p.mean !== null).map((p) => ({ t: p.start, v: p.mean as number }));
      // Ein neuer Sensor hat noch keine Stundenwerte, dann reicht der kurze Verlauf
      if ([ids.temperature, ids.humidity].some((id) => pts(id).length < 2) || statistic_ids.some((id) => pts(id).length < 2)) pts = await fromHistory();
    }
    const bands = await this.loadBands(hass, ids, start_time);
    const temperature = combine(pts(ids.temperature), ids.second ? pts(ids.second.temperature) : []);
    const humidity = combine(pts(ids.humidity), ids.second ? pts(ids.second.humidity) : []);
    return {
      range: r,
      bands,
      series: [
        { label: 'Temperatur', unit: '°C', digits: 1, ...untilNow(temperature) },
        { label: 'Luftfeuchte', unit: '%', digits: 0, ...untilNow(humidity) },
      ],
    };
  }
}
