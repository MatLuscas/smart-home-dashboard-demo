/** Eine Aufgabe, wie sie in der To-do-Liste von HA steht */
export interface TaskItem { uid: string; summary: string; due?: string; description?: string }

export interface Task {
  uid: string;
  name: string;
  /** Alle wie viele Tage, 0 heisst bei Bedarf */
  every: number;
  /** Tage bis faellig, negativ: so lange ueberfaellig */
  days: number;
  dueText: string;
  lastText: string;
  /** Wer es wann erledigt hat, das Neueste zuerst */
  history: { who: string; when: string }[];
  /** Laeuft auch im Urlaub weiter, sonst ruht sie und ruckt danach um die Urlaubstage nach hinten */
  inVacation: boolean;
}

const VACATION_LINE = 'Auch im Urlaub';

const DATE = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric' });
const LONG = new Intl.DateTimeFormat('de-DE', { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' });

const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseDay = (s: string) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };

export function rhythmText(every: number): string {
  if (!every) return 'Bei Bedarf';
  return every === 1 ? 'Jeden Tag' : every === 7 ? 'Jede Woche' : every === 14 ? 'Alle 2 Wochen' : every === 30 ? 'Jeden Monat' : every === 90 ? 'Alle 3 Monate' : `Alle ${every} Tage`;
}

export function dueText(days: number): string {
  if (days < -1) return `Seit ${-days} Tagen fällig`;
  if (days === -1) return 'Seit gestern fällig';
  if (days === 0) return 'Heute fällig';
  if (days === 1) return 'Morgen';
  return `In ${days} Tagen`;
}

const KEEP = 12;

/** Erledigt-Eintraege aus der Beschreibung: "Verlauf: Sam 2026-11-01; Alex 2026-10-18" */
export function historyOf(description: string | undefined): { who: string; day: string }[] {
  const line = /Verlauf: (.*)/.exec(description ?? '')?.[1];
  if (line) return line.split(';').map((x) => /(.+) (\d{4}-\d{2}-\d{2})/.exec(x.trim())).filter((m) => !!m).map((m) => ({ who: m![1], day: m![2] }));
  // Aeltere Aufgaben kennen nur den letzten Eintrag
  const last = /Zuletzt: (.+), (\d{4}-\d{2}-\d{2})/.exec(description ?? '');
  return last ? [{ who: last[1], day: last[2] }] : [];
}

/**
 * Die Beschreibung haelt Rhythmus, wer es zuletzt gemacht hat und die letzten Male, damit alles in HA bleibt:
 * "Alle 14 Tage\nZuletzt: Sam, 2026-11-01\nVerlauf: Sam 2026-11-01; Alex 2026-10-18"
 */
export function describe(every: number, who?: string, when?: Date, before = ''): string {
  const rhythm = every ? `Alle ${every} Tage` : 'Bei Bedarf';
  const history = [...(who && when ? [{ who, day: isoDay(when) }] : []), ...historyOf(before)].slice(0, KEEP);
  const lines = [rhythm, ...(before.includes(VACATION_LINE) ? [VACATION_LINE] : [])];
  if (history.length) lines.push(`Zuletzt: ${history[0].who}, ${history[0].day}`, `Verlauf: ${history.map((h) => `${h.who} ${h.day}`).join('; ')}`);
  return lines.join('\n');
}

/** Auch im Urlaub an oder aus; der Rest der Beschreibung bleibt */
export function withVacation(on: boolean, description: string | undefined): string {
  const lines = (description ?? '').split('\n').filter((l) => l && l !== VACATION_LINE);
  lines.splice(1, 0, ...(on ? [VACATION_LINE] : []));
  return lines.join('\n');
}

/** Nur der Rhythmus aendert sich, Zuletzt und Verlauf bleiben */
export function withRhythm(every: number, description: string | undefined): string {
  const rest = (description ?? '').split('\n').filter((l) => /^(Zuletzt|Verlauf):/.test(l) || l === VACATION_LINE);
  return [every ? `Alle ${every} Tage` : 'Bei Bedarf', ...rest].join('\n');
}

/** Im Urlaub ruht eine Aufgabe, die nicht ausdruecklich weiterlaeuft: keine Faelligkeit, ganz hinten */
export function toTask(i: TaskItem, now: Date, vacation = false): Task {
  const inVacation = (i.description ?? '').split('\n').includes(VACATION_LINE);
  const task = baseTask(i, now, inVacation);
  return vacation && !inVacation && task.every ? { ...task, days: Number.MAX_SAFE_INTEGER - 1, dueText: 'Ruht im Urlaub' } : task;
}

function baseTask(i: TaskItem, now: Date, inVacation: boolean): Task {
  const asNeeded = /Bei Bedarf/.test(i.description ?? '');
  const every = asNeeded ? 0 : Number(/Alle (\d+) Tage/.exec(i.description ?? '')?.[1] ?? 14);
  const last = /Zuletzt: (.+), (\d{4}-\d{2}-\d{2})/.exec(i.description ?? '');
  // Bei Bedarf hat kein Datum und steht hinter allem, was faellig wird
  const days = asNeeded ? Number.MAX_SAFE_INTEGER : i.due ? Math.round((dayStart(parseDay(i.due)) - dayStart(now)) / 86_400_000) : 0;
  return {
    uid: i.uid, name: i.summary, every, days, dueText: asNeeded ? 'Bei Bedarf' : dueText(days),
    lastText: last ? `Zuletzt ${last[1]}, ${DATE.format(parseDay(last[2]))}` : 'Noch nie',
    history: historyOf(i.description).map((h) => ({ who: h.who, when: LONG.format(parseDay(h.day)) })),
    inVacation,
  };
}

/** Naechste Faelligkeit, gerechnet ab dem Tag, an dem es erledigt wurde */
export function nextDue(every: number, now: Date): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + every);
  return isoDay(d);
}
