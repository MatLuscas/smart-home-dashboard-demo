/** Taste auf dem runden Steuerkreuz: Wischen nach der staerkeren Richtung, Tippen nach der Stelle, die Mitte ist OK */
export type Pad = 'DPAD_UP' | 'DPAD_DOWN' | 'DPAD_LEFT' | 'DPAD_RIGHT' | 'DPAD_CENTER';

/** dx/dy: Weg vom Druecken bis zum Loslassen; x/y: Stelle des Druckens relativ zur Mitte; r: Radius des Kreises */
export function padKey(dx: number, dy: number, x: number, y: number, r: number): Pad {
  const swipe = Math.hypot(dx, dy) > Math.max(24, r * 0.25);
  const [h, v] = swipe ? [dx, dy] : [x, y];
  if (!swipe && Math.hypot(x, y) < r * 0.4) return 'DPAD_CENTER';
  if (Math.abs(h) > Math.abs(v)) return h > 0 ? 'DPAD_RIGHT' : 'DPAD_LEFT';
  return v > 0 ? 'DPAD_DOWN' : 'DPAD_UP';
}

/** An ist alles ausser aus, Bereitschaft und nicht erreichbar */
export function tvOn(state: string): boolean {
  return !['off', 'standby', 'unavailable', 'unknown', ''].includes(state);
}

/** Lesbarer Name der laufenden App. Ein Paketname wie com.beispiel.app sagt niemandem etwas und bleibt weg. */
export function appName(app: string | undefined, names: Record<string, string>): string {
  if (!app) return '';
  return names[app] ?? (app.includes('.') ? '' : app);
}
