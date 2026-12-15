import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { VACUUM } from './config';
import { HassService } from './hass.service';
import { TraceSegment, VacuumZone, inFlatPolygon, readTrace, readZones, toPlan } from './vacuum-map';

export interface VacuumPosition {
  /** Grundriss-Koordinaten (hochkant, wie LAMPS) */
  x: number;
  y: number;
  room: string;
  docked: boolean;
}

/** Fehlercodes des JONR P20 Pro laut hass-xiaomi-miot#2961 (aus dem Mi-Home-Plugin ausgelesen) */
const ERROR_TEXT: Record<string, string> = {
  '4001': 'Staubbehälter fehlt', '4003': 'Hauptbürste verheddert', '4004': 'Seitenbürste verheddert',
  '4005': 'Antriebsrad blockiert', '4006': 'Absturzsensor verschmutzt', '4007': 'Lasersensor verdeckt',
  '4008': 'Lasersensor blockiert', '4009': 'Antriebsrad rutscht durch', '4011': 'Laserabdeckung klemmt',
  '4012': 'steckt fest', '4013': 'Stoßsensor klemmt', '4014': 'angehoben', '4016': 'steht schief',
  '4017': 'Start in Sperrzone nicht möglich', '4018': 'Start auf Teppich nicht möglich',
  '4020': 'Mopphalter verheddert', '4021': 'Mopphalter fehlt',
  '4501': 'Staubbeutel fehlt', '4502': 'Frischwasser fehlt oder Tank nicht eingesetzt', '4503': 'Schmutzwasser voll oder Tank fehlt',
  '4506': 'Wischpad-Fach voll oder fehlt', '4507': 'Wischpad-Fach voll oder fehlt',
  '4901': 'Wasser nachfüllen fehlgeschlagen', '4902': 'Abpumpen fehlgeschlagen', '4903': 'Reinigungsmittel leer',
};

/** v2: Stuecke mit gewischt/nur gesaugt statt einer durchgehenden Linie */
const TRACE_KEY = 'wd_vacuum_trace_v2';

/** Wartungshinweis -> Verschleissteil in robotic_vacuum.consumables (zurueckgesetzt = Hinweis erledigt) */
const CONSUMABLE: [RegExp, string][] = [
  [/seitenbürste/i, 'sideBrush'], [/bürste/i, 'rollBrush'], [/filter/i, 'filter'], [/beutel/i, 'dustbag'],
  [/reinigungswanne|wanne/i, 'mopCleaningTrough'], [/mopp|wischpad/i, 'mop'], [/sensor/i, 'engineSensor'],
];

/** Rohstatus des Roboters (sensor ..._status, kommt bis zu 15 s vor dem vacuum-Zustand) auf die HA-Zustaende abgebildet */
const LIVE_STATE: Record<string, string> = {
  sweeping: 'cleaning', mopping: 'cleaning', 'sweeping and mopping': 'cleaning', relocation: 'cleaning', busy: 'cleaning',
  'building map': 'cleaning', paused: 'paused', 'go charging': 'returning', gowash: 'returning', godust: 'returning',
  charging: 'docked', charged: 'docked', idle: 'idle', sleeping: 'idle', error: 'error',
};

/** clean_type_status-17-9: Auftrag pausiert (Full, QMAP, Area, Zone, Carpet, Spot Pause) */
const PAUSED_TYPES = [3, 6, 9, 12, 15, 18];
/** clean_type_status-17-9: kein Auftrag offen (None, Idle) */
const NO_JOB_TYPES = [0, 1];

export type VacuumAction = 'start' | 'resume' | 'pause' | 'stop' | 'dock';
/** Ein Knopf zeigt "laedt", bis der Roboter einen dieser Zustaende meldet (oder nach 60 s, Pause 15 s) */
const ACTION_TARGET: Record<VacuumAction, string[]> = {
  start: ['cleaning'], resume: ['cleaning', 'returning'], pause: ['paused', 'idle'], stop: ['idle', 'docked', 'returning'], dock: ['returning', 'docked'],
};

interface Polygon { id: number; data: number[] }
interface Area { name: string; room_id: number }

/**
 * Position des Saugroboters: liest die Kartendatei aus der Xiaomi-Cloud (signierter Link ueber xiaomi_miot),
 * bestimmt den Raum per Punkt-in-Polygon und rechnet auf den Grundriss um.
 * Waehrend er faehrt alle 15 s, sonst alle 10 min.
 */
@Injectable({ providedIn: 'root' })
export class VacuumService {
  private readonly ha = inject(HassService);
  readonly position = signal<VacuumPosition | undefined>(undefined);
  /** Gereinigte Stuecke der aktuellen bzw. letzten Reinigung (Grundriss-Koordinaten), ohne reine Fahrten */
  readonly path = signal<TraceSegment[]>([]);
  readonly zones = signal<VacuumZone[]>([]);
  readonly showPath = signal(true);
  /** Fuer die naechste Raumreinigung ausgewaehlte room_ids (Karte und Liste teilen sich die Auswahl) */
  readonly selected = signal(new Set<number>());

  /** Zustand wie vacuum.* (cleaning, paused, returning, docked, idle, error), aber aus dem schnelleren Rohstatus */
  readonly state = computed(() => {
    const vac = this.ha.value(VACUUM.entity);
    if (vac === 'unavailable') return vac;
    // Station arbeitet: vor einem laufenden Auftrag (Mopps nass machen) zaehlt das schon als Reinigung, sonst als angedockt
    if (this.stationWork() === 'prep') return 'cleaning';
    if (this.stationWork() === 'after' || this.stationWork() === 'dry') return 'docked';
    const live = LIVE_STATE[this.ha.value(VACUUM.status).toLowerCase()] ?? vac;
    // Nach 10 min Pause schlaeft er ein und meldet sleeping, der Auftrag bleibt aber offen und laesst sich fortsetzen
    return live === 'idle' && PAUSED_TYPES.includes(this.jobType()) ? 'paused' : live;
  });
  private readonly jobType = computed(() => Number(this.ha.entity(VACUUM.entity)?.attributes['clean_type_status-17-9']));
  /** Pausieren geht nur mit offenem Auftrag: ist er beendet und Robi faehrt nur noch heim, ignoriert er die Pause */
  readonly canPause = computed(() => this.state() === 'cleaning' || (this.state() === 'returning' && !NO_JOB_TYPES.includes(this.jobType())));
  /** Station arbeitet: 'prep' = vor/waehrend eines Auftrags (clean_type_status = laufende Reinigung), 'dry' = trocknet die Mopps, 'after' = sonst danach */
  readonly stationWork = computed(() => {
    if (this.ha.value(VACUUM.status).toLowerCase().replace(' ', '') !== 'stationworking') return undefined;
    // Trocknet er nur noch die Mopps, nimmt er neue Auftraege an
    if (this.ha.entity(VACUUM.entity)?.attributes['robotic_vacuum.robot_status'] === 'HotDry') return 'dry';
    const type = Number(this.ha.entity(VACUUM.entity)?.attributes['clean_type_status-17-9']);
    return [2, 4, 5, 7, 8, 10, 11, 13, 14, 16, 17].includes(type) ? 'prep' : 'after';
  });
  readonly active = computed(() => ['cleaning', 'returning', 'paused'].includes(this.state()));
  /** Faehrt gerade; eine Pause kann Tage dauern und braucht keine Kartenabfrage alle 15 s */
  private readonly moving = computed(() => ['cleaning', 'returning'].includes(this.state()));
  readonly errorCode = computed(() => {
    const e = this.ha.value(VACUUM.error);
    if (['0', 'unavailable', 'unknown'].includes(e)) return '';
    // Fahrfehler (40xx) bleiben stehen, bis er wieder faehrt; an der Station sind sie erledigt
    return e.startsWith('40') && this.state() === 'docked' ? '' : e;
  });
  /** Raeume der laufenden Raumreinigung (clean_type_status 8-10 = Bereich reinigen/Pause/weiter).
   *  Vorrang hat der Auftrag, den script.robi_raeume speichert (der Roboter meldet clean_values nur manchmal und
   *  bis zu einer Minute verspaetet); aelter als 3 h oder leer, dann das, was der Roboter meldet. */
  readonly jobRooms = computed(() => {
    const a = this.ha.entity(VACUUM.entity)?.attributes ?? {};
    if (!this.active() || ![8, 9, 10].includes(Number(a['clean_type_status-17-9']))) return new Set<number>();
    const ids = (raw: unknown) => { try { return (JSON.parse(String(raw ?? '[]')) as unknown[]).map(Number); } catch { return []; } };
    const job = this.ha.entity(VACUUM.job);
    const sent = job && Date.now() - Date.parse(job.last_changed) < 3 * 3600_000 ? ids(job.state) : [];
    return new Set<number>(sent.length ? sent : ids(a['robotic_vacuum.clean_values']));
  });
  /** Fehler, waehrend er steht: Reinigung abgebrochen */
  readonly stopped = computed(() => !!this.errorCode() && !['cleaning', 'returning'].includes(this.state()));
  readonly error = computed(() => this.state() === 'error' || !!this.errorCode() || !!this.notice());
  /** Hinweis aus der Xiaomi-Cloud (Wasser, Tank, Wartung), gilt 12 h oder bis er danach wieder reinigt */
  readonly notice = computed(() => {
    const msg = this.ha.entity(VACUUM.cloudMessage);
    const vac = this.ha.entity(VACUUM.entity);
    if (!msg || !vac) return '';
    const text = msg.state.replace(/^Robi:\s*/, '');
    // Nur Probleme und Wartung; Statusmeldungen wie "Reinigung abgeschlossen, zurück in die Station" sind kein Hinweis
    if (!/wasser|tank|beutel|filter|bürste|mopp|wisch|station/i.test(text)) return '';
    if (/abgeschlossen|gestartet|beendet|zurück in die station|fortgesetzt|geplante/i.test(text)) return '';
    const at = Date.parse(msg.last_changed);
    if (Date.now() - at > 12 * 3600_000) return '';
    if (vac.state === 'cleaning' && Date.parse(vac.last_changed) > at) return '';
    // Erledigt, sobald der Roboter es selbst nicht mehr meldet: Station ohne Fehler bzw. Verschleissteil zurueckgesetzt
    if (/wasser|tank/i.test(text)) return Number(vac.attributes['robotic_vacuum.station_error'] ?? 0) ? 'Wassertanks prüfen' : '';
    const part = CONSUMABLE.find(([re]) => re.test(text))?.[1];
    if (part !== undefined) {
      try {
        const list = JSON.parse(String(vac.attributes['robotic_vacuum.consumables'] ?? '[]')) as { type: string; used: number }[];
        const used = list.find((c) => c.type === part)?.used;
        if (used !== undefined && used < 90) return '';
      } catch { /* ohne Verschleissdaten wie bisher anzeigen */ }
    }
    return text.replace(/\.$/, '');
  });
  readonly errorText = computed(() => {
    const code = this.errorCode();
    if (code) return ERROR_TEXT[code] ?? this.cloudText(code) ?? `Fehler ${code}`;
    return this.state() === 'error' ? 'Fehler' : this.notice();
  });

  /** Unbekannter Code: die Cloud-Nachricht, die kurz davor kam (z. B. "Robi: Antriebsrad blockiert.") */
  private cloudText(code: string) {
    const msg = this.ha.entity(VACUUM.cloudMessage);
    const err = this.ha.entity(VACUUM.error);
    if (!msg || !err || err.state !== code) return undefined;
    const gap = Date.parse(err.last_changed) - Date.parse(msg.last_changed);
    return gap >= 0 && gap < 5 * 60_000 ? msg.state.replace(/^Robi:\s*/, '').replace(/\.$/, '') : undefined;
  }

  /** Gerade gedrueckter Knopf, bis der Roboter reagiert */
  private readonly pending = signal<VacuumAction | undefined>(undefined);
  readonly busy = computed(() => {
    const a = this.pending();
    return a && !ACTION_TARGET[a].includes(this.state()) ? a : undefined;
  });
  private pendingTimer?: ReturnType<typeof setTimeout>;

  /** Fuehrt die Aktion aus; der Knopf laedt, bis der Zustand passt. Schlaegt der Aufruf fehl, ist er sofort wieder frei. */
  run(action: VacuumAction) {
    const e = VACUUM.entity;
    // Auswahl vorher festhalten, sie wird beim Start geleert
    const rooms = [...this.selected()];
    const call = {
      start: () => this.ha.call('script', VACUUM.script, undefined, { rooms }),
      resume: () => this.ha.call('vacuum', 'start', e),
      pause: () => this.ha.call('vacuum', 'pause', e),
      stop: () => this.ha.call('button', 'press', VACUUM.stop),
      // Wie die Taste am Geraet: Auftrag beenden, dann heim (script.robi_zur_station). Nur heimschicken (return_to_base oder
      // stop-sweeping 2.2) laesst den Auftrag pausiert: keine Mopp-Waesche, und der naechste Start muss ihn erst beenden.
      dock: () => this.ha.call('script', VACUUM.dockScript),
    }[action];
    this.pending.set(action);
    clearTimeout(this.pendingTimer);
    // Waehrend der Waschfahrt ignoriert er die Pause manchmal: der Knopf muss bald wieder druckbar sein
    this.pendingTimer = setTimeout(() => this.pending.set(undefined), action === 'pause' ? 15_000 : 60_000);
    if (action === 'start') this.selected.set(new Set());
    Promise.resolve(call()).catch(() => this.pending.set(undefined));
  }

  toggleRoom(id: number) {
    const next = new Set(this.selected());
    if (!next.delete(id)) next.add(id);
    this.selected.set(next);
  }

  private readonly ready = computed(() => !!this.ha.entity(VACUUM.entity));
  private timer?: ReturnType<typeof setTimeout>;

  constructor() {
    // Laeuft nur neu, wenn sich "bereit" oder "faehrt" aendert (computed liefert gleiche Werte nicht erneut)
    effect(() => {
      this.moving();
      if (this.ready()) this.schedule(0);
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.ready()) this.schedule(0);
    });
  }

  /** Im Hintergrund fragt keiner die Xiaomi-Cloud: die App holt das beim naechsten Sichtbarwerden nach */
  private schedule(delay: number) {
    clearTimeout(this.timer);
    this.timer = setTimeout(async () => {
      if (!document.hidden) await this.refresh().catch(() => undefined);
      this.schedule(this.moving() ? 15_000 : 600_000);
    }, delay);
  }

  private async refresh() {
    const hass = this.ha.hass();
    if (!hass) return;
    const res = await hass.connection.sendMessagePromise<{ response: { result?: { url?: string } } }>({
      type: 'call_service', domain: 'xiaomi_miot', service: 'request_xiaomi_api', return_response: true,
      service_data: { entity_id: VACUUM.entity, api: 'v2/home/get_interim_file_url_pro', data: { obj_name: VACUUM.mapObject } },
    });
    const url = res?.response?.result?.url;
    if (!url) return;
    const map = await (await fetch(url)).json();
    const fields: unknown[] = map.fields ?? [];
    // Position, Station, Verlauf und Zonen stehen mit vertauschten Achsen in der Datei (a = Umriss-y, b = Umriss-x)
    const raw = JSON.parse(String(fields[2] ?? '{}')) as { x?: number; y?: number };
    // 0/0 = unbekannt (z. B. direkt nach einem Station-Befehl): an der Station zeichnen, sonst ausblenden
    const known = raw.x != null && raw.y != null && (raw.x !== 0 || raw.y !== 0);
    // Position, Verlauf und Zonen liegen im Raster der Karte, die Raumumrisse (und damit toPlan) um VACUUM.gridShift versetzt
    const pos = known ? { x: raw.y!, y: raw.x! + VACUUM.gridShift } : undefined;
    const polygons = (fields.find((f) => Array.isArray(f) && (f as Polygon[])[0]?.data) ?? []) as Polygon[];
    const areas = JSON.parse(String(fields[3] || '[]')) as Area[];
    const name = (id: number) => {
      const n = areas.find((a) => a.room_id === id)?.name.trim() ?? '';
      return n === 'Badezimmer' ? 'Bad' : n;
    };
    let charge: { x?: number; y?: number } = {};
    try { charge = JSON.parse(JSON.parse(atob(String(fields[0]))).chargePos); } catch { /* ohne Station */ }

    const hit = pos && polygons.find((p) => inFlatPolygon(pos.x, pos.y, p.data));
    const docked = known ? charge.x != null && Math.hypot(raw.x! - charge.x, raw.y! - charge.y!) <= VACUUM.dockRadius : this.state() === 'docked';
    if (docked || pos) {
      const plan = docked || !pos ? VACUUM.dock : toPlan(pos.x, pos.y);
      this.position.set({ ...plan, room: hit ? name(hit.id) : '', docked });
    } else {
      this.position.set(undefined);
    }
    // Die Cloud haelt nur die aktuelle Fahrt; ist sie leer, den zuletzt gesehenen Verlauf weiter zeigen
    const trace = readTrace(String(fields[1] ?? ''));
    if (trace.length) {
      this.path.set(trace);
      const rounded = trace.map((t) => ({ ...t, points: t.points.map(([x, y]) => [Math.round(x), Math.round(y)]) }));
      try { localStorage.setItem(TRACE_KEY, JSON.stringify(rounded)); } catch { /* privat */ }
    } else if (!this.path().length) {
      try { this.path.set(JSON.parse(localStorage.getItem(TRACE_KEY) ?? '[]')); } catch { /* privat */ }
    }
    this.zones.set(readZones(String(fields[4] ?? '')));
  }
}
