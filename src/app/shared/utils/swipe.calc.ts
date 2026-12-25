/** Schliesst ein Wisch den Dialog: ein Viertel seiner Hoehe weit (hoechstens 140 px) oder mit Schwung (px je ms) nach unten */
export function swipeCloses(distance: number, speed: number, height: number) {
  if (speed < -0.2) return false;
  return distance > Math.min(140, height / 4) || (distance > 24 && speed > 0.6);
}
