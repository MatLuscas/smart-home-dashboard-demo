export const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

/** Index der Mitte, die am naechsten an x liegt; -1 ohne Knoepfe */
export function nearest(centers: number[], x: number): number {
  let best = -1;
  centers.forEach((c, i) => {
    if (best < 0 || Math.abs(c - x) < Math.abs(centers[best] - x)) best = i;
  });
  return best;
}
