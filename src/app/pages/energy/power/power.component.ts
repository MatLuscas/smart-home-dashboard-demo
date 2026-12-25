import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  ViewEncapsulation,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
  effect,
  untracked,
} from '@angular/core';
import { CostSettings, WASHER } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { MetersService } from '../../../core/meters.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { decimal } from '../../../shared/utils/format';
import {
  dayKey,
  gapTime,
  meanSteps,
  powerBill,
  powerTariffs,
  powerUsage,
  stateAt,
  tariffStart,
  usageCost,
  wattLevel,
} from '../../../core/power.calc';
import { BASE_ID, PowerService } from '../../../core/power.service';
import { BLOCK_W, NO_LOAD, findBlocks, makeMark } from '../../../core/power.learn';
import { SegDragDirective } from '../../../shared/directives/seg-drag.directive';
import { Fold, Natural, foldAt } from './fold.calc';
import { SoftCloseDirective } from '../../../shared/directives/soft-close.directive';
import { SwapDirective } from '../../../shared/directives/swap.directive';

const num = (raw: string) =>
  parseFloat(raw.replace(/\./g, raw.includes(',') ? '' : '.').replace(',', '.'));
const euro = (v: number, digits = 0) =>
  `${v.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits })} €`;
// Kleine Mengen (Lampen) in Wh, sonst stuende da 0,00 kWh
const kwh = (v: number) =>
  v > 0 && v < 0.01
    ? `${Math.max(1, Math.round(v * 1000))} Wh`
    : `${v < 100 ? decimal(v, v < 1 ? 2 : 1) : Math.round(v).toLocaleString('de-DE')} kWh`;
const watts = (w: number) => (w < 1000 ? `${Math.round(w)} W` : `${decimal(w / 1000, 2)} kW`);
const hm = (t: number) =>
  new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const WEEKDAY = new Intl.DateTimeFormat('de-DE', { weekday: 'long' });
const DAY = 86_400_000;
const HOUR = 3_600_000;
const today = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
};
/** Beginn des Tages nach `day` (Kalendertag, wegen der Zeitumstellung) */
const nextDay = (day: number) => {
  const d = new Date(day);
  d.setDate(d.getDate() + 1);
  return d.getTime();
};
const cent = (eur: number) => `${decimal(eur * 100, 1)} ct`;
const W = 960;
const H = 140;
const MW = 400;
const MH = 80;
/** Im Zuordnen-Dialog vor und nach dem Bereich: die halbe Dauer, mindestens 3, hoechstens 20 Minuten */
const around = (d: number) => Math.min(20 * 60_000, Math.max(3 * 60_000, d / 2));
/** So weit sucht das Ziehen nach einer Flanke der Leistung, an der Anfang oder Ende einrasten */
const SNAP_MS = 60_000;
const NO_LOAD_ITEM = { id: NO_LOAD, name: 'Kein Gerät', icon: 'close' };

/** Ein Lauf im Zuordnen-Dialog: erkannt, markiert, noch offen oder unbekannt */
interface MarkRun {
  key: string;
  from: number;
  to: number;
  load: string | null;
  name: string;
  icon: string;
  when: string;
  kwh: string;
  at: number | null;
}
interface MarkDraft {
  from: number;
  to: number;
  load: string | null;
  at: number | null;
  view: { from: number; to: number };
}

type Range = 'day' | 'week' | 'month' | 'year';

type Tariff = CostSettings['power']['tariffs'][number];

/** „Küche Links“ und „Küche Rechts“ werden „Küche Links und Rechts“: der gemeinsame Anfang steht nur einmal */
function joinNames(names: string[]) {
  if (names.length < 2) return names[0] ?? '';
  const words = names.map((n) => n.split(' '));
  let k = 0;
  while (words.every((w) => w.length > k + 1 && w[k] === words[0][k])) k++;
  const tails = words.map((w, i) => (i === 0 ? w : w.slice(k)).join(' '));
  return `${tails.slice(0, -1).join(', ')} und ${tails[tails.length - 1]}`;
}

/** So weit unter der Kante des Scrollbereichs haengt die Kachel (Rand der Seite 28 px, `top: -16px`) */
const PIN_TOP = 12;

/** Der Scrollbereich der Seite, ueber die Grenzen der Komponenten hinweg */
function scroller(el: HTMLElement): HTMLElement | null {
  let n: Element | null = el;
  while (n && n.localName !== 'main')
    n = n.parentElement ?? (n.getRootNode() as ShadowRoot).host ?? null;
  return n as HTMLElement | null;
}

/** Hoehen der Kachel in voller Groesse */
function natural(card: HTMLElement): Natural {
  const top = (sel: string) => card.querySelector(sel)!.getBoundingClientRect();
  return {
    height: card.offsetHeight,
    title: top('.summary').top - top('.card-title').top,
    summary: top('.summary').height,
  };
}

/**
 * Strom vom IOmeter: Leistung jetzt, Verbrauch heute, im Monat und im Jahr mit Kosten, der Leistungsverlauf von heute mit
 * den erkannten Geraeten, Balken je Tag oder Monat fuer laengere Zeitraeume und die Hochrechnung aufs Jahr gegen den Abschlag. Preis, Grundpreis und Abschlag stehen im Dialog „Tarif“;
 * ohne eigenen Preis gilt der aus der Kostenstatistik des HA-Energie-Dashboards.
 */
@Component({
  selector: 'wd-power',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, SegDragDirective, SoftCloseDirective, SwapDirective],
  templateUrl: './power.component.html',
  host: { '[class.priced]': '!!prices()' },
  styleUrl: './power.component.scss',
})
export class PowerComponent {
  protected readonly ha = inject(HassService);
  private readonly svc = inject(MetersService);
  protected readonly power = inject(PowerService);
  protected readonly price = this.power.price;
  protected readonly draft = signal<Tariff[] | null>(null);
  protected readonly saving = signal(false);
  protected readonly W = W;
  protected readonly H = H;
  protected readonly ranges: { id: Range; label: string }[] = [
    { id: 'day', label: 'Tag' },
    { id: 'week', label: 'Woche' },
    { id: 'month', label: 'Monat' },
    { id: 'year', label: 'Jahr' },
  ];
  protected readonly range = signal<Range>('day');
  /** Zaehlt die Wechsel des Zeitraums, damit der Inhalt einblendet */
  protected readonly swap = signal(0);
  /** Stelle unter dem Zeiger im Verlauf, 0 bis 1 */
  protected readonly hover = signal<number | null>(null);
  /** Herangezoomter Ausschnitt des Verlaufs; ohne ihn die letzten `live` Stunden bis jetzt */
  protected readonly zoom = signal<{ from: number; to: number } | null>(null);
  protected readonly live = signal(6);
  protected readonly spans = [3, 6, 12, 24];
  private readonly touches = new Map<number, number>();
  private pinch: { dist: number; from: number; to: number; mid: number } | null = null;
  private drag: { x: number; from: number; to: number } | null = null;
  /** Ausgewaehlter Posten der Aufteilung: Geraet, Grundverbrauch (BASE_ID) oder 'rest' */
  protected readonly sel = signal<string | null>(null);
  /** Geraete nach letztem Lauf (was gerade laeuft oben) oder nach Verbrauch */
  protected readonly order = signal<'last' | 'use'>('last');
  /** Geraet unter Maus oder Finger (Liste, Balken, Verlauf): zeigt es an wie gewaehlt, solange es darunter ist */
  protected readonly peek = signal<string | null>(null);
  protected readonly shown = computed(() => this.peek() ?? this.sel());
  /** Angetippter oder ueberfahrener Balken bei Woche, Monat und Jahr */
  protected readonly pick = signal<number | null>(null);
  /** Verbrauch im angezeigten Bereich (Stunden im Tagesverlauf, Woche, Monat oder Jahr) vor Heute, Monat und Jahr */
  protected readonly tiles = computed(() => {
    const u = this.usage();
    if (!u) return [];
    const range =
      this.range() === 'day'
        ? {
            label: this.zoom() ? 'Ausschnitt' : `Letzte ${this.live()} h`,
            total: this.splitRows()?.total,
          }
        : { label: this.period()?.title ?? '', total: this.period()?.total };
    const [value, cost] = (range.total ?? '').split(' · ');
    const y = this.yesterday();
    const m = this.lastMonth();
    // Unterschied zum selben Zeitpunkt gestern bzw. im Vormonat: weniger gruen, mehr rot
    const diff = (now: number | null, before: number | null, than: string) => {
      if (now === null || before === null) return { note: '', trend: '' };
      const d = now - before;
      if (Math.abs(d) < 0.05) return { note: `Wie ${than}`, trend: '' };
      return {
        note: `${kwh(Math.abs(d))} ${d < 0 ? 'weniger' : 'mehr'} als ${than}`,
        trend: d < 0 ? 'less' : 'more',
      };
    };
    const w = this.sameWeekday();
    const name = WEEKDAY.format(Date.now());
    const than = w ? (w.n === 1 ? `letzten ${name}` : `${name.toLowerCase()}s im Schnitt`) : '';
    const notes = [
      [diff(u.today, y, 'gestern'), diff(u.today, w?.value ?? null, than)],
      [diff(u.month, m?.value ?? null, m?.name ?? '')],
    ].map((xs) => xs.filter((x) => x.note));
    return [
      ...(value
        ? [
            {
              id: 'range',
              label: range.label,
              value,
              cost: cost ?? '',
              notes: [] as { note: string; trend: string }[],
            },
          ]
        : []),
      // Monat und Jahr stehen nicht mehr hier: das Jahr zeigt „Pro Jahr“
      ...u.stats.slice(0, 1).map((s, i) => ({
        ...s,
        label: i === 0 ? `Heute bis ${hm(Date.now())}` : s.label,
        id: `s${i}`,
        notes: notes[i] ?? [],
      })),
    ];
  });
  /** Am Handy heftet die Strom-Kachel oben an und wird im Gleichschritt mit dem Scrollen klein; null in voller Groesse */
  protected readonly fold = signal<Fold | null>(null);
  protected readonly today = computed(() => this.tiles().find((t) => t.id === 's0') ?? null);
  private readonly pinMark = viewChild<ElementRef<HTMLElement>>('pinMark');

  constructor() {
    const destroy = inject(DestroyRef);
    this.power.start(destroy);
    afterNextRender(() => {
      const mark = this.pinMark()?.nativeElement;
      const main = mark && scroller(mark);
      if (!main) return;
      const phone = window.matchMedia('(max-width: 767px)');
      const update = () => {
        // Die Marke steht dort, wo die Kachel ohne Anheften stuende
        const past = phone.matches
          ? main.getBoundingClientRect().top + PIN_TOP - mark.getBoundingClientRect().top
          : 0;
        const now = this.fold();
        const next =
          past > 0 ? foldAt(now ?? natural(mark.nextElementSibling as HTMLElement), past) : null;
        if (next?.by !== now?.by) this.fold.set(next);
      };
      main.addEventListener('scroll', update, { passive: true });
      phone.addEventListener('change', update);
      destroy.onDestroy(() => {
        main.removeEventListener('scroll', update);
        phone.removeEventListener('change', update);
      });
    });
  }

  /** Aufteilung als ein Balken ueber der Geraeteliste: Geraete, Grundverbrauch, Uebrige; zu schmale Teile fallen weg */
  protected readonly loadBar = computed(() => {
    const rows = this.range() === 'day' ? this.splitRows()?.rows : this.period()?.rows;
    if (!rows?.length) return null;
    const tones = this.tones();
    const sel = this.shown();
    return {
      dim: !!sel && rows.some((r) => r.id === sel),
      parts: rows
        .filter((r) => r.w >= 0.5)
        .sort((a, b) => b.w - a.w)
        .map((r) => ({
          id: r.id,
          name: r.name,
          icon: r.w >= 6 ? r.icon : '',
          w: r.w,
          on: r.id === sel,
          kind: r.id === BASE_ID ? 'ld-base' : r.id === 'rest' ? 'ld-rest' : (tones[r.id] ?? 'ld'),
        })),
    };
  });

  /** Sanfte Farbe je Geraet, die drei groessten bekommen eine eigene, im Balken und am Symbol in der Liste gleich */
  protected readonly tones = computed(() => {
    const rows = this.range() === 'day' ? this.splitRows()?.rows : this.period()?.rows;
    const devs = (rows ?? [])
      .filter((r) => r.id !== BASE_ID && r.id !== 'rest')
      .sort((a, b) => b.w - a.w);
    return Object.fromEntries(devs.map((r, i) => [r.id, i < 3 ? `tone-${i + 1}` : 'ld'])) as Record<
      string,
      string
    >;
  });

  /** Zwei Spalten, die breit jede fuer sich scrollen; am Tag rechts Licht und Rollladen mit ihren Raeumen, sonst halbe-halbe */
  protected readonly dayCols = computed(() => byKind(this.splitRows()?.rows ?? []));
  protected readonly periodCols = computed(() => halves(this.period()?.rows ?? []));

  /** Licht bleibt aufgeklappt, auch wenn ein anderes Geraet gewaehlt wird */
  protected readonly roomsOpen = signal(false);

  /** Leistung jetzt, eingefaerbt nach Hoehe (wattLevel) */
  protected readonly now = computed(() => {
    const w = this.power.watts();
    if (w === null) return null;
    const level = `watt-${wattLevel(w)}`;
    return w < 1000
      ? { value: String(Math.round(w)), unit: 'W', level }
      : { value: decimal(w / 1000, 2), unit: 'kW', level };
  });

  protected readonly usage = computed(() => {
    const reading = this.power.reading();
    if (reading === null) return null;
    const now = new Date();
    const rows = [...this.power.days().energy, ...this.power.hours().energy];
    const u = powerUsage(rows, reading, now);
    const tariffs = this.power.tariffs();
    const priceAt = this.power.priceAt();
    // Kosten je Abschnitt zum Preis, der damals galt
    const stat = (label: string, v: number | null, from: Date) => {
      const eur =
        v === null
          ? null
          : usageCost(rows, reading, from.getTime(), now.getTime(), tariffs, priceAt);
      return { label, value: v === null ? '–' : kwh(v), cost: eur === null ? '' : euro(eur, 2) };
    };
    const day = new Date(now);
    day.setHours(0, 0, 0, 0);
    const month = new Date(day);
    month.setDate(1);
    const year = new Date(month);
    year.setMonth(0);
    return {
      today: u.today,
      month: u.month,
      stats: [
        stat('Heute', u.today, day),
        stat(now.toLocaleDateString('de-DE', { month: 'long' }), u.month, month),
        stat(String(now.getFullYear()), u.year, year),
      ],
      perYear: u.perYear,
      days: u.days,
    };
  });

  /** Gestern bis zur selben Uhrzeit, die laufende Stunde anteilig */
  protected readonly yesterday = computed(() => {
    const rows = this.power.yesterday();
    // Nur wenn die Statistik gestern um Mitternacht schon lief, sonst waere der Vergleich zu klein
    if (!rows.length || rows[0].start > today() - DAY) return null;
    const until = Date.now() - DAY;
    return rows.reduce(
      (a, r) =>
        a + (r.change ?? 0) * Math.min(1, Math.max(0, (until - r.start) / (r.end - r.start))),
      0,
    );
  });

  /**
   * Derselbe Wochentag vor einer bis vier Wochen, jeweils bis zur selben Uhrzeit, im Schnitt. Es zaehlen nur Tage, die
   * ab Mitternacht in der Statistik liegen; null, wenn keiner.
   */
  protected readonly sameWeekday = computed(() => {
    const since = Date.now() - today();
    const sums = this.power
      .weekdays()
      .filter((d) => d.rows.length && d.rows[0].start <= d.day)
      .map((d) =>
        d.rows.reduce(
          (a, r) =>
            a +
            (r.change ?? 0) *
              Math.min(1, Math.max(0, (d.day + since - r.start) / (r.end - r.start))),
          0,
        ),
      );
    return sums.length
      ? { n: sums.length, value: sums.reduce((a, b) => a + b, 0) / sums.length }
      : null;
  });

  /** Vormonat bis zum selben Tag und zur selben Uhrzeit, den laufenden Tag anteilig; null, wenn der Vormonat nicht ganz in der Statistik liegt */
  protected readonly lastMonth = computed(() => {
    const rows = this.power.days().energy;
    const now = new Date();
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const end = new Date(now.getFullYear(), now.getMonth(), 1);
    if (!rows.length || rows[0].start > start.getTime()) return null;
    const elapsed = (now.getDate() - 1) * DAY + (Date.now() - today());
    const cut = Math.min(end.getTime(), start.getTime() + elapsed);
    const v = rows
      .filter((r) => r.start >= start.getTime() && r.start < end.getTime())
      .reduce(
        (a, r) =>
          a + (r.change ?? 0) * Math.min(1, Math.max(0, (cut - r.start) / (r.end - r.start))),
        0,
      );
    return { name: start.toLocaleDateString('de-DE', { month: 'short' }), value: v };
  });

  /**
   * Aufteilung des sichtbaren Ausschnitts: jedes Geraet, das darin lief, der Grundverbrauch und der Rest, zusammen der
   * Verbrauch im Ausschnitt. Ragt ein Lauf hinaus, steht seine ganze Menge klein darunter.
   */
  private readonly splitRows = computed(() => {
    const tr = this.power.trace();
    if (!tr) return null;
    const { from, to } = this.window();
    // Ohne die Zeit, in der der Zaehler nicht erreichbar war: dort ist nichts gemessen
    const hours = (to - from - gapTime(tr.gaps, from, to)) / HOUR;
    const mean = meanSteps(tr.points, from, to, to - from, tr.gaps)[0]?.w ?? null;
    if (mean === null) return null;
    const total = (mean * hours) / 1000;
    const p = this.price();
    const base = this.power.base();
    const baseKwh = base === null ? 0 : Math.min(total, (base * hours) / 1000);
    const loads = this.power
      .loads()
      .flatMap((l) => {
        const seen = l.spans.filter((x) => x.to > from && x.from < to);
        if (!seen.length) return [];
        // Anteil im Ausschnitt nach Zeit; die Leistung eines Laufs ist nicht gleichmaessig, deshalb „≈“
        const v = seen.reduce(
          (a, x) =>
            a +
            (x.kwh * (Math.min(x.to, to) - Math.max(x.from, from))) / Math.max(1, x.to - x.from),
          0,
        );
        const cut = seen[0].from < from || seen[seen.length - 1].to > to;
        const last = seen[seen.length - 1];
        // Die Waschmaschine braucht beim Waschen kaum etwas, die Strom-Zuordnung sieht sie erst beim Schleudern wieder: sie
        // laeuft, solange HA es meldet, wie auf der Kachel
        const running =
          Date.now() - last.to < 2 * 60_000 || (l.id === 'washer' && this.ha.isOn(WASHER.running));
        const end = running ? 'jetzt' : hm(last.to);
        const span = (x: { from: number; to: number }, i: number) =>
          `${x.from < today() ? 'gestern ' : ''}${hm(x.from)}–${i === seen.length - 1 ? end : hm(x.to)}`;
        const when = seen.length > 1 ? `${seen.length} Läufe` : span(seen[0], 0);
        // Angeklickt: jeder Lauf in einer Zeile, mit der hoechsten Leistung des Geraets darin
        const times = seen.map((x, i) => `${span(x, i)} · bis ${watts(x.peak)}`);
        const all = seen.reduce((a, x) => a + x.kwh, 0);
        // Lampen brauchen wenig, sie stehen schon mit ein paar Wattstunden in der Zeile „Licht“; was gerade laeuft, steht sofort da
        return v >= (l.group ? 0.0005 : 0.01) || (running && v > 0)
          ? [
              {
                ...l,
                v,
                whole: cut && all - v >= 0.05 ? all : null,
                when,
                times,
                last: last.to,
                lastFrom: last.from,
                running,
              },
            ]
          : [];
      })
      .sort((a, b) => b.v - a.v);
    // Lampen gibt es viele mit wenig Verbrauch: eine Zeile „Licht“ (und eine fuer den Rollladen), aufgeteilt nach Raum
    const grouped = (group: 'light' | 'cover', id: string, name: string, icon: string) => {
      const members = loads.filter((l) => l.group === group);
      if (!members.length) return [];
      const v = members.reduce((a, l) => a + l.v, 0);
      const rooms = [...new Set(members.map((l) => l.room ?? ''))]
        .map((room) => {
          // Je Lampe der letzte Lauf: was gerade an ist, steht mit „seit“ vorn
          const inRoom = members
            .filter((l) => (l.room ?? '') === room)
            .sort((a, b) => Number(b.running) - Number(a.running) || b.last - a.last);
          const rv = inRoom.reduce((a, l) => a + l.v, 0);
          const day = (t: number) => (t < today() ? 'gestern ' : '');
          // Was zusammen schaltet (Kueche links und rechts), steht in einer Zeile: gleicher letzter Lauf
          const when = (l: (typeof inRoom)[number]) =>
            l.running
              ? `seit ${day(l.lastFrom)}${hm(l.lastFrom)}`
              : `${day(l.lastFrom)}${hm(l.lastFrom)}–${hm(l.last)}`;
          const together = new Map<string, string[]>();
          for (const l of inRoom) together.set(when(l), [...(together.get(when(l)) ?? []), l.name]);
          const names = [...together].map(([w, ns]) => `${joinNames(ns)} ${w}`);
          return { room, names, v: rv, on: inRoom[0].running, last: inRoom[0].last };
        })
        .sort((a, b) =>
          this.order() === 'use' ? b.v - a.v : Number(b.on) - Number(a.on) || b.last - a.last,
        );
      const on = members.filter((l) => l.running).length;
      const lit = members.filter((l) => l.running).map((l) => l.name);
      const when = lit.length
        ? lit.join(', ')
        : members.length > 1
          ? `${members.length} Lampen`
          : members[0].name;
      return [
        {
          id,
          name,
          icon,
          v,
          whole: null,
          when,
          rooms,
          last: Math.max(...members.map((l) => l.last)),
          running: on > 0,
          live: group === 'light' && on ? `${on} an` : '',
        },
      ];
    };
    const devices = [
      ...loads
        .filter((l) => !l.group)
        .map((l) => ({
          ...l,
          rooms: null as { room: string; names: string[]; v: number }[] | null,
          live: l.running ? (l.icon === 'car' ? 'Lädt' : 'Läuft') : '',
        })),
      ...grouped('light', 'licht', 'Licht', 'bulb'),
      ...grouped('cover', 'rollladen', 'Rollladen', 'blinds'),
    ].sort((a, b) =>
      this.order() === 'use' ? b.v - a.v : Number(b.running) - Number(a.running) || b.last - a.last,
    );
    const devSum = devices.reduce((a, l) => a + l.v, 0);
    const f = devSum > total - baseKwh && devSum > 0 ? Math.max(0, total - baseKwh) / devSum : 1;
    const row = (
      id: string,
      name: string,
      icon: string,
      v: number,
      detail: string | string[],
      approx: boolean,
      whole: number | null = null,
      rooms: { room: string; names: string[]; v: number }[] | null = null,
      live = '',
    ) => ({
      id,
      name,
      icon,
      live,
      detail: typeof detail === 'string' ? detail : '',
      lines: Array.isArray(detail) ? detail : null,
      value: `${approx ? '≈ ' : ''}${kwh(v)}`,
      cost: euro(v * p, 2),
      whole: whole === null ? '' : `≈ ${kwh(whole)} ganz`,
      share: total > 0 ? `${Math.round((v / total) * 100)} %` : '',
      w: total > 0 ? (v / total) * 100 : 0,
      rooms:
        rooms?.map((r) => ({
          room: r.room,
          names: r.names,
          value: `≈ ${kwh(r.v * f)}`,
          cost: euro(r.v * f * p, 2),
        })) ?? null,
    });
    const rows = [
      ...devices.map((l) =>
        row(
          l.id,
          l.name,
          l.icon,
          l.v * f,
          this.sel() === l.id && 'times' in l && l.times.length ? l.times : l.when,
          true,
          l.whole,
          l.rooms,
          l.live,
        ),
      ),
      ...(base === null
        ? []
        : [row(BASE_ID, 'Grundverbrauch', 'plug', baseKwh, watts(base), true)]),
      row('rest', 'Übrige', 'bolt', Math.max(0, total - baseKwh - devSum * f), '', false),
    ];
    return { rows, total: `${kwh(total)} · ${euro(total * p, 2)}` };
  });

  /** Dazu der gewaehlte oder ueberfahrene Posten: der Zeiger rechnet so nur ihn neu, nicht die ganze Aufteilung */
  protected readonly split = computed(() => {
    const sp = this.splitRows();
    if (!sp) return null;
    const { rows } = sp;
    // Ein gewaehltes Geraet bleibt in der Liste, auch wenn es im Ausschnitt nicht lief
    const sel = this.shown();
    const room = sel
      ? rows
          .flatMap((r) => (r.rooms ?? []).map((x) => ({ r, x })))
          .find(({ r, x }) => `${r.id}:${x.room}` === sel)
      : null;
    const picked =
      rows.find((r) => r.id === sel) ??
      (room
        ? {
            name: `${room.r.name} ${room.x.room}`,
            value: room.x.value,
            cost: room.x.cost,
            share: '',
          }
        : null);
    return { rows, picked, total: sp.total };
  });

  /** Laeuft gerade etwas, das noch keinem Geraet sicher gehoert: seit wann, wer es sein koennte, was es bisher brauchte und jetzt zieht */
  protected readonly pending = computed(() => {
    const p = this.power.pending();
    if (!p) return null;
    const w = p.w;
    const names = p.loads.map((l) => l.name);
    return {
      icons: p.loads.map((l) => l.icon),
      detail: `Seit ${hm(p.from)} · ${names.length > 1 ? `${names.slice(0, -1).join(', ')} oder ${names[names.length - 1]}` : names[0]}`,
      value: `≈ ${kwh(p.kwh)}`,
      cost: euro(p.kwh * this.power.priceAt()(p.from), 2),
      now: `Jetzt ${watts(Math.max(0, w))}`,
    };
  });

  /** Sichtbarer Ausschnitt: herangezoomt oder die letzten 24 Stunden bis jetzt */
  private window() {
    const z = this.zoom();
    if (z) return z;
    const to = Date.now();
    return { from: to - this.live() * HOUR, to };
  }

  /**
   * Verlauf wie im Klima-Dialog: Linie der Leistung, dahinter wann welches Geraet lief. Zeigt die letzten 24 Stunden,
   * herangezoomt feiner aufgeloest (bis auf die einzelnen Messwerte).
   */
  /** Gemittelte Punkte und Massstab des Ausschnitts; haengt nicht am Zeiger, sonst rechnete jede Bewegung den Verlauf neu */
  private readonly geo = computed(() => {
    // Lampen laufen oft und ziehen wenig: im Verlauf waeren sie nur Rauschen, sie stehen in der Liste unter „Licht“
    const tr = this.power.trace();
    const { from, to } = this.window();
    const span = to - from;
    const step = Math.max(15_000, span / 300);
    const pts = tr ? meanSteps(tr.points, from, to, step, tr.gaps) : [];
    if (pts.length < 2) return null;
    const top = Math.max(1000, Math.ceil(Math.max(...pts.map((x) => x.w)) / 500) * 500);
    const px = (t: number) => ((t - from) / span) * W;
    const py = (w: number) => H - 1 - (w / top) * (H - 2);
    // Wo der Zaehler fehlte, reisst die Linie ab
    const breaks = pts.map(
      (x, i) =>
        i > 0 &&
        (x.t - pts[i - 1].t > step * 1.5 || gapTime(tr?.gaps ?? [], pts[i - 1].t, x.t) > 0),
    );
    return { pts, breaks, from, to, span, step, top, px, py };
  });

  /**
   * Teil jedes Geraets an jedem Punkt des Verlaufs, als Streifen: unten, was schon vorher lief (Grundverbrauch und die
   * Geraete, die frueher angefangen haben), darauf sein eigener Anteil. So bekommt das Auto den Sockel und die
   * Waschmaschine, die waehrenddessen heizt, nur ihre Bloecke obendrauf. Haengt nicht an der Auswahl.
   */
  private readonly stack = computed(() => {
    const g = this.geo();
    if (!g) return null;
    const { pts, from, to, step } = g;
    const n = Math.ceil((to - from) / step);
    const slot = (t: number) => Math.floor((t - from) / step);
    const width = (k: number) => Math.min(to, from + (k + 1) * step) - (from + k * step);
    const loads = this.power.loads();
    // Mittlere Watt je Geraet und Schritt
    const mean = loads.map((l) => {
      const out = new Float64Array(n);
      for (const p of l.parts) {
        if (p.to <= from || p.from >= to) continue;
        for (let k = Math.max(0, slot(p.from)); k < n && from + k * step < p.to; k++) {
          const a = Math.max(p.from, from + k * step);
          const b = Math.min(p.to, from + (k + 1) * step, to);
          if (b > a) out[k] += (p.w * (b - a)) / width(k);
        }
      }
      return out;
    });
    // Beginn des Laufs, in dem das Geraet gerade ist: wer frueher anfing, liegt unten
    const startAt = (i: number, t: number) =>
      loads[i].spans.find((x) => x.from <= t && x.to >= t)?.from ?? t;
    const base = this.power.base() ?? 0;
    const lo = loads.map(() => new Float64Array(pts.length));
    const hi = loads.map(() => new Float64Array(pts.length));
    pts.forEach((q, j) => {
      const k = Math.min(n - 1, slot(q.t));
      const on = loads
        .map((_, i) => i)
        .filter((i) => mean[i][k] > 0)
        .sort((a, b) => startAt(a, q.t) - startAt(b, q.t));
      let y = base;
      for (const i of on) {
        lo[i][j] = Math.min(y, q.w);
        hi[i][j] = Math.min(y + mean[i][k], q.w);
        y += mean[i][k];
      }
    });
    return { ids: loads.map((l) => l.id), lo, hi };
  });

  protected readonly chart = computed(() => {
    const g = this.geo();
    if (!g) return null;
    const { pts, breaks, from, to, span, top, px, py } = g;
    const path = pts
      .map((x, i) => `${i && !breaks[i] ? 'L' : 'M'}${px(x.t).toFixed(1)} ${py(x.w).toFixed(1)}`)
      .join('');
    // Die Flaeche Stueck fuer Stueck zwischen den Luecken
    const pieces: (typeof pts)[] = [];
    pts.forEach((x, i) => (i && !breaks[i] ? pieces[pieces.length - 1].push(x) : pieces.push([x])));
    const area = pieces
      .map(
        (q) =>
          `${q.map((x, i) => `${i ? 'L' : 'M'}${px(x.t).toFixed(1)} ${py(x.w).toFixed(1)}`).join('')}` +
          `L${px(q[q.length - 1].t).toFixed(1)} ${H}L${px(q[0].t).toFixed(1)} ${H}Z`,
      )
      .join('');
    const sel = this.shown();
    const tones = this.tones();
    // Gewaehlt: ein Geraet, „Licht“/„Rollladen“ (alle Lampen) oder ein Raum darin („licht:Bad“); ohne Wahl nur die Geraete
    const [selId, selRoom] = (sel ?? '').split(':');
    const group = ({ licht: 'light', rollladen: 'cover' } as Record<string, string>)[selId];
    const loads = this.power
      .loads()
      .filter((l) =>
        group
          ? l.group === group && (selRoom === undefined || (l.room ?? '') === selRoom)
          : !l.group,
      );
    const picks = (l: { id: string }) => !!group || l.id === sel;
    // Flaeche unter der Linie, solange ein Geraet lief: kraeftiger als der Rest, das gewaehlte voll
    // Flaeche des Geraets: nur sein Streifen (siehe `stack`), Lauf fuer Lauf
    const st = this.stack();
    const segs = loads
      .filter((l) => !sel || picks(l))
      .flatMap((l) => {
        const i = st?.ids.indexOf(l.id) ?? -1;
        if (!st || i < 0) return [];
        return l.spans
          .filter((x) => x.to > from && x.from < to)
          .flatMap((x) => {
            const a = Math.max(x.from, from);
            const b = Math.min(x.to, to);
            // Punkte, deren Schritt im Lauf liegt; die Raender senkrecht an Anfang und Ende des Laufs
            const found = pts
              .map((q, j) => j)
              .filter((j) => pts[j].t + g.step / 2 > a && pts[j].t - g.step / 2 < b);
            if (!found.length) return [];
            // Ein kurzer Lauf in einem Schritt: derselbe Punkt an Anfang und Ende
            const idx = found.length === 1 ? [found[0], found[0]] : found;
            const xs = idx.map((j) => Math.min(b, Math.max(a, pts[j].t)));
            xs[0] = a;
            xs[xs.length - 1] = b;
            const top = idx
              .map((j, k) => `L${px(xs[k]).toFixed(1)} ${py(st.hi[i][j]).toFixed(1)}`)
              .join('');
            const bottom = idx
              .map((j, k) => `L${px(xs[k]).toFixed(1)} ${py(st.lo[i][j]).toFixed(1)}`)
              .reverse()
              .join('');
            return [
              {
                key: `${l.id}${x.from}`,
                d: `M${px(a).toFixed(1)} ${py(st.lo[i][idx[0]]).toFixed(1)}${top}${bottom}Z`,
                on: picks(l),
                tone: tones[group ? selId : l.id] ?? '',
              },
            ];
          });
      });
    const bands = loads
      .filter((l) => !sel || picks(l))
      .flatMap((l) =>
        l.spans
          .filter((s) => s.to > from && s.from < to)
          .map((s) => {
            const a = Math.max(s.from, from);
            const b = Math.min(s.to, to);
            const width = Math.max(0.4, ((b - a) / span) * 100);
            return {
              key: `${l.id}${s.from}`,
              left: ((a - from) / span) * 100,
              width,
              icon: width >= 2.2 ? l.icon : null,
              on: picks(l),
              tone: tones[group ? selId : l.id] ?? '',
            };
          }),
      );
    // Was gerade laeuft und noch nicht sicher ist: hinterlegt wie ein Geraet, mit den Symbolen aller moeglichen
    const p = this.power.pending();
    const maybe =
      p && !sel && p.from < to
        ? {
            left: ((Math.max(p.from, from) - from) / span) * 100,
            width: ((to - Math.max(p.from, from)) / span) * 100,
            icons: p.loads.map((l) => l.icon),
          }
        : null;
    const base = this.power.base();
    const lo = Math.min(...pts.map((x) => x.w));
    const hi = Math.max(...pts.map((x) => x.w));
    // Etwa vier bis sechs Striche, auf runde Uhrzeiten; Mitternacht mit Wochentag
    const step =
      [5, 10, 15, 30, 60, 120, 180, 360].map((m) => m * 60_000).find((m) => span / m <= 6) ??
      6 * HOUR;
    const ticks: { x: number; label: string }[] = [];
    for (let t = Math.ceil(from / step) * step; t < to; t += step) {
      const d = new Date(t);
      const x = ((t - from) / span) * 100;
      if (x < 4 || x > 96) continue;
      ticks.push({
        x,
        label:
          d.getHours() === 0 && d.getMinutes() === 0
            ? d.toLocaleDateString('de-DE', { weekday: 'short' })
            : hm(t),
      });
    }
    return {
      path,
      area,
      bands,
      segs,
      maybe,
      ticks,
      max: `${decimal(top / 1000, 1)} kW`,
      summary: `${watts(lo)} bis ${watts(hi)}`,
      baseY: sel === BASE_ID && base !== null ? (py(base) / H) * 100 : null,
    };
  });

  /**
   * Preis und Verbrauch zusammen, als Streifen unter dem Verlauf, je Viertelstunde: rot, wo es teuer war und viel lief.
   * Teuer ist das obere Drittel der Preise im Ausschnitt, viel mindestens 300 W ueber dem Grundverbrauch, und es
   * kostete mindestens 10 ct mehr als zum guenstigsten Preis. Nur im
   * dynamischen Tarif, sonst ist der Preis immer gleich.
   */
  protected readonly costStrip = computed(() => {
    const g = this.geo();
    if (!g || !this.power.slots().length) return null;
    const { pts, from, to, span } = g;
    const priceAt = this.power.priceAt();
    const base = this.power.base() ?? Math.min(...pts.map((x) => x.w));
    const q = 15 * 60_000;
    const end = Math.min(to, Date.now());
    const cells: { a: number; b: number; w: number; p: number }[] = [];
    for (let a = Math.floor(from / q) * q; a < end; a += q) {
      const b = a + q;
      const xs = pts.filter((x) => x.t >= a && x.t < b);
      if (!xs.length) continue;
      cells.push({
        a: Math.max(a, from),
        b: Math.min(b, end),
        w: xs.reduce((s, x) => s + x.w, 0) / xs.length,
        p: priceAt(a + q / 2),
      });
    }
    if (!cells.length) return null;
    const lo = Math.min(...cells.map((c) => c.p));
    const hi = Math.max(...cells.map((c) => c.p));
    if (hi - lo < 0.005) return null;
    const third = (hi - lo) / 3;
    const tone = (c: (typeof cells)[number]) =>
      c.p >= hi - third && c.w >= base + 300 ? 'bad' : '';
    // Gleiche Nachbarn zu einem Stueck zusammen, mit Energie und Kosten des Stuecks
    const runs: { a: number; b: number; tone: string; kwh: number; eur: number }[] = [];
    for (const c of cells) {
      const t = tone(c);
      const e = (c.w * (c.b - c.a)) / HOUR / 1000;
      const last = runs[runs.length - 1];
      if (last && last.tone === t && last.b >= c.a) {
        last.b = c.b;
        last.kwh += e;
        last.eur += e * c.p;
      } else runs.push({ a: c.a, b: c.b, tone: t, kwh: e, eur: e * c.p });
    }
    // Erklaerung beim Antippen: wann, Preis im Schnitt, Verbrauch, Kosten und was es zum guenstigsten Preis gekostet haette
    // Unter 10 ct mehr lohnt kein Hinweis
    return runs
      .filter((r) => r.tone && r.eur - r.kwh * lo >= 0.1)
      .map((r) => ({
        key: `${r.tone}${r.a}`,
        tone: r.tone,
        left: ((r.a - from) / span) * 100,
        width: ((r.b - r.a) / span) * 100,
        more: `${euro(r.eur - r.kwh * lo, 2)} mehr bezahlt`,
        detail: `${hm(r.a)}–${hm(r.b)} · ${kwh(r.kwh)} zu Ø ${cent(r.eur / r.kwh)}`,
      }));
  });

  /** Fadenkreuz am Zeiger: eigene Rechnung, damit der Verlauf selbst beim Bewegen stehen bleibt */
  protected readonly tip = computed(() => {
    const h = this.hover();
    const g = this.geo();
    if (h === null || !g) return null;
    const { pts, from, span, px, py } = g;
    const t = from + h * span;
    const near = pts.reduce((a, x) => (Math.abs(x.t - t) < Math.abs(a.t - t) ? x : a));
    const icons = this.power
      .loads()
      .filter((l) => !l.group && l.spans.some((s) => s.from <= near.t && s.to >= near.t))
      .map((l) => l.icon);
    const x0 = ((near.t - from) / span) * 100;
    return {
      x: (px(near.t) / W) * 100,
      y: (py(near.w) / H) * 100,
      value: watts(near.w),
      time: hm(near.t),
      price: this.power.slots().length ? cent(this.power.priceAt()(near.t)) : null,
      costly: (this.costStrip() ?? []).find((r) => x0 >= r.left && x0 <= r.left + r.width) ?? null,
      icons,
    };
  });

  /** Neuer Ausschnitt um `at` (0 bis 1), hoechstens die letzten 24 Stunden, mindestens 15 Minuten */
  private zoomTo(span: number, at: number, ref = this.window()) {
    const now = Date.now();
    const s = Math.min(DAY, Math.max(15 * 60_000, span));
    if (s >= DAY) {
      this.zoom.set(null);
      this.live.set(24);
      return;
    }
    const anchor = ref.from + at * (ref.to - ref.from);
    let from = anchor - at * s;
    from = Math.min(now - s, Math.max(now - DAY, from));
    this.zoom.set({ from, to: from + s });
  }

  private shift(dt: number) {
    const z = this.zoom();
    if (!z) return;
    const now = Date.now();
    const s = z.to - z.from;
    const from = Math.min(now - s, Math.max(now - DAY, z.from + dt));
    this.zoom.set({ from, to: from + s });
  }

  /** Zwei Finger auf dem Trackpad (kommt mit Strg) oder Strg plus Rad zoomen, waagerecht wischen verschiebt */
  protected wheel(e: WheelEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const w = this.window();
    if (e.ctrlKey) {
      e.preventDefault();
      this.zoomTo((w.to - w.from) * Math.exp(e.deltaY * 0.01), (e.clientX - box.left) / box.width);
    } else if (Math.abs(e.deltaX) > Math.abs(e.deltaY) && this.zoom()) {
      e.preventDefault();
      this.shift((e.deltaX / box.width) * (w.to - w.from));
    }
  }

  protected down(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    this.touches.set(e.pointerId, e.clientX);
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    const w = this.window();
    if (this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      this.pinch = {
        dist: Math.max(10, Math.abs(a - b)),
        from: w.from,
        to: w.to,
        mid: ((a + b) / 2 - box.left) / box.width,
      };
      this.drag = null;
    } else {
      this.drag = { x: e.clientX, from: w.from, to: w.to };
      this.move(e);
    }
  }

  protected move(e: PointerEvent) {
    const box = (e.currentTarget as HTMLElement).getBoundingClientRect();
    if (this.touches.has(e.pointerId)) this.touches.set(e.pointerId, e.clientX);
    if (this.pinch && this.touches.size === 2) {
      const [a, b] = [...this.touches.values()];
      const ref = { from: this.pinch.from, to: this.pinch.to };
      this.zoomTo(
        (ref.to - ref.from) * (this.pinch.dist / Math.max(10, Math.abs(a - b))),
        this.pinch.mid,
        ref,
      );
      return;
    }
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    // Gezogen wird erst ab ein paar Pixeln, sonst ist es ein Antippen fuer den Wert
    if (this.drag && this.zoom() && Math.abs(e.clientX - this.drag.x) > 6) {
      const z = this.drag;
      this.zoom.set({ from: z.from, to: z.to });
      this.shift(((this.drag.x - e.clientX) / box.width) * (z.to - z.from));
      this.hover.set(null);
      return;
    }
    this.hover.set(x);
    const y = Math.min(1, Math.max(0, (e.clientY - box.top) / box.height));
    this.peek.set(this.deviceAt(x, y));
  }

  /**
   * Geraet unter dem Zeiger (`x`, `y` von 0 bis 1): das, in dessen Streifen der Zeiger steht. Darueber oder darunter das
   * mit dem naechsten Streifen, so ist unter dem Auto auch die Waschmaschine obendrauf zu erreichen.
   */
  private deviceAt(x: number, y: number) {
    const w = this.window();
    const t = w.from + x * (w.to - w.from);
    const running = this.power
      .loads()
      .filter((l) => !l.group && l.spans.some((sp) => sp.from <= t && sp.to >= t));
    const g = this.geo();
    const st = this.stack();
    if (!g || !st || running.length < 2) return running[0]?.id ?? null;
    const j = g.pts.reduce((m, q, k) => (Math.abs(q.t - t) < Math.abs(g.pts[m].t - t) ? k : m), 0);
    const watt = ((H - 1 - y * H) / (H - 2)) * g.top;
    const gap = (id: string) => {
      const i = st.ids.indexOf(id);
      const lo = st.lo[i]?.[j] ?? 0;
      const hi = st.hi[i]?.[j] ?? 0;
      if (hi <= lo) return Infinity;
      return watt < lo ? lo - watt : watt > hi ? watt - hi : 0;
    };
    const best = running.reduce((m, l) => (gap(l.id) < gap(m.id) ? l : m));
    return isFinite(gap(best.id)) ? best.id : running[0].id;
  }

  protected up(e: PointerEvent) {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    if (!this.touches.size) this.drag = null;
  }

  /**
   * Woche und Monat je Tag, Jahr je Monat, aus der Tagesstatistik; heute aus dem Zaehlerstand. Die Aufteilung kommt aus den
   * Statistiken, die das Dashboard je Verbraucher schreibt. Ist ein Posten gewaehlt, zeigen die Balken nur ihn.
   */
  protected readonly period = computed(() => {
    const r = this.range();
    const u = this.usage();
    if (r === 'day' || !u) return null;
    const priceAt = this.power.priceAt();
    const day = today();
    const now = new Date();
    const dayMap = (rows: { start: number; change: number | null }[]) => {
      const m = new Map<number, number>();
      for (const row of rows)
        m.set(new Date(row.start).setHours(0, 0, 0, 0), Math.max(0, row.change ?? 0));
      return m;
    };
    const totalDays = dayMap(this.power.days().energy);
    if (u.today !== null) totalDays.set(day, u.today);
    const stats = this.power.loadDays();
    const parts = [
      ...this.power.known.map((k) => ({ id: k.id, name: k.name, icon: k.icon, group: k.group })),
      { id: BASE_ID, name: 'Grundverbrauch', icon: 'plug', group: undefined },
    ];
    const loadMaps: Record<string, Map<number, number>> = Object.fromEntries(
      parts.map((k) => [k.id, dayMap(stats[k.id] ?? [])]),
    );
    // Lampen und Rollladen wie beim Tag als je eine Zeile, ihre Tage zusammengezaehlt
    const groups = [
      { group: 'light', id: 'licht', name: 'Licht', icon: 'bulb' },
      { group: 'cover', id: 'rollladen', name: 'Rollladen', icon: 'blinds' },
    ].filter((g) => parts.some((k) => k.group === g.group));
    for (const g of groups) {
      const m = new Map<number, number>();
      for (const k of parts.filter((x) => x.group === g.group))
        for (const [t, v] of loadMaps[k.id]) m.set(t, (m.get(t) ?? 0) + v);
      loadMaps[g.id] = m;
    }
    const known = [
      ...parts.filter((k) => !k.group),
      ...groups.map(({ id, name, icon }) => ({ id, name, icon })),
    ];
    const sel = this.shown();
    const pickMap = (): Map<number, number> => {
      if (!sel) return totalDays;
      if (sel !== 'rest') return loadMaps[sel] ?? new Map();
      const m = new Map<number, number>();
      for (const [t, v] of totalDays)
        m.set(t, Math.max(0, v - parts.reduce((a, k) => a + (loadMaps[k.id].get(t) ?? 0), 0)));
      return m;
    };
    const shown = pickMap();
    const sumIn = (m: Map<number, number>, from: number, to: number) => {
      let v = 0;
      let any = false;
      for (const [t, x] of m)
        if (t >= from && t < to) {
          v += x;
          any = true;
        }
      return any ? v : null;
    };
    // Kosten Tag fuer Tag zum Preis, der an dem Tag galt
    const costIn = (m: Map<number, number>, from: number, to: number) => {
      let eur = 0;
      for (const [t, x] of m) if (t >= from && t < to) eur += x * priceAt(t);
      return eur;
    };
    let items: {
      key: number;
      to: number;
      label: string;
      axis: string;
      now: boolean;
      week?: boolean;
    }[];
    if (r === 'year') {
      items = Array.from({ length: 12 }, (_, m) => {
        const from = new Date(now.getFullYear(), m, 1).getTime();
        const name = new Date(from).toLocaleDateString('de-DE', { month: 'long' });
        return {
          key: from,
          to: new Date(now.getFullYear(), m + 1, 1).getTime(),
          label: name,
          axis: name.slice(0, 1),
          now: m === now.getMonth(),
        };
      });
    } else {
      // Die letzten 7 oder 30 Tage bis heute; vor jedem Montag ein Strich fuer den Wochenwechsel
      const count = r === 'week' ? 7 : 30;
      const first = new Date(day);
      first.setDate(first.getDate() - (count - 1));
      items = Array.from({ length: count }, (_, i) => {
        const d = new Date(first);
        d.setDate(d.getDate() + i);
        const t = d.getTime();
        const next = new Date(d);
        next.setDate(next.getDate() + 1);
        const monday = d.getDay() === 1;
        return {
          key: t,
          to: next.getTime(),
          now: t === day,
          week: monday && i > 0,
          label: d.toLocaleDateString('de-DE', {
            weekday: 'short',
            day: 'numeric',
            month: 'numeric',
          }),
          axis:
            r === 'week'
              ? d.toLocaleDateString('de-DE', { weekday: 'short' })
              : monday
                ? d.toLocaleDateString('de-DE', { day: 'numeric', month: 'numeric' })
                : '',
        };
      });
    }
    const values = items.map((x) =>
      sumIn(totalDays, x.key, x.to) === null ? null : (sumIn(shown, x.key, x.to) ?? 0),
    );
    const peak = Math.max(0.1, ...values.map((v) => v ?? 0));
    const from = items[0].key;
    const to = items[items.length - 1].to;
    const total = sumIn(totalDays, from, to) ?? 0;
    const count = values.filter((v) => v !== null).length;
    const bars = items.map((x, i) => ({
      i,
      key: x.key,
      now: x.now,
      week: !!x.week,
      empty: values[i] === null,
      level: ((values[i] ?? 0) / peak) * 100,
      axis: x.axis,
      label: x.label,
      value:
        values[i] === null ? '' : `${kwh(values[i]!)} · ${euro(costIn(shown, x.key, x.to), 2)}`,
    }));
    const row = (id: string, name: string, icon: string, v: number, eur: number) => ({
      id,
      name,
      icon,
      detail: total > 0 ? `${Math.round((v / total) * 100)} %` : '',
      value: `≈ ${kwh(v)}`,
      cost: euro(eur, 2),
      w: total > 0 ? (v / total) * 100 : 0,
    });
    const loads = known.map((k) => ({
      ...k,
      v: sumIn(loadMaps[k.id], from, to) ?? 0,
      eur: costIn(loadMaps[k.id], from, to),
    }));
    const devices = loads.filter((k) => k.id !== BASE_ID && k.v >= 0.02).sort((a, b) => b.v - a.v);
    const base = loads.find((k) => k.id === BASE_ID)!;
    const rest = Math.max(0, total - loads.reduce((a, k) => a + k.v, 0));
    const restEur = Math.max(0, costIn(totalDays, from, to) - loads.reduce((a, k) => a + k.eur, 0));
    const rows =
      devices.length || base.v > 0
        ? [
            ...devices.map((k) => row(k.id, k.name, k.icon, k.v, k.eur)),
            ...(base.v > 0 ? [row(BASE_ID, base.name, base.icon, base.v, base.eur)] : []),
            { ...row('rest', 'Übrige', 'bolt', rest, restEur), value: kwh(rest) },
          ]
        : [];
    const selSum = values.reduce<number>((a, v) => a + (v ?? 0), 0);
    const pick = this.pick();
    const hit = pick === null ? null : (bars[pick] ?? null);
    return {
      bars,
      rows,
      picked: hit && !hit.empty ? hit : null,
      title: sel
        ? (rows.find((x) => x.id === sel)?.name ?? '')
        : r === 'week'
          ? '7 Tage'
          : r === 'month'
            ? '30 Tage'
            : String(now.getFullYear()),
      total: `${kwh(selSum)} · ${euro(
        items.reduce((a, x) => a + costIn(shown, x.key, x.to), 0),
        2,
      )}`,
      avg: count ? `Ø ${kwh(selSum / count)} je ${r === 'year' ? 'Monat' : 'Tag'}` : '',
    };
  });

  protected setRange(r: Range) {
    if (r !== this.range()) this.swap.update((n) => n + 1);
    this.range.set(r);
    this.pick.set(null);
    this.sel.set(null);
  }

  /** Letzte 24, 12, 6 oder 3 Stunden bis jetzt */
  protected showLast(h: number) {
    if (this.zoom() || h !== this.live()) this.swap.update((n) => n + 1);
    this.zoom.set(null);
    this.live.set(h);
    this.sel.set(null);
  }

  /** Posten waehlen oder abwaehlen; der Ausschnitt bleibt, wie er ist */
  protected toggle(id: string, rooms = false) {
    if (rooms) this.roomsOpen.set(this.sel() === id ? !this.roomsOpen() : true);
    this.sel.set(this.sel() === id ? null : id);
  }

  /** Bearbeiteter Bereich im Zuordnen-Dialog; ohne ihn zeigt der Dialog die Liste der Laeufe */
  protected readonly markDraft = signal<MarkDraft | null>(null);
  protected readonly marking = signal(false);
  protected readonly markLoads = computed(() => [
    ...this.power.known.map((k) => ({ id: k.id, name: k.name, icon: k.icon })),
    NO_LOAD_ITEM,
  ]);

  /** Laeufe im sichtbaren Ausschnitt, neueste zuerst: markierte, erkannte, der gerade laufende und unbekannte Bloecke */
  protected readonly markRuns = computed<MarkRun[]>(() => {
    const tr = this.power.trace();
    if (!tr) return [];
    // Alles, was der Verlauf hat, seit gestern 0 Uhr
    const from = tr.day - DAY;
    const to = Date.now();
    const base = this.power.base() ?? 0;
    const priceAt = this.power.priceAt();
    const loads = this.markLoads();
    const marks = this.power.marks().filter((m) => m.to > from && m.from < to);
    const free = (a: number, b: number) => !marks.some((m) => m.to > a && m.from < b);
    const label = (a: number, b: number) =>
      `${a < today() ? 'gestern ' : ''}${hm(a)}–${Date.now() - b < 2 * 60_000 ? 'jetzt' : hm(b)}`;
    const amount = (v: number, t: number) => `≈ ${kwh(v)} · ${euro(v * priceAt(t), 2)}`;
    const out: MarkRun[] = marks.map((m) => {
      const l = loads.find((x) => x.id === m.load);
      return {
        key: `m${m.at}`,
        from: m.from,
        to: m.to,
        load: m.load,
        name: l?.name ?? m.load,
        icon: l?.icon ?? 'bolt',
        when: label(m.from, m.to),
        kwh: amount(m.kwh, m.from),
        at: m.at,
      };
    });
    const seen: { from: number; to: number }[] = [];
    // Fernseher und Station ziehen weniger als ein Block, neben ihnen kann ein Toaster laufen
    const strong = new Set(this.power.known.filter((k) => k.maxW >= BLOCK_W).map((k) => k.id));
    for (const l of this.power.loads().filter((x) => !x.group)) {
      for (const x of l.spans.filter((s) => s.to > from && s.from < to)) {
        if (strong.has(l.id)) seen.push(x);
        if (free(x.from, x.to))
          out.push({
            key: `${l.id}${x.from}`,
            from: x.from,
            to: x.to,
            load: l.id,
            name: l.name,
            icon: l.icon,
            when: label(x.from, x.to),
            kwh: amount(x.kwh, x.from),
            at: null,
          });
      }
    }
    const pd = this.power.pending();
    if (pd && free(pd.from, Date.now())) {
      seen.push({ from: pd.from, to: Date.now() });
      out.push({
        key: 'pending',
        from: pd.from,
        to: Date.now(),
        load: null,
        name: 'Wird erkannt',
        icon: pd.loads[0]?.icon ?? 'bolt',
        when: label(pd.from, Date.now()),
        kwh: amount(pd.kwh, pd.from),
        at: null,
      });
    }
    // Bloecke, die niemandem gehoeren: was ueber die Grundlast hinausgeht, ohne ein erkanntes Geraet
    const spans = tr.points.map((q, i) => ({
      from: q.t,
      to: tr.points[i + 1]?.t ?? Date.now(),
      left: Math.max(0, q.w - base),
    }));
    for (const b of findBlocks(spans, from, to)) {
      if (!free(b.from, b.to) || seen.some((x) => x.to > b.from && x.from < b.to)) continue;
      const v = b.parts.reduce(
        (a, i) => a + (spans[i].left * (spans[i].to - spans[i].from)) / HOUR / 1000,
        0,
      );
      if (v >= 0.02)
        out.push({
          key: `u${b.from}`,
          from: b.from,
          to: b.to,
          load: null,
          name: 'Unbekannt',
          icon: 'bolt',
          when: label(b.from, b.to),
          kwh: amount(v, b.from),
          at: null,
        });
    }
    return out.sort((a, b) => b.from - a.from);
  });

  /** Verlauf um den bearbeiteten Bereich, der Bereich selbst und was darin lief */
  protected readonly markPlot = computed(() => {
    const d = this.markDraft();
    const tr = this.power.trace();
    if (!d || !tr) return null;
    const a = d.view.from;
    const b = d.view.to;
    const pts = meanSteps(tr.points, a, b, Math.max(10_000, (b - a) / 200));
    if (pts.length < 2) return null;
    const top = Math.max(1000, Math.ceil(Math.max(...pts.map((x) => x.w)) / 500) * 500);
    const px = (t: number) => ((t - a) / (b - a)) * MW;
    const py = (w: number) => MH - 1 - (w / top) * (MH - 2);
    const path = pts
      .map((x, i) => `${i ? 'L' : 'M'}${px(x.t).toFixed(1)} ${py(x.w).toFixed(1)}`)
      .join('');
    const m = makeMark(
      tr.points.filter((x) => x.t < d.to),
      d.from,
      d.to,
      this.power.base() ?? 0,
      '',
    );
    const min = Math.round((d.to - d.from) / 60_000);
    return {
      path,
      left: ((d.from - a) / (b - a)) * 100,
      width: ((d.to - d.from) / (b - a)) * 100,
      max: `${decimal(top / 1000, 1)} kW`,
      start: `${a < today() ? 'gestern ' : ''}${hm(a)}`,
      end: hm(b),
      back: a > tr.day - DAY + 1000,
      ahead: b < Date.now() - 60_000,
      sum: `${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`} · ≈ ${kwh(m.kwh)}`,
      blocks: m.blocks.length === 1 ? '1 Block' : `${m.blocks.length} Blöcke`,
    };
  });

  protected openMarks(dlg: HTMLDialogElement) {
    this.markDraft.set(null);
    dlg.showModal();
  }

  /** Ausschnitt um einen Bereich, nicht vor dem Verlauf und nicht nach jetzt */
  private viewOf(from: number, to: number) {
    const pad = around(to - from);
    return {
      from: Math.max((this.power.trace()?.day ?? 0) - DAY, from - pad),
      to: Math.min(Date.now(), to + pad),
    };
  }

  /** Ausschnitt um die Haelfte frueher oder spaeter, der Bereich bleibt */
  protected pan(dir: -1 | 1) {
    const d = this.markDraft();
    const first = this.power.trace()?.day;
    if (!d || first === undefined) return;
    const w = d.view.to - d.view.from;
    const to = Math.min(Date.now(), Math.max(first - DAY + w, d.view.to + (dir * w) / 2));
    this.markDraft.set({ ...d, view: { from: to - w, to } });
  }

  protected editRun(r: MarkRun) {
    const to = Math.min(r.to, Date.now());
    this.markDraft.set({ from: r.from, to, load: r.load, at: r.at, view: this.viewOf(r.from, to) });
  }

  /** Neuer Bereich: im sichtbaren Ausschnitt, gewaehlt wird er durch Ziehen im Verlauf */
  protected newRun() {
    const { from, to } = this.window();
    this.markDraft.set({
      from: Math.max(from, to - 15 * 60_000),
      to,
      load: null,
      at: null,
      view: { from, to },
    });
  }

  private pull: { start: number; box: DOMRect } | null = null;

  /** Zeit unter dem Zeiger im kleinen Verlauf, eingerastet an der naechsten deutlichen Flanke der Leistung */
  private pointAt(e: PointerEvent, box: DOMRect) {
    const d = this.markDraft()!;
    const x = Math.min(1, Math.max(0, (e.clientX - box.left) / box.width));
    const t = d.view.from + x * (d.view.to - d.view.from);
    const pts = this.power.trace()?.points ?? [];
    let best = t;
    let dist = SNAP_MS;
    for (let i = 1; i < pts.length; i++) {
      const p = pts[i];
      if (Math.abs(p.t - t) < dist && Math.abs(p.w - pts[i - 1].w) >= BLOCK_W / 2) {
        best = p.t;
        dist = Math.abs(p.t - t);
      }
    }
    return Math.min(Date.now(), best);
  }

  /** Ziehen im kleinen Verlauf waehlt den Bereich; danach rueckt der Ausschnitt an ihn heran */
  protected pullDown(e: PointerEvent) {
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture?.(e.pointerId);
    const box = el.getBoundingClientRect();
    this.pull = { start: this.pointAt(e, box), box };
  }

  protected pullMove(e: PointerEvent) {
    if (!this.pull) return;
    const t = this.pointAt(e, this.pull.box);
    const a = Math.min(t, this.pull.start);
    const b = Math.max(t, this.pull.start);
    if (b - a >= 10_000) this.markDraft.set({ ...this.markDraft()!, from: a, to: b });
  }

  protected pullUp() {
    if (!this.pull) return;
    this.pull = null;
    const d = this.markDraft()!;
    this.markDraft.set({ ...d, view: this.viewOf(d.from, d.to) });
  }

  protected draftTime(which: 'from' | 'to', raw: string) {
    const d = this.markDraft();
    const [h, m] = raw.split(':').map(Number);
    if (!d || isNaN(h) || isNaN(m)) return;
    // Uhrzeit am selben Tag wie bisher; liegt sie dann in der Zukunft, ist gestern gemeint
    const t = new Date(d[which]);
    t.setHours(h, m, 0, 0);
    let v = t.getTime();
    if (v > Date.now()) v -= DAY;
    const next = { ...d, [which]: v };
    if (next.to <= next.from) {
      if (which === 'to') next.to = Math.min(Date.now(), next.to + DAY);
      else next.to = Math.min(Date.now(), next.from + 15 * 60_000);
    }
    if (next.to > next.from) this.markDraft.set({ ...next, view: this.viewOf(next.from, next.to) });
  }

  /** Bereich um eine Minute verschieben, Anfang oder Ende */
  protected nudge(which: 'from' | 'to', min: number) {
    const d = this.markDraft();
    if (!d) return;
    const v = Math.min(Date.now(), d[which] + min * 60_000);
    const next = { ...d, [which]: v };
    if (next.to <= next.from) return;
    // Ragt der Bereich aus dem Ausschnitt, rueckt der Ausschnitt nach
    const out = next.from < d.view.from || next.to > d.view.to;
    this.markDraft.set(out ? { ...next, view: this.viewOf(next.from, next.to) } : next);
  }

  protected pickLoad(id: string) {
    const d = this.markDraft();
    if (d) this.markDraft.set({ ...d, load: id });
  }

  protected async saveMark() {
    const d = this.markDraft();
    if (!d?.load) return;
    this.marking.set(true);
    try {
      await this.power.mark(d.from, d.to, d.load, d.at);
      this.markDraft.set(null);
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.marking.set(false);
    }
  }

  protected async removeMark() {
    const d = this.markDraft();
    if (d?.at === null || !d) return;
    this.marking.set(true);
    try {
      await this.power.unmark(d.at);
      this.markDraft.set(null);
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.marking.set(false);
    }
  }

  protected hm(t: number) {
    return hm(t);
  }

  protected readonly MW = MW;
  protected readonly MH = MH;

  /**
   * Mittlerer Preis im dynamischen Tarif, nach dem Verbrauch gewichtet: die Kosten seit Beginn des Tarifs (hoechstens ein
   * Jahr) durch die kWh. Beginnt er erst, der Mittel der bekannten Abschnitte.
   */
  private readonly meanPrice = computed(() => {
    const reading = this.power.reading();
    const tariffs = this.power.tariffs();
    const t = tariffs[tariffs.length - 1];
    const now = Date.now();
    const from = Math.max(tariffStart(t.from), now - 365 * DAY);
    const rows = [...this.power.days().energy, ...this.power.hours().energy].sort(
      (a, b) => a.end - b.end,
    );
    const start = reading === null || from >= now ? null : stateAt(rows, from);
    if (reading !== null && start !== null && reading - start >= 1) {
      const eur = usageCost(rows, reading, from, now, tariffs, this.power.priceAt());
      if (eur !== null) return eur / (reading - start);
    }
    const slots = this.power.slots();
    return slots.length ? slots.reduce((a, s) => a + s.price, 0) / slots.length : null;
  });

  /** Angetippte Stunde der Preiskurve */
  protected readonly pricePick = signal<number | null>(null);

  /**
   * Dynamischer Tarif: Preis jetzt und die Preiskurve je Stunde (Mittel ihrer Viertelstunden) fuer heute oder morgen. Die
   * Balken sind grau, nur die billigste Stunde gruen und die teuerste rot, die laufende blau. Der Preis jetzt ist gruen im
   * billigsten Drittel des Tages, rot im teuersten, dazwischen ohne Farbe.
   */
  protected readonly prices = computed(() => {
    const slots = this.power.slots();
    if (!slots.length) return null;
    const now = Date.now();
    const day0 = today();
    // Alle bekannten Stunden am Stueck (heute, ab Mittag auch morgen), Preis als Mittel der Viertelstunden
    const start = new Date(slots[0].from).setMinutes(0, 0, 0);
    const end = slots[slots.length - 1].to;
    const hours: { t: number; v: number }[] = [];
    for (let t = start; t < end; t += HOUR) {
      const xs = slots.filter((s) => s.from >= t && s.from < t + HOUR);
      if (xs.length) hours.push({ t, v: xs.reduce((a, s) => a + s.price, 0) / xs.length });
    }
    // Bewertet wird, was noch kommt
    const ahead = hours.filter((h) => h.t + HOUR > now);
    if (!ahead.length) return null;
    const all = hours.map((h) => h.v);
    const top = Math.max(...all);
    const bottom = Math.min(...all);
    const lo = Math.min(...ahead.map((h) => h.v));
    const hi = Math.max(...ahead.map((h) => h.v));
    const third = (hi - lo) / 3;
    const flat = hi - lo < 0.005;
    const min = ahead.find((h) => h.v === lo)!;
    const max = ahead.find((h) => h.v === hi)!;
    const day = (t: number) => (new Date(t).setHours(0, 0, 0, 0) === day0 ? '' : 'morgen ');
    const label = (t: number) =>
      `${day(t)}${new Date(t).getHours()}–${new Date(t + HOUR).getHours() || 24} Uhr`;
    const span = end - start;
    // Je Stunde ein Punkt in ihrer Mitte (x in % der ganzen Spanne, y in % von oben)
    const level = (v: number) =>
      flat ? '' : v <= lo + third ? 'watt-low' : v >= hi - third ? 'watt-peak' : '';
    const bars = hours.map((h, i) => ({
      i,
      key: h.t,
      label: label(h.t),
      value: cent(h.v),
      num: decimal(h.v * 100, 1),
      level: level(h.v),
      when: label(h.t),
      now: h.t <= now && h.t + HOUR > now,
      x: ((h.t + HOUR / 2 - start) / span) * 100,
      y: 88 - (top - bottom < 0.005 ? 0.5 : (h.v - bottom) / (top - bottom)) * 76,
    }));
    const at = (t: number) => bars.find((b) => b.key === t)!;
    const line = smoothPath(bars.map((b) => [b.x, b.y]));
    const first = bars[0];
    const last = bars[bars.length - 1];
    const curve = line.replace(/^M[^C]*/, '');
    const dots = [
      ...(flat
        ? []
        : [
            { ...at(min.t), tone: 'green' },
            { ...at(max.t), tone: 'red' },
          ]),
      ...bars.filter((b) => b.now).map((b) => ({ ...b, tone: 'blue' })),
    ].map((b) => ({ x: b.x, y: b.y, tone: b.tone }));
    // Alle 6 Stunden eine Marke, um Mitternacht der Wochentag
    const ticks: { x: number; label: string }[] = [];
    for (let t = start; t <= end; t += HOUR) {
      const h = new Date(t).getHours();
      if (h % 6 === 0 && t > start && t < end) {
        ticks.push({
          x: ((t - start) / span) * 100,
          label: h === 0 ? WEEKDAY.format(t).slice(0, 2) : `${h}:00`,
        });
      }
    }
    const cur = slots.find((s) => s.from <= now && s.to > now);
    const mean = ahead.reduce((a, h) => a + h.v, 0) / ahead.length;
    const picked = this.pricePick();
    return {
      start,
      end,
      // So viele Tage breit: sichtbar ist immer einer, der Rest scrollt seitlich
      days: Math.max(1, span / DAY),
      line: `M${first.x},${first.y} ${curve}`,
      area: `M0,100 L0,${first.y} L${first.x},${first.y} ${curve} L100,${last.y} L100,100 Z`,
      dots,
      ticks,
      bars,
      picked: picked === null ? null : (bars[picked] ?? null),
      now: cur
        ? { num: decimal(cur.price * 100, 1), level: level(cur.price), when: `bis ${hm(cur.to)}` }
        : null,
      title: 'Ab jetzt',
      mean: `Ø ${cent(mean)}`,
      low: { value: cent(lo), when: label(min.t) },
      high: { value: cent(hi), when: label(max.t) },
    };
  });

  /**
   * Alle bekannten Stunden (heute, ab Mittag auch morgen) als Liste, je Tag mit Ueberschrift: Preis als Mittel der
   * Viertelstunden, die billigste gruen, die teuerste rot, die laufende markiert, vergangene blasser
   */
  protected readonly priceTable = computed(() => {
    const slots = this.power.slots();
    if (!slots.length) return [];
    const now = Date.now();
    const first = new Date(slots[0].from).setMinutes(0, 0, 0);
    const end = slots[slots.length - 1].to;
    const hours: { t: number; v: number }[] = [];
    for (let t = first; t < end; t += HOUR) {
      const xs = slots.filter((x) => x.from >= t && x.from < t + HOUR);
      if (xs.length) hours.push({ t, v: xs.reduce((a, x) => a + x.price, 0) / xs.length });
    }
    const future = hours.filter((h) => h.t + HOUR > now);
    const lo = Math.min(...future.map((h) => h.v));
    const hi = Math.max(...future.map((h) => h.v));
    const day0 = today();
    const days: {
      key: number;
      name: string;
      rows: {
        key: number;
        label: string;
        value: string;
        tone: string;
        now: boolean;
        past: boolean;
      }[];
    }[] = [];
    for (const h of hours) {
      const d = new Date(h.t).setHours(0, 0, 0, 0);
      if (days[days.length - 1]?.key !== d) {
        days.push({
          key: d,
          name: d === day0 ? 'Heute' : d === nextDay(day0) ? 'Morgen' : WEEKDAY.format(d),
          rows: [],
        });
      }
      const past = h.t + HOUR <= now;
      days[days.length - 1].rows.push({
        key: h.t,
        label: `${new Date(h.t).getHours()}–${new Date(h.t + HOUR).getHours() || 24} Uhr`,
        value: cent(h.v),
        tone: past || hi - lo < 0.005 ? '' : h.v === lo ? 'good' : h.v === hi ? 'bad' : '',
        now: h.t <= now && h.t + HOUR > now,
        past,
      });
    }
    return days;
  });

  /** Beim Aufklappen steht die laufende Stunde oben in der Liste */
  private readonly priceList = viewChild<ElementRef<HTMLElement>>('priceList');
  private readonly scrollPrices = effect(() => {
    if (this.opened() !== 'price') return;
    const el = this.priceList()?.nativeElement;
    const row = el?.querySelector<HTMLElement>('.cur');
    if (el && row) el.scrollTop = row.offsetTop - el.offsetTop - 28;
  });

  /** Stunde unter Finger oder Maus im Preisgraphen */
  protected pickPrice(e: PointerEvent, start: number, end: number) {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const t = start + Math.floor((((e.clientX - r.left) / r.width) * (end - start)) / HOUR) * HOUR;
    const i = this.prices()?.bars.findIndex((b) => b.key === t) ?? -1;
    this.pricePick.set(i < 0 ? null : i);
  }

  /** Die Preiskurve beginnt zwei Stunden vor jetzt, so reicht sie ohne Scrollen bis etwa zum naechsten Mittag */
  private readonly priceScroll = viewChild<ElementRef<HTMLElement>>('priceScroll');
  private readonly scrollCurve = effect(() => {
    const el = this.priceScroll()?.nativeElement;
    const pr = untracked(() => this.prices());
    if (!el || !pr) return;
    requestAnimationFrame(() => {
      el.scrollLeft = ((Date.now() - 2 * HOUR - pr.start) / (pr.end - pr.start)) * el.scrollWidth;
    });
  });

  /** Aufgeklappte Karte rechts, hoechstens eine; zu Beginn die Hochrechnung */
  protected readonly opened = signal<'price' | 'year' | null>('year');
  protected flip(card: 'price' | 'year') {
    this.opened.set(this.opened() === card ? null : card);
    this.pricePick.set(null);
  }

  protected readonly bill = computed(() => {
    const u = this.usage();
    if (!u?.perYear) return null;
    // Hochgerechnet wird mit dem neuesten Tarif, auch wenn er erst bald beginnt
    const tariffs = this.power.tariffs();
    const t = tariffs[tariffs.length - 1];
    const p = t.dynamic
      ? this.meanPrice()
      : this.power.priceAt()(Math.max(Date.now(), tariffStart(t.from)));
    if (p === null) return null;
    const b = powerBill(u.perYear, p, t.base, t.prepayment);
    const gain = b.balance >= 0;
    const scale = Math.max(b.prepaid, b.cost) / 100;
    const lines = [
      {
        sign: '−',
        kind: 'power',
        name: 'Verbrauch',
        detail: `≈ ${kwh(u.perYear)} × ${t.dynamic ? 'Ø ' : ''}${cent(p)}`,
        value: euro(b.energy),
      },
      ...(t.base
        ? [
            {
              sign: '−',
              kind: 'fixed',
              name: 'Grundpreis',
              detail: 'Pro Jahr',
              value: euro(t.base),
            },
          ]
        : []),
    ];
    return {
      hasPrepay: t.prepayment > 0,
      gain,
      result: t.prepayment > 0 ? `≈ ${euro(Math.abs(b.balance))}` : `≈ ${euro(b.cost)}`,
      basis: u.days === 1 ? 'Aus 1 Tag' : `Aus ${u.days} Tagen`,
      prepaid: euro(b.prepaid),
      cost: euro(b.cost),
      paidBar: [
        { kind: 'paid', w: b.prepaid / scale },
        ...(gain ? [] : [{ kind: 'loss', w: -b.balance / scale }]),
      ],
      costBar: [
        { kind: 'power', w: b.energy / scale },
        { kind: 'fixed', w: t.base / scale },
        ...(gain ? [{ kind: 'gain', w: b.balance / scale }] : []),
      ].filter((x) => x.w > 0),
      lines:
        t.prepayment > 0
          ? [
              {
                sign: '',
                kind: 'paid',
                name: 'Abschlag',
                detail: `12 × ${euro(t.prepayment)}`,
                value: euro(b.prepaid),
              },
              ...lines,
            ]
          : lines,
      fit: `${euro(b.fit)} / Monat`,
    };
  });

  protected fmt(v: number, digits: number) {
    return v ? decimal(v, digits) : '';
  }

  protected val(e: Event) {
    return (e.target as HTMLInputElement).value;
  }

  protected openTariff(dlg: HTMLDialogElement) {
    this.draft.set(this.power.tariffs().map((t) => ({ ...t })));
    dlg.showModal();
  }

  protected patch(i: number, key: 'price' | 'markup' | 'base' | 'prepayment', raw: string) {
    const v = raw.trim() ? num(raw) : 0;
    if (Number.isNaN(v)) return;
    const cents = key === 'price' || key === 'markup';
    this.draft.set(
      this.draft()!.map((t, k) => (k === i ? { ...t, [key]: cents ? v / 100 : v } : t)),
    );
  }

  /** Festpreis oder Boersenpreis */
  protected setDynamic(i: number, dynamic: boolean) {
    this.draft.set(
      this.draft()!.map((t, k) => (k === i ? { ...t, dynamic, markup: t.markup ?? 0 } : t)),
    );
  }

  protected setFrom(i: number, v: string) {
    if (v) this.draft.set(this.draft()!.map((t, k) => (k === i ? { ...t, from: v } : t)));
  }

  /** Ein neuer Tarif ab dem naechsten Monatsersten, mit den Werten des letzten */
  protected addTariff() {
    const d = this.draft()!;
    const last = d[d.length - 1];
    const next = new Date();
    next.setHours(0, 0, 0, 0);
    next.setDate(1);
    next.setMonth(next.getMonth() + 1);
    this.draft.set([...d, { ...last, from: dayKey(next.getTime()) }]);
  }

  protected removeTariff(i: number) {
    this.draft.set(this.draft()!.filter((_, k) => k !== i));
  }

  protected dayText(from: string) {
    const [y, m, d] = from.split('-').map(Number);
    return new Date(y, m - 1, d).toLocaleDateString('de-DE', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  }

  /** Am Desktop oeffnet ein Klick aufs Feld den Kalender sonst nur ueber dessen kleines Symbol. */
  protected showPicker(e: Event) {
    try {
      (e.target as HTMLInputElement).showPicker?.();
    } catch {
      /* iOS oeffnet ihn selbst */
    }
  }

  protected closeOnBackdrop(e: MouseEvent, dlg: HTMLDialogElement) {
    if (e.target === dlg) dlg.close();
  }

  protected async save(dlg: HTMLDialogElement) {
    this.saving.set(true);
    try {
      await this.svc.saveCosts({
        ...this.svc.costs(),
        power: { tariffs: powerTariffs(this.draft()!.length ? { tariffs: this.draft()! } : null) },
      });
      dlg.close();
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.saving.set(false);
    }
  }
}

/** Geraete in die erste Spalte, Licht und Rollladen in die zweite; leere Spalten fallen weg */
function byKind<T extends { id: string }>(xs: T[]): T[][] {
  const lamp = (x: T) => x.id === 'licht' || x.id === 'rollladen';
  return [xs.filter((x) => !lamp(x)), xs.filter(lamp)].filter((h) => h.length);
}

/** Erste Haelfte links, zweite rechts; leere Haelften fallen weg */
function halves<T>(xs: T[]): T[][] {
  const n = Math.ceil(xs.length / 2);
  return [xs.slice(0, n), xs.slice(n)].filter((h) => h.length);
}

/** Weiche Kurve durch die Punkte (Catmull-Rom als Bezier), oben und unten im Bild gehalten */
function smoothPath(pts: [number, number][]) {
  if (pts.length < 2) return pts.length ? `M${pts[0][0]},${pts[0][1]}` : '';
  const c = (v: number) => Math.min(98, Math.max(2, v)).toFixed(2);
  let d = `M${pts[0][0].toFixed(2)},${pts[0][1].toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const [p0, p1, p2, p3] = [pts[i - 1] ?? pts[i], pts[i], pts[i + 1], pts[i + 2] ?? pts[i + 1]];
    d += ` C${(p1[0] + (p2[0] - p0[0]) / 6).toFixed(2)},${c(p1[1] + (p2[1] - p0[1]) / 6)} ${(p2[0] - (p3[0] - p1[0]) / 6).toFixed(2)},${c(p2[1] - (p3[1] - p1[1]) / 6)} ${p2[0].toFixed(2)},${p2[1].toFixed(2)}`;
  }
  return d;
}
