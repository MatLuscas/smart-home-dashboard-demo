/** Plan einer Reinigung: alle Raeume in einem Auftrag, mit denselben Einstellungen. Liegt als JSON in einem input_text (hoechstens 255 Zeichen). */
export interface VacuumPlan {
  on: boolean;
  /** 1 = Montag bis 7 = Sonntag */
  days: number[];
  /** Zeitfenster HH:MM fuer den Start: darin faehrt er, sobald niemand zu Hause ist */
  from: string;
  to: string;
  /** room_ids, leer = ganze Wohnung */
  rooms: number[];
  mode: string;
  fan: string;
  water: string;
  /** Ab forceFrom bis zum Ende des Fensters auch fahren, wenn jemand zu Hause ist */
  force: boolean;
  forceFrom: string;
  /** Tag des letzten Starts (JJJJ-MM-TT), setzt HA */
  last?: string;
}

const DAY_NAMES = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
export const WEEK = DAY_NAMES.map((name, i) => ({ id: i + 1, name }));

export const newPlan = (): VacuumPlan => ({
  on: true, days: [1, 2, 3, 4, 5], from: '08:00', to: '16:00', rooms: [], mode: 'BothWork', fan: 'Auto', water: 'Mid', force: true, forceFrom: '13:00',
});

export function parsePlan(raw: string | undefined): VacuumPlan | null {
  if (!raw || raw === 'unknown' || raw === 'unavailable') return null;
  try {
    const p = JSON.parse(raw) as Partial<VacuumPlan>;
    return Array.isArray(p?.days) && typeof p.from === 'string' ? { ...newPlan(), ...p } : null;
  } catch {
    return null;
  }
}

/** Montag bis Freitag zusammengefasst, sonst einzeln: "Mo–Fr", "Mo, Mi, Sa", "Täglich". */
export function daysText(days: number[]) {
  const sorted = [...new Set(days)].sort((a, b) => a - b);
  if (sorted.length === 7) return 'Täglich';
  const contiguous = sorted.length > 2 && sorted.every((d, i) => !i || d === sorted[i - 1] + 1);
  if (contiguous) return `${DAY_NAMES[sorted[0] - 1]}–${DAY_NAMES[sorted.at(-1)! - 1]}`;
  return sorted.map((d) => DAY_NAMES[d - 1]).join(', ');
}

/** Ein Plan laeuft nur, wenn er Tage hat und das Zeitfenster vorwaerts geht; "ganze Wohnung" ist eine leere Raumliste. */
export function planError(p: VacuumPlan) {
  if (!p.days.length) return 'Mindestens einen Tag wählen';
  if (!/^\d\d:\d\d$/.test(p.from) || !/^\d\d:\d\d$/.test(p.to) || p.from >= p.to) return 'Das Ende muss nach dem Start liegen';
  if (p.force && (p.forceFrom < p.from || p.forceFrom >= p.to)) return '„Auch wenn jemand da ist“ muss zwischen frühestem und spätestem Start liegen';
  return '';
}

/** Alle Raeume gewaehlt heisst ganze Wohnung: so kommen spaeter neue Raeume von selbst dazu. */
export const roomsForSave = (selected: number[], all: number[]) => (all.every((id) => selected.includes(id)) ? [] : selected);
