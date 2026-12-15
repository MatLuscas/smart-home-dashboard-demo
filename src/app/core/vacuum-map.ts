import { inPolygon } from '../shared/utils/geometry';
import { VACUUM } from './config';

/** Sperrzone (virtuelle Wand/Flaeche) in Grundriss-Koordinaten */
export interface VacuumZone {
  id: number;
  points: [number, number][];
}

/** Gereinigtes Stueck des Fahrtverlaufs; dry = gesaugt, aber nicht gewischt (Teppich, Mopp angehoben) */
export interface TraceSegment {
  points: [number, number][];
  dry: boolean;
}

/** Flag je Punkt: 0x80 = Fahrt ohne Reinigung, 0x02 = Mopp unten (fehlt auf Teppich), 0x08 = Bahnen (ohne = am Rand) */
const TRAVEL = 0x80, MOP = 0x02;

/**
 * Fahrtverlauf: base64-JSON mit LZ4-Block, Datensaetze zu 7 Byte (a u16, b u16, Winkel i16, Flag u8).
 * Nur die Stuecke, auf denen er reinigt; Fahrten (zur Station, zwischen Raeumen) fallen weg.
 * Wischt er bei dieser Reinigung irgendwo, sind die nur gesaugten Stuecke "dry".
 */
export function readTrace(b64: string): TraceSegment[] {
  try {
    const t = JSON.parse(atob(b64)) as { trace?: string; lz4Len?: number };
    if (!t.trace) return [];
    const data = lz4(Uint8Array.from(atob(t.trace), (c) => c.charCodeAt(0)), t.lz4Len ?? 0);
    const view = new DataView(data.buffer);
    const raw: { p: [number, number]; flag: number }[] = [];
    for (let i = 0; i + 7 <= data.length; i += 7) {
      const p = toPlan(view.getUint16(i + 2, true), view.getUint16(i, true) + VACUUM.gridShift);
      raw.push({ p: [p.x, p.y], flag: data[i + 6] });
    }
    const mopped = raw.some((r) => !(r.flag & TRAVEL) && r.flag & MOP);
    const out: TraceSegment[] = [];
    let cur: TraceSegment | undefined;
    let last: [number, number] | undefined;
    for (const { p, flag } of raw) {
      if (flag & TRAVEL) { cur = undefined; last = undefined; continue; }
      const dry = mopped && !(flag & MOP);
      if (!cur || cur.dry !== dry) {
        // Wechsel zwischen gewischt und nur gesaugt: am letzten Punkt anschliessen, damit keine Luecke bleibt
        cur = { points: last ? [last] : [], dry };
        out.push(cur);
      }
      cur.points.push(p);
      last = p;
    }
    return out.filter((s) => s.points.length >= 2);
  } catch {
    return [];
  }
}

/** Sperrzonen: base64 "id,typ,a1,b1,a2,b2,...;id,typ,..." */
export function readZones(b64: string): VacuumZone[] {
  try {
    return atob(b64).split(';').filter(Boolean).map((z) => {
      const [id, , ...c] = z.split(',').map(Number);
      const points: [number, number][] = [];
      for (let i = 0; i + 1 < c.length; i += 2) {
        const p = toPlan(c[i + 1], c[i] + VACUUM.gridShift);
        points.push([p.x, p.y]);
      }
      return { id, points: clipToFlat(points) };
    }).filter((z) => z.points.length >= 3);
  } catch {
    return [];
  }
}

/** Zonen auf die Wohnung begrenzen (Sutherland-Hodgman gegen das Rechteck des Grundrisses). */
function clipToFlat(poly: [number, number][]): [number, number][] {
  const { minX, maxX, minY, maxY } = VACUUM.flatBounds;
  const edges: [(p: [number, number]) => boolean, (a: [number, number], b: [number, number]) => [number, number]][] = [
    [(p) => p[0] >= minX, (a, b) => [minX, a[1] + ((b[1] - a[1]) * (minX - a[0])) / (b[0] - a[0])]],
    [(p) => p[0] <= maxX, (a, b) => [maxX, a[1] + ((b[1] - a[1]) * (maxX - a[0])) / (b[0] - a[0])]],
    [(p) => p[1] >= minY, (a, b) => [a[0] + ((b[0] - a[0]) * (minY - a[1])) / (b[1] - a[1]), minY]],
    [(p) => p[1] <= maxY, (a, b) => [a[0] + ((b[0] - a[0]) * (maxY - a[1])) / (b[1] - a[1]), maxY]],
  ];
  let out = poly;
  for (const [inside, cut] of edges) {
    const src = out; out = [];
    for (let i = 0; i < src.length; i++) {
      const cur = src[i], prev = src[(i + src.length - 1) % src.length];
      if (inside(cur)) { if (!inside(prev)) out.push(cut(prev, cur)); out.push(cur); }
      else if (inside(prev)) out.push(cut(prev, cur));
    }
  }
  return out;
}

/** Minimaler LZ4-Block-Dekoder (ohne Frame-Header). */
export function lz4(src: Uint8Array, size: number): Uint8Array {
  const dst = new Uint8Array(size);
  let i = 0, o = 0;
  while (i < src.length) {
    const token = src[i++];
    let lit = token >> 4;
    if (lit === 15) { let b; do { b = src[i++]; lit += b; } while (b === 255); }
    dst.set(src.subarray(i, i + lit), o); i += lit; o += lit;
    if (i >= src.length) break;
    const off = src[i] | (src[i + 1] << 8); i += 2;
    let len = token & 15;
    if (len === 15) { let b; do { b = src[i++]; len += b; } while (b === 255); }
    len += 4;
    for (let k = 0; k < len; k++, o++) dst[o] = dst[o - off];
  }
  return dst.subarray(0, o);
}

export function toPlan(rx: number, ry: number) {
  const t = VACUUM.toPlan;
  return { x: t.ax * rx + t.bx * ry + t.cx, y: t.ay * rx + t.by * ry + t.cy };
}

/** Polygon als flaches Array x1,y1,x2,y2,... */
export function inFlatPolygon(x: number, y: number, flat: number[]) {
  const points: [number, number][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) points.push([flat[i], flat[i + 1]]);
  return inPolygon(x, y, points);
}
