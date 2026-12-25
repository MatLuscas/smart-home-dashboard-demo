import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, effect, inject, signal, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { BAND_LOADS, ENERGY, FREE_LOAD_ICONS, FreeLoad, METERED_LOADS, TIMED_LOADS, lamps, loadRooms } from '../../../core/config';
import { HassService } from '../../../core/hass.service';
import { LEARN_MIN } from '../../../core/power.learn';
import { PowerService, carLoadId, lampWatts, runWatts } from '../../../core/power.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { decimal } from '../../../shared/utils/format';
import { afterClose } from '../../../shared/utils/after-close';
import { SoftCloseDirective } from '../../../shared/directives/soft-close.directive';

const watts = (w: number) => (w < 1000 ? `${Math.round(w)} W` : `${decimal(w / 1000, 2)} kW`);
const num = (raw: string) => parseFloat(raw.replace(',', '.'));

/**
 * Strom: was die Erkennung gelernt hat, je Geraet aus sauberen Laeufen und je Lampe aus Schaltvorgaengen. Ein Eintrag
 * zeigt seine Laeufe, breit rechts daneben, schmal in einem Dialog; einzelne lassen sich entfernen oder alles zuruecksetzen.
 * Dazu die freien Profile (Geraete nur nach Hoehe und Dauer), die man hier anlegt, aendert und loescht.
 */
@Component({
  selector: 'wd-power-settings',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [IconComponent, NgTemplateOutlet, SoftCloseDirective],
  templateUrl: './power-settings.component.html',
  styleUrl: './power-settings.component.scss',
})
export class PowerSettingsComponent {
  protected readonly ha = inject(HassService);
  private readonly power = inject(PowerService);
  protected readonly icons = FREE_LOAD_ICONS;
  /** Freies Profil im Dialog: Kopie zum Bearbeiten, `index` null fuer ein neues */
  protected readonly editing = signal<{ index: number | null; load: FreeLoad } | null>(null);
  private readonly profDlg = viewChild<ElementRef<HTMLDialogElement>>('prof');
  protected readonly busy = signal(false);
  /** Gewaehltes Geraet (Verbraucher-ID) oder Lampe (Entitaet) */
  protected readonly sel = signal<string | null>(null);
  /** Breit steht die Liste der Laeufe rechts, schmal oeffnet sie einen Dialog */
  protected readonly wide = signal(true);
  private readonly dlg = viewChild<ElementRef<HTMLDialogElement>>('dlg');

  constructor() {
    const destroy = inject(DestroyRef);
    this.power.start(destroy);
    const mq = window.matchMedia('(min-width: 900px)');
    this.wide.set(mq.matches);
    const onChange = (e: MediaQueryListEvent) => this.wide.set(e.matches);
    mq.addEventListener('change', onChange);
    destroy.onDestroy(() => mq.removeEventListener('change', onChange));
    effect(() => {
      const d = this.dlg()?.nativeElement;
      if (!d) return;
      if (this.sel() && !this.wide() && !d.open) d.showModal();
      if ((!this.sel() || this.wide()) && d.open) d.close();
    });
  }

  protected pick(id: string) {
    this.sel.set(this.sel() === id ? null : id);
    this.look.set(null);
  }

  /** Raeume, deren Lampen aufgeklappt sind; zu Beginn alle zu */
  protected readonly lampsOpen = signal<string[]>([]);
  protected readonly rooms = loadRooms();
  /** Lauf, dessen Vorschau offen ist (Beginn) */
  protected readonly look = signal<number | null>(null);

  protected toggleLamps(room: string) {
    const open = this.lampsOpen();
    this.lampsOpen.set(open.includes(room) ? open.filter((r) => r !== room) : [...open, room]);
  }

  /** Je Raum eine Karte: erst die Geraete, darunter die Lampen zum Aufklappen mit der Zahl gelernter */
  protected readonly groups = computed(() => {
    const devs = this.devices(); const lamps = this.lamps();
    const order = [...this.rooms, ...new Set([...devs, ...lamps].map((x) => x.room).filter((r) => !this.rooms.includes(r)))];
    return order.map((room) => {
      const l = lamps.filter((x) => x.room === room);
      return { room, devices: devs.filter((x) => x.room === room), lamps: l, learned: `${l.filter((x) => x.value !== '–').length} von ${l.length}` };
    }).filter((g) => g.devices.length || g.lamps.length);
  });

  /** Breit ist immer ein Eintrag offen, ohne Wahl das erste Geraet */
  protected readonly shown = computed(() => this.sel() ?? (this.wide() ? this.devices()[0]?.id ?? null : null));

  /** Laeufe oder Schaltvorgaenge des gewaehlten Eintrags, neueste zuerst */
  protected readonly detail = computed(() => {
    const id = this.shown();
    if (!id) return null;
    const learned = this.power.learned();
    const day = (t: number) => new Date(t).toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'numeric' });
    const time = (t: number) => new Date(t).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    const dev = this.devices().find((d) => d.id === id);
    if (dev) {
      const xs = [...(learned.loads[id] ?? [])].reverse();
      const open = this.power.candidates(id).reverse().map((x) => ({
        from: x.from, to: x.to, when: `${day(x.from)} ${time(x.from)}–${time(x.to)}`, detail: `${decimal(x.kwh, 2)} kWh`,
      }));
      return {
        id, name: dev.name, icon: dev.icon, value: dev.value, sub: dev.detail, open,
        rows: xs.map((x) => ({
          at: x.at, when: `${day(x.at)} ${time(x.at)}–${time(x.at + x.min * 60_000)}`, value: watts(x.w), detail: `${decimal(x.min, 0)} min · ${decimal(x.kwh, 2)} kWh`,
        })),
      };
    }
    const lamp = this.lamps().find((l) => l.id === id);
    if (!lamp) return null;
    const xs = [...(learned.lamps[id] ?? [])].reverse();
    return {
      id, name: lamp.name, icon: lamp.icon, value: lamp.value, sub: `${lamp.room} · ${lamp.detail}`, open: [],
      rows: xs.map((x) => ({ at: x.at, when: `${day(x.at)} ${time(x.at)}`, value: watts(x.w), detail: x.b < 0.99 ? `${Math.round(x.b * 100)} %` : '' })),
    };
  });

  protected async drop(id: string, at: number) {
    this.busy.set(true);
    try {
      await this.power.forgetSample(id, at);
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  /**
   * Vorschau eines Laufs vor dem Uebernehmen: Kurve der Leistung, als Flaeche was als Verbrauch des Laufs zaehlt (alles
   * ueber dem Stand davor, bis zum Ende), als Linie die Hoehe, die gelernt wird, dazu die Werte, die gespeichert wuerden
   */
  protected readonly lookAt = computed(() => {
    const id = this.shown(); const from = this.look();
    if (!id || from === null) return null;
    const run = this.power.candidates(id).find((x) => x.from === from);
    const p = run ? this.power.preview(id, run.from, run.to) : null;
    if (!p || p.points.length < 2) return null;
    const W = 300; const H = 70; const span = p.to - p.from;
    const top = Math.max(500, ...p.points.map((x) => x.w)) * 1.05;
    const px = (t: number) => ((Math.max(p.from, t) - p.from) / span) * W;
    const py = (w: number) => H - (w / top) * H;
    const step = (pts: { t: number; w: number }[]) => pts.flatMap((x, i) => [x, ...(pts[i + 1] ? [{ t: pts[i + 1].t, w: x.w }] : [])]);
    const all = step(p.points);
    const path = all.map((x, i) => `${i ? 'L' : 'M'}${px(x.t).toFixed(1)} ${py(x.w).toFixed(1)}`).join('');
    // Was als Verbrauch des Laufs zaehlt: von Start bis Ende alles ueber dem Stand davor
    const inRun = step(p.points.filter((x) => x.t >= p.runFrom && x.t <= p.runTo));
    const floor = py(p.local).toFixed(1);
    const area = inRun.length
      ? `M${px(p.runFrom).toFixed(1)} ${floor}${inRun.map((x) => `L${px(Math.max(x.t, p.runFrom)).toFixed(1)} ${py(Math.max(x.w, p.local)).toFixed(1)}`).join('')}L${px(p.runTo).toFixed(1)} ${floor}Z`
      : '';
    return {
      W, H, path, area, from, levelY: (py(p.level) / H) * 100, localY: (py(p.local) / H) * 100,
      values: `${watts(p.sample.w)} · ${decimal(p.sample.min, 0)} min · ${decimal(p.sample.kwh, 2)} kWh`,
      to: p.runTo,
    };
  });

  protected async adopt(id: string, from: number, to: number) {
    this.busy.set(true);
    try {
      await this.power.adopt(id, from, to);
      this.look.set(null);
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected closeOnBackdrop(e: MouseEvent) {
    if (e.target === this.dlg()?.nativeElement) this.sel.set(null);
  }

  private count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

  /** Geraete mit fester Regel oder freiem Profil; Autos und Lampen kommen aus der Erkennung */
  protected readonly devices = computed(() => {
    const learned = this.power.learned().loads;
    const fixed: Record<string, string> = Object.fromEntries([
      ...TIMED_LOADS.map((l) => [l.id, `Bis ${watts(l.maxW)}`]),
      ...METERED_LOADS.map((l) => [l.id, 'Steckdose']),
      ...BAND_LOADS.map((l) => [l.id, `${watts(l.minW)}–${watts(l.maxW)}`]),
      ...this.power.freeLoads().map((f) => [`frei_${f.id}`, watts(f.w)]),
      ...ENERGY.cars.filter((c) => c.chargeW).map((c) => [carLoadId(c.name), watts(c.chargeW!)]),
    ]);
    return this.power.known.filter((k) => !k.group).map((k) => {
      const samples = learned[k.id] ?? [];
      const w = runWatts(samples);
      const min = samples.length ? [...samples].map((x) => x.min).sort((a, b) => a - b)[samples.length >> 1] : null;
      return {
        id: k.id, name: k.name, icon: k.icon, n: samples.length, room: k.room ?? 'Wohnung',
        value: w !== null ? `≈ ${watts(w)}` : fixed[k.id] ?? '–',
        detail: w !== null ? `${this.count(samples.length, 'Lauf', 'Läufe')}${min ? ` · ≈ ${decimal(min, 0)} min` : ''}` : `${samples.length} von ${LEARN_MIN} Läufen`,
      };
    });
  });

  protected readonly lamps = computed(() => {
    const learned = this.power.learned().lamps;
    return lamps().map((l) => {
      const samples = learned[l.entity] ?? [];
      const w = lampWatts(samples);
      return {
        id: l.entity, room: l.room, icon: l.kind === 'cover' ? 'blinds' : 'bulb', n: samples.length,
        name: String(this.ha.entity(l.entity)?.attributes['friendly_name'] ?? l.entity),
        value: w !== null ? watts(w) : '–',
        detail: w !== null ? this.count(samples.length, 'Schaltvorgang', 'Schaltvorgänge') : `${samples.length} von ${LEARN_MIN} Schaltvorgängen`,
      };
    });
  });

  protected readonly free = computed(() => this.power.freeLoads().map((f) => ({
    ...f, detail: `${f.room ?? '–'} · ${watts(f.w)} · ${this.fmt(f.minMinutes)}–${this.fmt(f.maxMinutes)} min`,
  })));

  protected async forget(id: string) {
    this.busy.set(true);
    try {
      await this.power.forget(id);
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected openProfile(index: number | null) {
    const list = this.power.freeLoads();
    const load = index === null
      ? { id: `p${Date.now().toString(36)}`, name: '', icon: 'bolt', w: 1000, minMinutes: 2, maxMinutes: 10, room: 'Küche' }
      : { ...list[index] };
    this.editing.set({ index, load });
    this.profDlg()?.nativeElement.showModal();
  }

  protected edit(key: keyof FreeLoad, raw: string) {
    const e = this.editing();
    if (!e) return;
    const v = key === 'name' || key === 'icon' || key === 'room' ? raw.trim() : num(raw);
    if (typeof v === 'number' && (isNaN(v) || v <= 0)) return;
    this.editing.set({ ...e, load: { ...e.load, [key]: v } });
  }

  protected nextIcon() {
    const cur = this.editing()?.load.icon ?? 'bolt';
    this.edit('icon', this.icons[(this.icons.indexOf(cur) + 1) % this.icons.length]);
  }

  private async store(list: FreeLoad[]) {
    this.busy.set(true);
    try {
      await this.power.saveFreeLoads(list);
      this.profDlg()?.nativeElement.close();
    } catch (e) {
      this.ha.fail(e);
    } finally {
      this.busy.set(false);
    }
  }

  protected saveProfile() {
    const e = this.editing();
    if (!e || !e.load.name) return;
    const load = { ...e.load, maxMinutes: Math.max(e.load.maxMinutes, e.load.minMinutes) };
    const list = [...this.power.freeLoads()];
    if (e.index === null) list.push(load); else list[e.index] = load;
    return this.store(list);
  }

  protected deleteProfile() {
    const e = this.editing();
    if (!e || e.index === null) return;
    return this.store(this.power.freeLoads().filter((_, i) => i !== e.index));
  }

  protected profileClosed() {
    afterClose(this.profDlg()?.nativeElement, () => this.editing.set(null));
  }

  protected closeProfile(e: MouseEvent) {
    if (e.target === this.profDlg()?.nativeElement) this.profDlg()?.nativeElement.close();
  }

  protected val(e: Event) {
    return (e.target as HTMLInputElement | HTMLSelectElement).value;
  }

  protected fmt(v: number) {
    return decimal(v, v % 1 ? 1 : 0);
  }
}
