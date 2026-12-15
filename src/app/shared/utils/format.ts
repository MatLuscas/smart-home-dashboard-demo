/** Zahl mit festen Nachkommastellen und deutschem Komma. */
export const decimal = (value: number, digits: number) => value.toFixed(digits).replace('.', ',');

/** Erster Buchstabe gross, fuer Zustaende, die allein stehen ("Morgen", "Offen"). */
export const upper = (text: string) => (text ? text[0].toUpperCase() + text.slice(1) : text);

/** Dauer in Worten, grob genug fuer eine Anzeige: "12 min", "3 h 5 min", "2 Tage". */
export function duration(ms: number) {
  const min = Math.max(0, Math.round(ms / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 24 * 60) return `${Math.floor(min / 60)} h ${min % 60} min`;
  const days = Math.floor(min / (24 * 60));
  return days === 1 ? '1 Tag' : `${days} Tage`;
}

/** Fuer "seit ...": "seit 3 Tagen" statt "seit 3 Tage". */
export const durationSince = (ms: number) => duration(ms).replace(/Tage$/, 'Tagen');
