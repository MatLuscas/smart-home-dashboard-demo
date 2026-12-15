const RAD = Math.PI / 180;
const DAY = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const J0 = 0.0009;

const toJulian = (d: Date) => d.valueOf() / DAY - 0.5 + J1970;
const fromJulian = (j: number) => new Date((j + 0.5 - J1970) * DAY);

/** Sonnenauf- und -untergang an einem Tag und Ort (NOAA-Naeherung, auf etwa eine Minute genau), null in der Polarnacht und am Polartag */
export function sunTimes(date: Date, latitude: number, longitude: number): { rise: Date; set: Date } | null {
  const lw = RAD * -longitude;
  const phi = RAD * latitude;
  const d = toJulian(date) - J2000;
  const n = Math.round(d - J0 - lw / (2 * Math.PI));
  const approx = (ht: number) => J0 + (ht + lw) / (2 * Math.PI) + n;
  const ds = approx(0);
  const M = RAD * (357.5291 + 0.98560028 * ds);
  const C = RAD * (1.9148 * Math.sin(M) + 0.02 * Math.sin(2 * M) + 0.0003 * Math.sin(3 * M));
  const L = M + C + RAD * 102.9372 + Math.PI;
  const dec = Math.asin(Math.sin(L) * Math.sin(RAD * 23.4397));
  const transit = (a: number) => J2000 + a + 0.0053 * Math.sin(M) - 0.0069 * Math.sin(2 * L);
  const cosw = (Math.sin(RAD * -0.833) - Math.sin(phi) * Math.sin(dec)) / (Math.cos(phi) * Math.cos(dec));
  if (cosw < -1 || cosw > 1) return null;
  const jset = transit(approx(Math.acos(cosw)));
  const jnoon = transit(ds);
  return { rise: fromJulian(jnoon - (jset - jnoon)), set: fromJulian(jset) };
}
