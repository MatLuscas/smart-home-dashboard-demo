/** Masse in Millimetern wie am echten Schild (520 x 110), Schrift 75 hoch */
export const PLATE = { width: 520, height: 110, euro: 44, letter: 56.5, digit: 53.5, seals: 50, gap: 20 };

/** Teilt ein Kennzeichen wie „K AB 1234“ auf und verteilt die Teile mittig auf dem Schild; x ist jeweils der linke Rand */
export function plateLayout(value: string) {
  const [town = '', letters = '', digits = ''] = value.trim().split(/\s+/);
  const w = { town: town.length * PLATE.letter, letters: letters.length * PLATE.letter, digits: [...digits].reduce((a, c) => a + (/\d/.test(c) ? PLATE.digit : PLATE.letter), 0) };
  const total = w.town + PLATE.seals + w.letters + PLATE.gap + w.digits;
  const x = PLATE.euro + (PLATE.width - PLATE.euro - total) / 2;
  const lettersX = x + w.town + PLATE.seals;
  return {
    town: { text: town, x }, letters: { text: letters, x: lettersX }, digits: { text: digits, x: lettersX + w.letters + PLATE.gap },
    sealX: x + w.town + PLATE.seals / 2 - 3,
  };
}

/**
 * HU-Plakette zu „JJJJ-MM“ (naechste Hauptuntersuchung): die Farbe wiederholt sich alle sechs Jahre (2026 blau, 2027 gelb,
 * 2028 braun, 2029 rosa, 2030 gruen, 2031 orange).
 */
export function huBadge(due?: string) {
  const m = /^(\d{4})-(\d{2})$/.exec(due ?? '');
  if (!m) return null;
  const month = Number(m[2]);
  return {
    color: ['brown', 'pink', 'green', 'orange', 'blue', 'yellow'][Number(m[1]) % 6], year: m[1].slice(2),
    // Der schwarze Balken zeigt wie ein Stundenzeiger auf den Monat (3 Uhr: Maerz), der faellige Monat steht dann oben
    turn: (month % 12) * 30,
  };
}
