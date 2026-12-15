import { VACUUM } from '../core/config';
import { inPolygon } from '../shared/utils/geometry';

/**
 * Kartendatei des Saugroboters fuer die Demo, im selben Format wie aus der Xiaomi-Cloud (vacuum.service.ts liest sie):
 * Position, Station, Fahrtverlauf (LZ4-Block), Raeume und Sperrzonen. Mit VACUUM.toPlan der Demo ist eine
 * Karteneinheit zwei Punkte im Grundriss, die Achsen sind wie beim echten Roboter vertauscht.
 */
const toRaw = (x: number, y: number) => ({ x: Math.round(x / 2), y: Math.round(y / 2) });

/** Bahnen durch die gewaehlten Raeume, mit Abstand zu den Waenden; zwischen den Raeumen eine Fahrt ohne Reinigung */
export function cleaningRoute(roomIds: number[]): { x: number; y: number; travel: boolean }[] {
  const route: { x: number; y: number; travel: boolean }[] = [];
  for (const id of roomIds) {
    const room = VACUUM.rooms.find((r) => r.id === id);
    if (!room) continue;
    const xs = room.area.map((p) => p[0]); const ys = room.area.map((p) => p[1]);
    const [x0, x1, y0, y1] = [Math.min(...xs) + 22, Math.max(...xs) - 22, Math.min(...ys) + 22, Math.max(...ys) - 22];
    let first = true;
    let flip = false;
    for (let y = y0; y <= y1; y += 26) {
      const lane: [number, number][] = [];
      for (let x = x0; x <= x1; x += 14) if (inPolygon(x, y, room.area)) lane.push([x, y]);
      if (flip) lane.reverse();
      flip = !flip;
      for (const [x, yy] of lane) { route.push({ x, y: yy, travel: first }); first = false; }
    }
  }
  return route;
}

function u16(view: DataView, at: number, v: number) { view.setUint16(at, Math.max(0, Math.min(65535, v)), true); }

/** LZ4-Block nur aus Literalen: das reicht dem Dekoder in vacuum-map.ts */
function lz4Literals(data: Uint8Array): Uint8Array {
  const out: number[] = [];
  let lit = data.length;
  out.push((lit >= 15 ? 15 : lit) << 4);
  if (lit >= 15) { lit -= 15; while (lit >= 255) { out.push(255); lit -= 255; } out.push(lit); }
  return Uint8Array.from([...out, ...data]);
}

function b64(bytes: Uint8Array) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}

export function mapFile(pos: { x: number; y: number } | null, trace: { x: number; y: number; travel: boolean }[], mop: boolean) {
  const dock = toRaw(VACUUM.dock.x, VACUUM.dock.y);
  const raw = new Uint8Array(trace.length * 7);
  const view = new DataView(raw.buffer);
  trace.forEach((p, i) => {
    const r = toRaw(p.x, p.y);
    // a (u16) = Grundriss x / 2, b (u16) = Grundriss y / 2, dann Winkel und Flag
    u16(view, i * 7, r.x); u16(view, i * 7 + 2, r.y);
    raw[i * 7 + 6] = p.travel ? 0x80 : 0x08 | (mop ? 0x02 : 0);
  });
  const here = pos ? toRaw(pos.x, pos.y) : dock;
  const polygons = VACUUM.rooms.map((r) => ({ id: r.id, data: r.area.flatMap(([x, y]) => [y / 2, x / 2]) }));
  // Sperrzone unter dem Esstisch (Stuhlbeine)
  const zone = [[368, 138], [512, 138], [512, 222], [368, 222]].flatMap(([x, y]) => [x / 2, y / 2]).join(',');
  return {
    fields: [
      btoa(JSON.stringify({ chargePos: JSON.stringify({ x: dock.x, y: dock.y }) })),
      trace.length ? btoa(JSON.stringify({ trace: b64(lz4Literals(raw)), lz4Len: raw.length })) : '',
      JSON.stringify({ x: here.x, y: here.y }),
      JSON.stringify(VACUUM.rooms.map((r) => ({ name: r.name, room_id: r.id }))),
      btoa(`1,0,${zone};`),
      polygons,
    ],
  };
}
