/** Eine Zeile aus history/history_during_period (minimal_response). */
export interface HistoryRow { s: string; lc?: number; lu: number }

export const rowTime = (r: HistoryRow) => (r.lc ?? r.lu) * 1000;

/** Abschnitte, in denen eine Entitaet "on" war; `to` ist null, solange sie noch an ist. */
export function onPeriods(rows: readonly HistoryRow[]) {
  const out: { from: number; to: number | null }[] = [];
  let from: number | null = null;
  for (const r of rows) {
    if (r.s === 'on' && from === null) from = rowTime(r);
    else if (r.s !== 'on' && from !== null) { out.push({ from, to: rowTime(r) }); from = null; }
  }
  if (from !== null) out.push({ from, to: null });
  return out;
}
