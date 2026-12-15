import { describe, expect, it } from 'vitest';
import { inFlatPolygon, lz4, readTrace, readZones } from './vacuum-map';

describe('lz4', () => {
  it('entpackt Literale und Wiederholungen', () => {
    // Token 0x31: 3 Literale, Match 1+4; Versatz 3; danach letzte Literale
    const packed = new Uint8Array([0x31, 1, 2, 3, 3, 0, 0x10, 9]);
    expect([...lz4(packed, 9)]).toEqual([1, 2, 3, 1, 2, 3, 1, 2, 9]);
  });
});

describe('Kartendatei', () => {
  it('uebersteht kaputte Daten', () => {
    expect(readTrace('kein base64!')).toEqual([]);
    expect(readZones('kein base64!')).toEqual([]);
  });
  it('laesst Fahrten weg und trennt gewischt von nur gesaugt', () => {
    // Flags: Fahrt, Bahn mit Mopp, Bahn mit Mopp, Bahn auf Teppich, Fahrt, Rand mit Mopp, Bahn mit Mopp
    const flags = [0x80, 0x0a, 0x0a, 0x08, 0x80, 0x02, 0x0a];
    const segs = readTrace(trace(flags));
    expect(segs.map((s) => [s.dry, s.points.length])).toEqual([[false, 2], [true, 2], [false, 2]]);
  });
  it('zeigt ohne Wischen alles als normale Linie', () => {
    const segs = readTrace(trace([0x08, 0x08, 0x80, 0x00, 0x08]));
    expect(segs.map((s) => s.dry)).toEqual([false, false]);
  });
  it('liest Sperrzonen und beschraenkt sie auf die Wohnung', () => {
    const zones = readZones(btoa('7,0,350,500,350,520,370,520,370,500;'));
    expect(zones).toHaveLength(1);
    expect(zones[0].id).toBe(7);
    expect(zones[0].points.length).toBeGreaterThanOrEqual(3);
  });
});

describe('inFlatPolygon', () => {
  it('erkennt innen und aussen', () => {
    const square = [0, 0, 10, 0, 10, 10, 0, 10];
    expect(inFlatPolygon(5, 5, square)).toBe(true);
    expect(inFlatPolygon(15, 5, square)).toBe(false);
  });
});

/** Kartenfeld mit Punkten 400/400, 401/400, ... und den Flags; LZ4 nur als Literale */
function trace(flags: number[]) {
  const raw: number[] = [];
  flags.forEach((f, i) => raw.push(400 + i & 255, (400 + i) >> 8, 144, 1, 0, 0, f));
  const n = raw.length - 15;
  const block = [0xf0, ...(n >= 255 ? [255, n - 255] : [n]), ...raw];
  return btoa(JSON.stringify({ trace: btoa(String.fromCharCode(...block)), lz4Len: raw.length }));
}
