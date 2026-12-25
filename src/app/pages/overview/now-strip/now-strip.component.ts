import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, inject, input, signal } from '@angular/core';
import { LaundryService, MachineTile } from '../../../core/laundry.service';
import { VacuumService } from '../../../core/vacuum.service';
import { COMMUTES, ROOMS, VACUUM, WORKPLACES } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { MeService } from '../../../core/me.service';
import { HassService } from '../../../core/hass.service';
import { hourBars, powerUsage, wattLevel } from '../../../core/power.calc';
import { PowerService } from '../../../core/power.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { MachineTileComponent } from '../../../shared/components/machine-tile/machine-tile.component';
import { decimal } from '../../../shared/utils/format';
import { steadyFoot } from '../../../shared/components/auto-off/steady.calc';
import { Jump, jumpFrom } from '../../../core/jump.service';

/**
 * Was gerade zaehlt, als Kacheln: Waschmaschine und Trockner, solange sie laufen, pausieren oder auf den Start warten,
 * Robi, solange er unterwegs ist oder einen Fehler hat, Dauerlicht, solange ein Raum nicht automatisch ausschaltet (ein Tipp
 * schaltet das wieder ein), und Strom immer, in dieser Reihenfolge. Mit `part` teilt die
 * Uebersicht sie auf: die wichtigste neben „Alles aus“, der Rest darunter. Ein Tipp springt zum ausfuehrlichen Block.
 */
@Component({
  selector: 'wd-now-strip',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, MachineTileComponent],
  templateUrl: './now-strip.component.html',
  styleUrl: './now-strip.component.scss',
  host: { '[class.no-tile]': '!shown().length', '[class.settled]': 'settled()' },
})
export class NowStripComponent {
  private readonly ha = inject(HassService);
  private readonly power = inject(PowerService);
  private readonly laundry = inject(LaundryService);
  private readonly el = inject(ElementRef<HTMLElement>);
  private readonly vacuum = inject(VacuumService);
  /** all: alle Kacheln, lead: nur die wichtigste, rest: alle ausser ihr */
  readonly part = input<'all' | 'lead' | 'rest'>('all');

  protected readonly settled = signal(false);
  /** Neben „Alles aus“ wechselt die Kachel an ihrem Platz, darunter klappt sie auf und zu */
  protected readonly enter = computed(() => (!this.settled() ? 'still' : this.part() === 'lead' ? 'fade-in' : 'grow-in'));
  protected readonly leave = computed(() => (this.part() === 'lead' ? 'still' : 'shrink-out'));

  /** Ein Tipp auf die Kachel springt zum ausfuehrlichen Block */
  protected open(jump: Jump, link = '', auto = '') {
    if (auto) {
      this.ha.call('input_boolean', 'turn_on', auto);
      return;
    }
    if (link) {
      // Schema statt https-Adresse: in der PWA oeffnet sonst zusaetzlich ein eingebettetes Browserfenster, das stehen bleibt
      window.location.href = link;
      return;
    }
    jumpFrom(this.el.nativeElement, jump);
  }

  constructor() {
    const destroy = inject(DestroyRef);
    this.power.start(destroy);
    // Beim Oeffnen der Seite steht alles gleich da, nur was danach kommt oder geht, bewegt sich
    const timer = setTimeout(() => this.settled.set(true), 1000);
    destroy.onDestroy(() => clearTimeout(timer));
  }

  protected readonly strom = computed(() => {
    const w = this.power.watts();
    if (w === null) return null;
    const reading = this.power.reading();
    const now = new Date();
    const today = reading === null ? null : powerUsage([...this.power.days().energy, ...this.power.hours().energy], reading, now).today;
    const bars = reading === null ? [] : hourBars(this.power.hours().energy, reading, now);
    const peak = Math.max(0.1, ...bars.map((b) => b ?? 0));
    return {
      value: w < 1000 ? `${Math.round(w)} W` : `${decimal(w / 1000, 2)} kW`,
      level: `watt-${wattLevel(w)}`,
      today: today === null ? '' : `Heute ${decimal(today, 1)} kWh`,
      bars: bars.map((b, i) => ({ hour: i, level: ((b ?? 0) / peak) * 100, now: i === now.getHours() })),
    };
  });

  private readonly me = inject(MeService);
  private readonly data = inject(DataService);

  private readonly myWork = computed(() => WORKPLACES.find((x) => x.name === this.me.person()?.name));

  /** Gerade bei der Arbeit: eigene Position hoechstens 1 km vom Arbeitsort */
  private readonly atWork = computed(() => {
    const w = this.myWork(); const p = this.me.person();
    const a = p ? this.ha.entity(p.entity)?.attributes : undefined;
    if (!w || typeof a?.['latitude'] !== 'number' || typeof a?.['longitude'] !== 'number') return false;
    const dy = (a['latitude'] - w.latitude) * 111; const dx = (a['longitude'] - w.longitude) * 111 * Math.cos((w.latitude * Math.PI) / 180);
    return Math.hypot(dx, dy) <= 1;
  });

  /** Fahrzeit: werktags morgens 5 bis 10 Uhr zur Arbeit, nachmittags 14 bis 20 Uhr von der Arbeit nach Hause. Nur die eigene, Tippen oeffnet Apple Karten. */
  private readonly commute = computed<{ tile: MachineTile; link: string } | null>(() => {
    const c = COMMUTES.find((x) => x.name === this.me.person()?.name);
    const now = this.data.now(); const h = now.getHours();
    if (now.getDay() === 0 || now.getDay() === 6) return null;
    const morning = h >= 5 && h < 10 && !this.atWork();
    const evening = h >= 14 && h < 20 && this.atWork();
    if (!morning && !evening) return null;
    const home = this.ha.entity('zone.home')?.attributes;
    const dest = morning ? (this.myWork()?.address ?? '') : home ? `${home['latitude']},${home['longitude']}` : '';
    const entity = morning ? c?.entity : (c?.home ?? c?.entity);
    const minutes = entity && this.ha.available(entity) ? Math.round(Number(this.ha.value(entity))) : NaN;
    if (isNaN(minutes) && !dest) return null;
    const route = entity && !isNaN(minutes) ? String(this.ha.entity(entity)?.attributes['route'] ?? '') : '';
    return {
      link: dest ? `maps://?daddr=${encodeURIComponent(dest)}&dirflg=d` : '',
      tile: { id: 'commute', icon: 'car', ring: false, progress: 0, tone: 'blue', active: true, big: isNaN(minutes) ? 'Route' : `${minutes} min`, label: morning ? 'Zur Arbeit' : 'Nach Hause', foot: route ? `Über ${route}` : '' },
    };
  });

  /** Robi als Geraetekachel, solange er unterwegs ist oder einen Fehler meldet */
  private readonly robi = computed<MachineTile | null>(() => {
    const v = this.vacuum;
    if (!v.active() && !v.error()) return null;
    const st = v.state();
    const big = v.error() ? 'Fehler' : v.stationWork() === 'prep' ? 'Mopps' : st === 'cleaning' ? 'Reinigt' : st === 'returning' ? 'Zurück' : st === 'paused' ? 'Pausiert' : 'Unterwegs';
    const room = st === 'cleaning' ? v.position()?.room : '';
    const battery = Math.round(Number(this.ha.value(VACUUM.battery))) || 0;
    return {
      id: 'vacuum', icon: 'robot', ring: false, progress: 0, tone: v.error() ? 'red' : 'blue', active: true,
      big, label: room ? `Robi · ${room}` : 'Robi', foot: v.errorText() || `Akku ${battery} %`,
    };
  });

  /** Raeume, deren Licht der Bewegungsmelder gerade nicht ausschaltet */
  private readonly steady = computed(() =>
    ROOMS.filter((r) => r.autoOff && this.ha.entity(r.autoOff) && !this.ha.isOn(r.autoOff)).map((r) => ({
      entity: r.autoOff as string,
      tile: { id: `steady-${r.id}`, icon: 'bulb', ring: false, progress: 0, tone: 'amber', active: true, big: r.name, label: 'Dauerlicht', foot: steadyFoot(r.steadyUntil ? this.ha.entity(r.steadyUntil) : undefined) } as MachineTile,
    })),
  );

  /** Reihenfolge nach Wichtigkeit: laufende Geraete vor Strom */
  private readonly tiles = computed(() => {
    const laundry: Jump = { view: 'household', target: 'laundry' };
    const machines = [this.laundry.washer(), this.laundry.dryer()].filter((m) => m.active).map((m) => ({ tile: m, jump: laundry }));
    const robi = this.robi();
    const commute = this.commute();
    const list: { tile: MachineTile | null; jump: Jump; link?: string; auto?: string }[] = [...(commute ? [{ tile: commute.tile, jump: { view: 'overview', target: 'weather' } as Jump, link: commute.link }] : []), ...machines, ...(robi ? [{ tile: robi, jump: { view: 'vacuum' } as Jump }] : []),
      ...this.steady().map((d) => ({ tile: d.tile, jump: { view: 'rooms' } as Jump, auto: d.entity }))];
    if (this.strom()) list.push({ tile: null, jump: { view: 'energy' } });
    return list;
  });

  protected readonly shown = computed(() => {
    const all = this.tiles();
    return this.part() === 'lead' ? all.slice(0, 1) : this.part() === 'rest' ? all.slice(1) : all;
  });
}
