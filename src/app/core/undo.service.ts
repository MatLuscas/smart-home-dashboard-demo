import { Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { ALL_OFF_BEFORE, BALCONY_LIGHTS, LAMPS, LIGHT_ADAPTIVE, ROOMS } from './config';
import { HassService } from './hass.service';
import { Before, before, pack, restoreCalls, switchedSince, touchedAfter, unpack } from './undo.calc';

interface Step { at: number; list: Before[] }

/** Aelter lohnt nicht mehr: dann ist es ein neuer Abend, kein Versehen */
const KEEP_MS = 30 * 60_000;
/** So lange lassen sich die Lichter nach "Alles aus" am Knopf wieder einschalten, ein Ring zeigt den Rest */
const ALL_OFF_MS = 5 * 60_000;
/** Was so kurz hintereinander kommt, war ein Tipp: Alles aus beendet auch das Dauerlicht */
const SAME_TAP_MS = 60;
/** Der Knopf "Alles aus" wird zum Einschalten: ein Doppeltipp soll nicht gleich alles wieder einschalten */
const SETTLE_MS = 900;

/** Bis dahin sollte der Helfer in HA den neuen Stand gemeldet haben */
const ECHO_MS = 3000;

/**
 * Nimmt zurueck, was das Dashboard am Licht geschaltet hat: an oder aus, Helligkeit, Farbe und Dauerlicht, Schritt fuer Schritt.
 * Was vor "Alles aus" brannte, liegt in HA (ALL_OFF_BEFORE): "Wieder einschalten" steht auf allen Geraeten und endet auf allen.
 */
@Injectable({ providedIn: 'root' })
export class UndoService {
  private readonly ha = inject(HassService);
  private steps: Step[] = [];
  private restoring = false;
  /** Lampen und Dauerlicht-Schalter in fester Reihenfolge, der Text im Helfer zaehlt sie durch. Mit `ready` sind auch die aus der privaten Konfiguration dabei */
  private readonly order = computed(() => (this.ha.ready() ? [...new Set([...ROOMS.flatMap((r) => [...r.members, ...(r.extras ?? []), ...(r.autoOff ? [r.autoOff] : [])]), ...LAMPS.map((l) => l.entity)])] : []));
  /** Hier gerade geschrieben, bis HA es meldet */
  private readonly written = signal<string | null>(null);
  private readonly saved = computed(() => this.written() ?? this.ha.states()[ALL_OFF_BEFORE]?.state ?? '');
  private readonly allOffStep = computed<Step | null>(() => unpack(this.saved(), this.order(), (id) => ROOMS.find((r) => r.autoOff === id)?.steadyUntil));
  readonly settled = signal(true);
  private readonly clock = signal(Date.now());
  /** Wie viel Zeit zum Wieder-Einschalten noch bleibt, 100 bis 0 */
  readonly left = computed(() => {
    const step = this.allOffStep();
    return step ? Math.min(100, Math.max(0, 100 - ((this.clock() - step.at) / ALL_OFF_MS) * 100)) : 0;
  });
  /** Nach "Alles aus", hier oder an einem anderen Geraet: die Lichter lassen sich wieder einschalten */
  readonly allOff = computed(() => this.left() > 0);

  constructor() {
    this.ha.beforeSwitch = (ids) => this.record(ids);
    effect((clean) => {
      if (!this.allOffStep()) return;
      this.clock.set(Date.now());
      // Nach der Uhr statt mitgezaehlt: im Hintergrund steht der Zeitgeber still
      const ticker = setInterval(() => {
        this.clock.set(Date.now());
        if (!this.allOff()) clearInterval(ticker);
      }, 1000);
      clean(() => clearInterval(ticker));
    });
    // Auch was am anderen Geraet oder am Taster geschaltet wird, beendet das Angebot
    const motion = new Set(ROOMS.filter((r) => r.autoOff).flatMap((r) => [...r.members, ...(r.extras ?? [])]));
    let known = '';
    let seen: Record<string, string> = {};
    effect(() => {
      const states = this.ha.states();
      const now = this.order().map((id) => states[id]);
      const saved = this.saved();
      const step = this.allOffStep();
      if (step && untracked(this.allOff) && (saved === known ? switchedSince(seen, now, motion) : touchedAfter(step.at, now, motion))) this.save('');
      known = saved;
      seen = Object.fromEntries(now.flatMap((e) => (e ? [[e.entity_id, e.state]] : [])));
    });
    effect(() => {
      const written = this.written();
      if (written !== null && this.ha.states()[ALL_OFF_BEFORE]?.state === written) this.written.set(null);
    });
  }

  private save(text: string) {
    if (untracked(this.saved) === text) return;
    this.written.set(text);
    // Ohne den Helfer gilt es nur hier
    if (!untracked(this.ha.states)[ALL_OFF_BEFORE]) return;
    setTimeout(() => { if (this.written() === text) this.written.set(null); }, ECHO_MS);
    this.ha.call('input_text', 'set_value', ALL_OFF_BEFORE, { value: text }).catch(() => undefined);
  }

  private record(ids: string[]) {
    if (this.restoring) return;
    const known = new Set([...ROOMS.flatMap((r) => [...r.members, ...(r.extras ?? []), ...(r.autoOff ? [r.autoOff] : [])]), ...LAMPS.map((l) => l.entity), BALCONY_LIGHTS]);
    const all = ids.flatMap((id) => ROOMS.find((r) => r.toggle === id)?.members
      ?? (id.startsWith('scene.') ? ((this.ha.entity(id)?.attributes['entity_id'] as string[] | undefined) ?? []) : [id]));
    const adaptive = this.ha.value(LIGHT_ADAPTIVE).split(',').map((x) => x.trim());
    const list = [...new Set(all)].filter((id) => known.has(id)).flatMap((id) => {
      const b = before(this.ha.entity(id), adaptive.includes(id));
      if (!b) return [];
      const until = ROOMS.find((r) => r.autoOff === id)?.steadyUntil;
      const timestamp = until ? Number(this.ha.entity(until)?.attributes['timestamp']) : NaN;
      return [until && !isNaN(timestamp) ? { ...b, until: { entity: until, timestamp } } : b];
    });
    if (!list.length) return;
    // Etwas anderes geschaltet: "Wieder einschalten" gilt nicht mehr. Bei "Alles aus" setzt markAllOff es gleich danach neu
    this.save('');
    const now = Date.now();
    const last = this.steps.at(-1);
    if (last && now - last.at < SAME_TAP_MS) last.list.push(...list.filter((b) => !last.list.some((x) => x.id === b.id)));
    else this.steps = [...this.steps.filter((s) => now - s.at < KEEP_MS), { at: now, list }].slice(-20);
  }

  /** Das zuletzt Geschaltete war "Alles aus" */
  markAllOff() {
    const step = this.steps.at(-1);
    if (!step) return;
    this.settled.set(false);
    setTimeout(() => this.settled.set(true), SETTLE_MS);
    this.save(pack(step.at, step.list, this.order()));
  }

  restoreAllOff() {
    const step = this.allOffStep();
    if (step && this.settled()) this.restore(step);
  }

  /** Cmd oder Strg Z: der letzte Schritt */
  back() {
    const step = this.steps.filter((s) => Date.now() - s.at < KEEP_MS).at(-1);
    if (step) this.restore(step);
    return !!step;
  }

  private restore(step: Step) {
    this.steps = this.steps.filter((s) => s.at !== step.at);
    // Auch bei Cmd Z: sind die Lichter wieder an, gibt es nichts mehr anzubieten
    this.save('');
    this.restoring = true;
    try {
      // Was aus war und noch aus ist, braucht keinen Befehl
      const list = step.list.filter((b) => b.on || this.ha.value(b.id) !== 'off');
      for (const c of restoreCalls(list, (id) => this.ha.adaptiveKelvin(id), Date.now())) {
        // Einen Fehler meldet HassService selbst
        this.ha.call(c.domain, c.service, c.ids, c.data).catch(() => undefined);
      }
    } finally {
      this.restoring = false;
    }
  }
}
