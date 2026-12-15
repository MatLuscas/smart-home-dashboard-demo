import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, ViewEncapsulation, computed, inject, signal, input, output, viewChild } from '@angular/core';
import { environment } from '../../../../environments/environment';
import { BALCONY, BALCONY_LIGHTS, BALCONY_SHOWN, BATTERY_LOW, BATTERY_SPOTS, CEILING_LAMPS, COVER, FLOORPLAN, LAMPS, LOCK, MAP_SENSORS, TV, VACUUM, XMAS, adventCandles } from '../../../core/config';
import { DataService } from '../../../core/data.service';
import { HassService } from '../../../core/hass.service';
import { VacuumService } from '../../../core/vacuum.service';
import { DeviceDialogComponent } from '../device-dialog/device-dialog.component';
import { IconComponent } from '../icon/icon.component';
import { TvRemoteComponent } from '../tv-remote/tv-remote.component';
import { tvOn } from '../tv-remote/tv-remote.calc';
import { RingComponent } from '../ring/ring.component';
import { inPolygon } from '../../utils/geometry';
import { lampColor } from '../../utils/lamp-color';

/** Grundriss mit schaltbaren Lampen. Querformat fuer breite Bildschirme (Norden rechts), hochkant fuers Handy. */
@Component({
  selector: 'wd-floorplan',
  encapsulation: ViewEncapsulation.ShadowDom,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DeviceDialogComponent, IconComponent, RingComponent, TvRemoteComponent],
  templateUrl: './floorplan.component.html',
  styleUrl: './floorplan.component.scss',
})
export class FloorplanComponent {
  readonly landscape = input(false);
  /** Robi-Ansicht: statt Lampen die Raeume aus der Robo-Karte zum Antippen */
  readonly vacuumMode = input(false);
  /** Nur die Batterien der Geraete an ihrem Platz, als Ring mit Ladestand; Lampen und Robi entfallen */
  readonly batteries = input(false);
  /** Hervorgehobene Batterie (ID des Sensors), mit Namen am Ring */
  readonly selectedBattery = input<string | null>(null);
  readonly pickBattery = output<string>();
  protected readonly ha = inject(HassService);
  private readonly data = inject(DataService);
  private readonly host = inject(ElementRef<HTMLElement>);

  /** Mit Balkon eine eigene Datei mit hoeherer Zeichenflaeche: der Balkon liegt bei y < 0 */
  protected readonly balcony = computed(() => this.ha.isOn(BALCONY_SHOWN));
  private readonly frame = computed(() => (this.balcony() ? FLOORPLAN.balcony : { offsetY: 0, height: FLOORPLAN.height }));
  private readonly file = (name: string) =>
    (this.landscape() ? FLOORPLAN.landscape : FLOORPLAN.portrait).replace(/floorplan(_quer)?\.svg/, `${name}${this.balcony() ? '_balkon' : ''}$1.svg`);
  protected readonly image = computed(() => this.file('floorplan'));

  /** Einstellung Weihnachtsdeko: Ebene mit Adventskranz (so viele Kerzen an, wie Advent ist), Sternen und Deko ueber dem Grundriss */
  private readonly today = signal(new Date());
  protected readonly christmas = computed(() =>
    this.ha.isOn(XMAS) ? this.file(`weihnachten_${adventCandles(this.today()) ?? 0}`) : undefined);

  constructor() {
    // Neuer Tag, vielleicht neuer Advent: einmal die Stunde reicht
    const timer = setInterval(() => this.today.set(new Date()), 3_600_000);
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  private pos(x: number, y: number) {
    const { offsetX, width } = FLOORPLAN;
    const { offsetY, height } = this.frame();
    return this.landscape()
      ? { left: `${((height + offsetY - y) / height) * 100}%`, top: `${((x - offsetX) / width) * 100}%` }
      : { left: `${((x - offsetX) / width) * 100}%`, top: `${((y - offsetY) / height) * 100}%` };
  }

  /** Die Lichterkette am Balkon steht nur da, wenn der Balkon gezeigt wird */
  private readonly shownLamps = computed(() => LAMPS.filter((l) => l.entity !== BALCONY_LIGHTS || this.balcony()));
  protected readonly lamps = computed(() =>
    this.shownLamps().map((l) => ({ ...l, icon: l.icon ?? 'bulb', on: this.ha.isOn(l.entity), color: lampColor(this.ha.entity(l.entity)?.attributes), available: this.ha.available(l.entity), ...this.pos(l.x, l.y),
      dimmable: l.entity.startsWith('light.') && (this.ha.entity(l.entity)?.attributes['supported_color_modes'] ?? []).some((m: string) => m !== 'onoff') })),
  );

  protected readonly vacuum = inject(VacuumService);
  protected readonly robot = computed(() => {
    const p = this.vacuum.position();
    if (!p) return undefined;
    const v = this.vacuum;
    const what = v.error() ? `: ${v.errorText()}` : v.active() ? 'unterwegs' : 'an der Station';
    return { ...this.pos(p.x, p.y), active: v.active(), error: v.error(), label: `Robi${v.error() ? '' : ' '}${what}${p.room ? ' · ' + p.room : ''}` };
  });

  protected readonly viewBox = computed(() =>
    this.landscape() ? `0 0 ${this.frame().height} ${FLOORPLAN.width}` : `0 0 ${FLOORPLAN.width} ${this.frame().height}`);

  private readonly toImage = computed(() => {
    const { offsetX } = FLOORPLAN;
    const { offsetY, height } = this.frame();
    const landscape = this.landscape();
    return ([x, y]: [number, number]) => (landscape ? `${(height + offsetY - y).toFixed(1)},${(x - offsetX).toFixed(1)}` : `${(x - offsetX).toFixed(1)},${(y - offsetY).toFixed(1)}`);
  });
  /** Raeume zum Antippen: eigene Zimmerumrisse (passen zur Zeichnung), verknuepft mit den room_ids des Roboters */
  protected readonly zones = computed(() => {
    const sel = this.vacuum.selected();
    const job = this.vacuum.jobRooms();
    const here = this.vacuum.position();
    const img = this.toImage();
    return VACUUM.rooms.map((r) => {
      const cx = r.area.reduce((a, p) => a + p[0], 0) / r.area.length;
      const cy = r.area.reduce((a, p) => a + p[1], 0) / r.area.length;
      return {
        id: r.id, name: r.label, selected: sel.has(r.id), job: job.has(r.id), here: !here?.docked && here?.room === r.name,
        points: r.area.map(img).join(' '), ...this.pos(cx, cy),
      };
    });
  });

  protected readonly trace = computed(() => {
    const img = this.toImage();
    return this.vacuum.path().map((s) => ({ dry: s.dry, points: s.points.map(img).join(' ') }));
  });
  protected readonly noGo = computed(() => this.vacuum.zones().map((z) => ({ id: z.id, points: z.points.map(this.toImage()).join(' ') })));


  /** Zur Robi-Ansicht wechseln (faengt panel.component ab). */
  protected openRooms() {
    this.host.nativeElement.dispatchEvent(new CustomEvent('wd-navigate', { detail: 'vacuum', bubbles: true, composed: true }));
  }

  /** Rollladen: eigenes Bedienfeld (der HA-Detaildialog fehlt auf der eigenen Seite) */
  protected readonly coverOpen = signal(false);
  protected readonly cover = computed(() => {
    const e = this.ha.entity(COVER.entity);
    const position = e?.attributes['current_position'] as number | undefined;
    const st = e?.state ?? 'unavailable';
    const text = st === 'opening' ? 'Fährt hoch …' : st === 'closing' ? 'Fährt runter …'
      : position !== undefined ? (position >= 99 ? 'Offen' : position <= 1 ? 'Zu' : `${position} % offen`)
      : st === 'open' ? 'Offen' : st === 'closed' ? 'Zu' : 'Nicht erreichbar';
    return { ...COVER, ...this.pos(COVER.x, COVER.y), position, text };
  });
  protected coverCall(service: string) {
    this.ha.call('cover', service, COVER.entity);
  }
  protected coverTo(pct: string) {
    this.ha.call('cover', 'set_cover_position', COVER.entity, { position: Number(pct) });
  }

  protected readonly remote = viewChild.required(TvRemoteComponent);
  /** Fernseher: ein Tipp oeffnet die Fernbedienung */
  protected readonly tv = computed(() => {
    if (!this.ha.entity(TV.media)) return undefined;
    const on = tvOn(this.ha.value(TV.media));
    return { on, ...this.pos(TV.x, TV.y), label: `${TV.name} ${on ? 'an' : 'aus'}, Fernbedienung öffnen` };
  });

  /** Haustuer (Nuki): Abschliessen mit einem Tippen, Aufschliessen erst nach einem zweiten Tippen innerhalb von 4 s */
  protected readonly armed = signal(false);
  private armTimer?: ReturnType<typeof setTimeout>;
  protected readonly lock = computed(() => {
    const st = this.ha.value(LOCK.entity);
    if (st === 'unavailable') return undefined;
    const text: Record<string, string> = {
      locked: 'abgeschlossen', unlocked: 'aufgeschlossen', open: 'offen', locking: 'schließt ab …', unlocking: 'schließt auf …',
      opening: 'öffnet …', jammed: 'blockiert',
    };
    const locked = st === 'locked';
    return { locked, busy: ['locking', 'unlocking', 'opening'].includes(st), ...this.pos(LOCK.x, LOCK.y),
      label: `${LOCK.name}: ${text[st] ?? st}${locked ? ' (zweimal tippen zum Aufschließen)' : ' (tippen zum Abschließen)'}` };
  });

  protected lockTap(locked: boolean) {
    if (!locked) { this.ha.call('lock', 'lock', LOCK.entity); return; }
    if (!this.armed()) {
      this.armed.set(true);
      clearTimeout(this.armTimer);
      this.armTimer = setTimeout(() => this.armed.set(false), 4000);
      return;
    }
    this.armed.set(false);
    this.ha.call('lock', 'unlock', LOCK.entity);
  }

  protected readonly batterySpots = computed(() => {
    const levels = new Map(this.data.batteries().map((b) => [b.id, b]));
    return BATTERY_SPOTS.flatMap((s) => {
      const b = levels.get(s.battery);
      if (!b) return [];
      const low = b.level === null || b.level < BATTERY_LOW;
      return [{ id: s.battery, name: b.name, icon: s.icon, level: b.level ?? 0, label: b.level === null ? 'kein Signal' : `${b.level} Prozent`, low, ...this.pos(s.x, s.y) }];
    });
  });

  /** Deckenlampen ohne HA: ihr Sensor (aus dem Stromverlauf erkannt) sagt, ob sie an sind */
  private readonly ceilingOn = computed(() => CEILING_LAMPS.filter((l) => this.ha.isOn(l.entity)));

  /** Fenster und Balkontuer zum Antippen, nur in der Demo: echte Kontakte melden sich selbst */
  protected readonly windows = computed(() =>
    environment.demo
      ? MAP_SENSORS.filter((s) => s.kind === 'open' && s.entity !== 'binary_sensor.wohnungstur').map((s) => {
          const open = this.ha.isOn(s.entity);
          return { entity: s.entity, icon: s.icon ?? 'door', open, label: `${s.label} ${open ? 'schließen' : 'öffnen'}`, ...this.pos(s.x, s.y) };
        })
      : [],
  );

  /** Ausgeloeste Melder, dazu die erkannten Deckenlampen als Punkt in ihrem Raum */
  protected readonly activeSensors = computed(() => [
    ...MAP_SENSORS.filter((s) => this.ha.isOn(s.entity) && !this.windows().some((w) => w.entity === s.entity)).map((s) => ({ ...s, ...this.pos(s.x, s.y) })),
    ...this.ceilingOn().map((l) => ({ entity: l.entity, label: `${l.name} an`, kind: 'motion' as const, icon: 'ceiling', ...this.pos(l.x, l.y) })),
  ]);

  /** Licht strahlt von der Lampe aus und endet an den Waenden ihres Raums */
  protected readonly pools = computed(() =>
    [...this.shownLamps().filter((l) => this.ha.isOn(l.entity)), ...this.ceilingOn().filter((l) => l.glow).map((l) => ({ ...l, icon: 'ceiling' }))].flatMap((l, i) => {
      const area = this.lampRoom(l.x, l.y);
      if (!area) return [];
      const [cx, cy] = this.toImage()([l.x, l.y]).split(',');
      // Gedimmt strahlt die Lampe schwaecher und weniger weit; Steckdosen und Schalter kennen keine Helligkeit und zaehlen voll
      const brightness = this.ha.entity(l.entity)?.attributes['brightness'];
      const level = typeof brightness === 'number' ? brightness / 255 : 1;
      const full = l.icon === 'ceiling' ? 400 : l.icon === 'stringLights' ? 220 : 300;
      const r = Math.round(full * (0.55 + 0.45 * level));
      return [{ id: `wd-pool-${i}`, glow: `wd-glow-${i}`, color: lampColor(this.ha.entity(l.entity)?.attributes), cx, cy, r, level, opacity: (0.35 + 0.65 * level).toFixed(2), room: area.map(this.toImage()).join(' ') }];
    }),
  );

  /** Dazu ein leichter Ton im ganzen Raum: man sieht auf einen Blick, wo Licht an ist */
  protected readonly roomTints = computed(() => {
    // Der Raum nimmt die Farbe seiner hellsten Lampe an
    const brightest = new Map<string, { level: number; color: string | null }>();
    for (const p of this.pools()) if (p.level >= (brightest.get(p.room)?.level ?? 0)) brightest.set(p.room, p);
    return [...brightest].map(([room, p]) => ({ room, color: p.color, opacity: (0.08 + 0.14 * p.level).toFixed(2) }));
  });

  /** Lampen stehen oft an der Wand, also auf der Raumgrenze: dann zaehlt der Raum direkt daneben */
  private lampRoom(x: number, y: number) {
    const offsets = [[0, 0], [24, 0], [-24, 0], [0, 24], [0, -24], [48, 0], [-48, 0], [0, 48], [0, -48]];
    for (const [dx, dy] of offsets) {
      const room = VACUUM.rooms.find((r) => inPolygon(x + dx, y + dy, r.area));
      if (room) return room.area;
    }
    return inPolygon(x, y + 8, BALCONY) ? BALCONY : undefined;
  }

  /** Lampen-Dialog mit Helligkeit, Weiss, Farbe und Adaptiv: lange auf eine Lampe druecken */
  private readonly device = viewChild.required(DeviceDialogComponent);
  private pressTimer?: ReturnType<typeof setTimeout>;
  private longPressed = false;

  protected pressStart(entity: string) {
    this.longPressed = false;
    clearTimeout(this.pressTimer);
    this.pressTimer = setTimeout(() => { this.longPressed = true; this.device().open(entity); }, 500);
  }

  protected pressEnd() {
    clearTimeout(this.pressTimer);
  }

  /** Nach einem langen Druck folgt noch ein Klick, der die Lampe nicht schalten darf */
  protected lampTap(entity: string) {
    if (this.longPressed) { this.longPressed = false; return; }
    this.ha.toggle(entity);
  }

  protected lampMenu(ev: Event, entity: string) {
    ev.preventDefault();
    this.device().open(entity);
  }

}
