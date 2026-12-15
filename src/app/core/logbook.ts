import { AUTOMATION_GROUPS, BALCONY_LIGHTS, COVER, DRYER, GUEST, LOCK, LOCK_SCHEDULE, MOTION_ROOMS, OUTER_CONTACTS, PEOPLE, ROOMS, VACATION, VACUUM, WATCHED_CONTACTS } from './config';

/** Eine Zeile aus logbook/get_events */
export interface LogbookEntry {
  when: number;
  entity_id?: string;
  state?: string;
  name?: string;
  source?: string | null;
  context_user_id?: string;
  context_name?: string;
  context_entity_name?: string;
  context_entity_id?: string;
  context_domain?: string;
  context_source?: string;
  context_message?: string;
}

export type LogKind = 'light' | 'door' | 'motion' | 'other';
export type LogTone = 'amber' | 'blue' | 'green' | '';

export interface LogLine {
  key: string;
  /** Tag der Zeile, fuer Listen ueber mehrere Tage */
  day: string;
  entity: string;
  time: string;
  /** Fuer die ganze Wohnung: was mit welchem Geraet passiert ist */
  title: string;
  /** Fuer ein einzelnes Geraet, der Name steht dort schon */
  state: string;
  /** Wer oder welche Regel es war und was sie ausgeloest hat */
  cause: string;
  kind: LogKind;
  icon: string;
  tone: LogTone;
}

const DAY = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
const TIME = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });

/**
 * Was der Verlauf der ganzen Wohnung zeigt. Ohne Auswahl liefert HA rund 900 KB am Tag,
 * das meiste davon Restzeiten des Trockners und Robi-Plaene, die minuetlich geprueft werden.
 */
export function logbookEntities(): string[] {
  return [...new Set([
    ...ROOMS.flatMap((r) => [...r.members, ...(r.extras ?? [])]), BALCONY_LIGHTS,
    ...OUTER_CONTACTS.map((c) => c.entity), ...WATCHED_CONTACTS.map((c) => c.entity), ...MOTION_ROOMS.map((m) => m.sensor),
    LOCK.entity, COVER.entity, VACUUM.entity, DRYER.state, GUEST, VACATION,
    ...PEOPLE.map((p) => p.entity),
    // Adaptiv laeuft alle 5 Minuten und wuerde die Liste fuellen
    ...AUTOMATION_GROUPS.flatMap((g) => g.sections.flatMap((s) => s.items.flatMap((i) => [i.entity, ...(i.also ?? [])]))).filter((id) => id !== 'automation.licht_adaptiv'),
  ])];
}

function kindOf(id: string): LogKind {
  if (id.startsWith('light.') || id.startsWith('switch.')) return 'light';
  if (id.startsWith('binary_sensor.presence')) return 'motion';
  if (id.startsWith('binary_sensor.') || id.startsWith('lock.') || id.startsWith('cover.')) return 'door';
  return 'other';
}

// Der Uebergang zaehlt als das Ereignis: nur er sagt, wer es ausgeloest hat, das Ende kommt ohne Angabe nach
const LOCK_TEXT: Record<string, string> = { locked: 'Abgeschlossen', locking: 'Abgeschlossen', unlocked: 'Aufgeschlossen', unlocking: 'Aufgeschlossen', jammed: 'Klemmt', open: 'Geöffnet', opening: 'Geöffnet' };
const COVER_TEXT: Record<string, string> = { open: 'Hochgefahren', opening: 'Hochgefahren', closed: 'Runtergefahren', closing: 'Runtergefahren' };
const VACUUM_TEXT: Record<string, string> = { cleaning: 'Reinigt', docked: 'In der Station', returning: 'Fährt heim', paused: 'Pausiert', idle: 'Wartet', error: 'Fehler' };

/** Was passiert ist, in Worten. Nichts zurueck heisst: die Zeile sagt nichts aus. */
export function stateText(id: string, state: string | undefined): string | null {
  const domain = id.split('.')[0];
  // Eine Automation ohne Zustand ist ein Lauf; mit Zustand wurde sie nur neu geladen
  if (domain === 'automation') return state ? null : 'Gelaufen';
  if (domain === 'scene') return 'Gestartet';
  if (!state || state === 'unknown') return null;
  if (state === 'unavailable') return 'Nicht erreichbar';
  if (domain === 'lock') return LOCK_TEXT[state] ?? null;
  if (domain === 'cover') return COVER_TEXT[state] ?? null;
  if (domain === 'vacuum') return VACUUM_TEXT[state] ?? null;
  if (domain === 'person') return state === 'home' ? 'Nach Hause gekommen' : 'Weggegangen';
  if (domain === 'binary_sensor') {
    if (id.includes('presence')) return state === 'on' ? 'Bewegung erkannt' : 'Keine Bewegung mehr';
    return state === 'on' ? 'Geöffnet' : 'Geschlossen';
  }
  if (domain === 'sensor') return state === 'device_state_running' ? 'Läuft' : state === 'device_state_off' ? 'Aus' : null;
  return state === 'on' ? 'Eingeschaltet' : state === 'off' ? 'Ausgeschaltet' : null;
}

function iconOf(id: string, state: string | undefined, text: string): string {
  const domain = id.split('.')[0];
  if (domain === 'automation') return 'power';
  if (domain === 'scene') return 'tv';
  if (domain === 'lock') return 'lock';
  if (domain === 'cover') return 'blinds';
  if (domain === 'vacuum') return 'robot';
  if (domain === 'sensor') return 'dryer';
  if (domain === 'person') return state === 'home' ? 'home' : 'away';
  if (domain === 'input_boolean') return text === 'Eingeschaltet' ? 'home' : 'away';
  if (domain === 'binary_sensor') return id.includes('presence') ? 'motion' : id.includes('fenster') ? 'window' : 'door';
  return 'bulb';
}

function toneOf(id: string, text: string): LogTone {
  if (id.startsWith('automation.')) return 'blue';
  if (id.startsWith('person.')) return text === 'Nach Hause gekommen' ? 'green' : '';
  return ['Eingeschaltet', 'Geöffnet', 'Bewegung erkannt', 'Aufgeschlossen', 'Läuft', 'Reinigt', 'Klemmt', 'Fehler'].includes(text) ? 'amber' : '';
}

/** Der Ausloeser einer Regel in Worten; was sich nicht uebersetzen laesst, bleibt weg */
export function triggerText(source: string | null | undefined, nameOf: (id: string) => string): string {
  if (!source) return '';
  const state = /^(?:numeric )?state of (\S+)/.exec(source);
  if (state) return nameOf(state[1]);
  if (source.startsWith('time pattern')) return 'Zeitplan';
  if (source.startsWith('time')) return 'Uhrzeit';
  if (source.startsWith('sun')) return 'Sonnenstand';
  if (source.startsWith("event 'deconz_event'")) return 'Wandschalter';
  return '';
}

type Names = (id: string) => string;
type People = (userId: string) => string | undefined;

/** Wer es war: eine Regel mit ihrem Ausloeser, Apple Home oder eine Person */
export function causeText(r: LogbookEntry, nameOf: Names, personOf: People): string {
  const rule = r.entity_id?.startsWith('automation.') ? '' : (r.context_entity_id?.startsWith('automation.') ? nameOf(r.context_entity_id) : r.context_domain === 'automation' ? r.context_name ?? '' : '');
  const trigger = triggerText(r.entity_id?.startsWith('automation.') ? r.source : r.context_source, nameOf);
  if (rule) return `Regel: ${rule}${trigger ? ` · Auslöser: ${trigger}` : ''}`;
  if (trigger) return `Auslöser: ${trigger}`;
  if (r.context_domain === 'homekit') {
    const via = /for (.+)$/.exec(r.context_message ?? '')?.[1];
    // Nennt Apple Home nur das Geraet selbst, steckt darin nichts Neues
    return via && !r.entity_id?.startsWith('scene.') && via !== nameOf(r.entity_id ?? '') ? `Apple Home: ${via}` : 'Apple Home';
  }
  const person = r.context_user_id && personOf(r.context_user_id);
  if (person) return `Von ${person}`;
  return r.context_entity_name ?? r.context_name ?? '';
}

/** Warum eine Szene lief. Der Fernseher startet sie selbst, wenn ein Film beginnt oder pausiert. */
function sceneReason(scene: LogbookEntry, before: LogbookEntry | undefined, nameOf: Names, personOf: People): string {
  if (scene.context_user_id && personOf(scene.context_user_id) === 'Fernseher') {
    if (scene.entity_id?.endsWith('_pause')) return 'Film pausiert';
    return before?.entity_id?.endsWith('_pause') && scene.when - before.when < 6 * 3600 ? 'Film läuft weiter' : 'Filmstart';
  }
  return causeText(scene, nameOf, personOf);
}

/** Die Szene, die eine Lampe gerade geschaltet hat: das Logbuch nennt nur "eine Szene", ihre eigene Zeile steht Sekunden davor */
function sceneOf(r: LogbookEntry, scenes: LogbookEntry[]): LogbookEntry | undefined {
  if (r.context_entity_id?.startsWith('scene.')) return { when: r.when, entity_id: r.context_entity_id, context_domain: r.context_domain };
  if (r.context_domain !== 'scene') return undefined;
  return scenes.filter((s) => s.when <= r.when + 2 && s.when >= r.when - 15).at(-1);
}

/** Der Zeitplan im Schloss schaltet puenktlich zur vollen Minute, HA meldet es kurz danach */
export function lockScheduleCause(r: LogbookEntry): string {
  if (r.entity_id !== LOCK.entity || r.context_user_id || r.context_domain) return '';
  const d = new Date(r.when * 1000);
  const minutes = d.getHours() * 60 + d.getMinutes();
  const hit = LOCK_SCHEDULE.some((s) => {
    const [h, m] = s.time.split(':').map(Number);
    return s.state === r.state && s.days.includes(d.getDay()) && minutes - (h * 60 + m) >= 0 && minutes - (h * 60 + m) <= 2;
  });
  return hit ? 'Zeitplan im Schloss' : '';
}

// Gemessen: an nach hoechstens 9 s, aus wenige Sekunden nach der Nachlaufzeit des Raums (MOTION_ROOMS.off)
const MOTION_ON_WITHIN = 10;
const MOTION_OFF_EARLY = 5;
const MOTION_OFF_LATE = 10;

/** Die Melder-Regel laeuft ausserhalb von HA. Sie schaltet aber so puenktlich, dass sie sich an der Zeit erkennen laesst. */
export function motionCause(r: LogbookEntry, rows: LogbookEntry[]): string {
  const m = MOTION_ROOMS.find((x) => ROOMS.find((room) => room.id === x.room)?.members.includes(r.entity_id ?? ''));
  if (!m || r.context_user_id || r.context_domain) return '';
  const own = rows.filter((x) => x.entity_id === m.sensor && x.when <= r.when);
  const last = own.at(-1);
  if (!last) return '';
  const gap = r.when - last.when;
  if (r.state === 'on' && last.state === 'on' && gap <= MOTION_ON_WITHIN) return `Bewegungsmelder ${m.name}`;
  if (r.state === 'off' && last.state === 'off' && gap >= m.off - MOTION_OFF_EARLY && gap <= m.off + MOTION_OFF_LATE) return `Bewegungsmelder ${m.name}: keine Bewegung mehr`;
  return '';
}

/**
 * Macht aus den Rohzeilen die Anzeige, das Neueste zuerst.
 * nameOf und personOf kommen aus den HA-Zustaenden, damit dieser Teil ohne HA pruefbar bleibt.
 */
export function logLines(rows: LogbookEntry[], nameOf: Names, personOf: People): LogLine[] {
  const lines: LogLine[] = [];
  const last = new Map<string, string>();
  const lastWhen = new Map<string, number>();
  const sorted = [...rows].sort((a, b) => a.when - b.when);
  const scenes = sorted.filter((r) => r.entity_id?.startsWith('scene.'));
  const reason = (scene: LogbookEntry) => {
    const i = scenes.indexOf(scene);
    return sceneReason(scene, i > 0 ? scenes[i - 1] : undefined, nameOf, personOf);
  };
  const cause = (r: LogbookEntry) => {
    if (r.entity_id?.startsWith('scene.')) return reason(r);
    const scene = sceneOf(r, scenes);
    if (scene?.entity_id) {
      const why = scenes.includes(scene) ? reason(scene) : causeText({ ...r, entity_id: scene.entity_id }, nameOf, personOf);
      return `Szene ${nameOf(scene.entity_id)}${why ? `: ${why}` : ''}`;
    }
    return causeText(r, nameOf, personOf) || motionCause(r, sorted) || lockScheduleCause(r);
  };
  for (const r of sorted) {
    const id = r.entity_id;
    if (!id) continue;
    const state = stateText(id, r.state);
    if (!state) continue;
    // HA meldet auch Aenderungen, die nur Attribute betreffen, und das Ende eines Uebergangs
    if (last.get(id) === state && !id.startsWith('automation.') && !id.startsWith('scene.')) continue;
    // Dieselbe Szene meldet sich manchmal doppelt in derselben Sekunde
    if (id.startsWith('scene.') && lines.at(-1)?.entity === id && r.when - (lastWhen.get(id) ?? 0) < 5) continue;
    lastWhen.set(id, r.when);
    last.set(id, state);
    // Regeln mit dem Namen aus den Einstellungen, r.name ist der interne aus HA
    const known = nameOf(id);
    const label = known !== id ? known : r.name ?? id;
    const name = id.startsWith('scene.') ? `Szene ${label}` : label;
    lines.push({
      key: `${id}-${r.when}`, day: DAY.format(r.when * 1000), entity: id, time: TIME.format(r.when * 1000),
      title: `${name} ${state.charAt(0).toLowerCase()}${state.slice(1)}`, state, cause: cause(r),
      kind: kindOf(id), icon: iconOf(id, r.state, state), tone: toneOf(id, state),
    });
  }
  return lines.reverse();
}
