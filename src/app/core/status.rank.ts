/** So viele Hinweise stehen oben, der Rest kommt ins Fenster */
const TOP = 3;

interface Ranked { id: string; style?: string; done?: unknown }

/** 0 dringend, 1 jetzt etwas zu tun, 2 bald, 3 laeuft gerade, 4 nur zur Kenntnis */
function rank(c: Ranked): number {
  if (c.style === 'red') return 0;
  if (c.done || c.style === 'green' || c.id === 'lock-night') return 1;
  if (c.style?.startsWith('waste-chip') || (c.style === 'amber' && c.id !== 'lights')) return 2;
  return c.id === 'lights' || c.style === 'blue' ? 3 : 4;
}

/** Hinweise nach Wichtigkeit, bei gleicher in der bisherigen Reihenfolge; `top` steht oben, `more` sind die uebrigen */
export function splitHints<T extends Ranked>(chips: readonly T[]): { all: T[]; top: T[]; more: number } {
  const all = [...chips].sort((a, b) => rank(a) - rank(b));
  return { all, top: all.slice(0, TOP), more: Math.max(0, all.length - TOP) };
}
