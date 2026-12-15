/** Aktuelle Farbe einer Lampe als CSS-Wert; ohne Angabe (aus, nur dimmbar, Steckdose) nichts, dann gilt das normale Bernstein */
export function lampColor(attributes: Record<string, unknown> | undefined): string | null {
  const rgb = attributes?.['rgb_color'];
  return Array.isArray(rgb) && rgb.length === 3 ? `rgb(${rgb.join(', ')})` : null;
}
