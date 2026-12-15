/** Der Stand im Helfer ist eine Liste von Lampen, durch Kommas getrennt */
export function adaptiveList(value: string | undefined): string[] {
  return (value ?? '').split(',').map((x) => x.trim()).filter((x) => x.includes('.'));
}

/** Punkt auf dem Farbrad zu [Farbton, Saettigung]: oben Rot, im Uhrzeigersinn, in der Mitte weiss */
export function wheelToHs(x: number, y: number, size: number): [number, number] {
  const dx = x - size / 2;
  const dy = y - size / 2;
  const hue = ((Math.atan2(dy, dx) * 180) / Math.PI + 90 + 360) % 360;
  const sat = Math.min(100, (Math.hypot(dx, dy) / (size / 2)) * 100);
  return [Math.round(hue), Math.round(sat)];
}

/** Der Weisston in Worten */
export function tempWord(kelvin: number): string {
  return kelvin < 3300 ? 'Warmweiß' : kelvin < 4800 ? 'Neutralweiß' : 'Kaltweiß';
}
