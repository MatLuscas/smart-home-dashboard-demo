import { HistoryRow, rowTime } from '../../../core/history';

const ipValue = (ip: string) => ip.split('.').reduce((sum, part) => sum * 256 + Number(part), 0);

/** Sortiert IPv4-Adressen nach Zahlen, nicht als Text (.9 vor .100). Ohne Adresse ans Ende. */
export function compareIp(a: string, b: string) {
  if (!a || !b) return Number(!a) - Number(!b);
  return ipValue(a) - ipValue(b);
}

/**
 * Seit wann gilt der aktuelle Zustand? HA setzt last_changed bei jedem Neustart zurueck, deshalb zaehlt der Verlauf:
 * der letzte echte Wechsel. Reicht der Verlauf nicht so weit zurueck, ist die Zeit nur eine Untergrenze (`atLeast`).
 */
export function stateSince(rows: readonly HistoryRow[], current: string, lastChanged: number) {
  const known = rows.filter((r) => r.s !== 'unavailable' && r.s !== 'unknown');
  if (!known.length) return { since: lastChanged, atLeast: true };
  if (known.at(-1)!.s !== current) return { since: lastChanged, atLeast: false };
  let i = known.length - 1;
  while (i > 0 && known[i - 1].s === current) i--;
  return { since: rowTime(known[i]), atLeast: i === 0 };
}
