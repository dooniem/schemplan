import { describe, expect, it } from 'vitest';
import { centerOf, posAt, spanRooms } from './textmove';
import type { BoxItem, LaneLayout } from './layout/layout';

const room = { x0: 0, x1: 100, y0: 0, y1: 50 };
const size = { w: 20, h: 10 };

describe('flytt teksten', () => {
  it('midten av tekstfeltet for de ni punktene', () => {
    expect(centerOf(room, size, { x: 0, y: 0 })).toEqual({ x: 10, y: 5 });
    expect(centerOf(room, size, { x: 0.5, y: 0.5 })).toEqual({ x: 50, y: 25 });
    expect(centerOf(room, size, { x: 1, y: 1 })).toEqual({ x: 90, y: 45 });
  });

  it('flyttes fritt, men trekkes til et punkt når den er nær', () => {
    const keep = { x: 0.5, y: 0.5 };
    // 2 mm fra høyre kant og 3 mm fra bunnen, med tiltrekning på 2 mm
    expect(posAt(room, size, 88, 42, keep, 2)).toEqual({ x: 1, y: 0.925 });
    expect(posAt(room, size, 30, 25, keep, 2)).toEqual({ x: 0.25, y: 0.5 });
    // Uten tiltrekning (Alt)
    expect(posAt(room, size, 49, 25, keep, 0)).toEqual({ x: 0.488, y: 0.5 });
    // Utenfor boksen: helt i kanten
    expect(posAt(room, size, -50, 999, keep, 0)).toEqual({ x: 0, y: 1 });
  });

  it('beholder plasseringen der det ikke er plass å flytte', () => {
    expect(posAt({ ...room, x1: 20 }, size, 0, 45, { x: 0.3, y: 0 }, 2)).toEqual({ x: 0.3, y: 1 });
  });

  it('Multi Lane: ett område per lane boksen går gjennom, uten luften i kanten', () => {
    const it = { kind: 'box', id: 'b', x0: 10, x1: 20, y: 12, h: 70, tsize: { w: 4, h: 15, inset: 2 } } as BoxItem;
    const lanes = [
      { id: 'a', y0: 0, y1: 40, top: 1 },
      { id: 'b', y0: 40, y1: 80, top: 41 },
      { id: 'c', y0: 80, y1: 120, top: 81 },
    ] as LaneLayout[];
    const r = spanRooms(it, lanes);
    expect(r.map((x) => x.lane)).toEqual(['a', 'b', 'c']);
    expect(r[0]).toMatchObject({ x0: 10, x1: 18, y0: 12, y1: 39 });
    expect(r[1]).toMatchObject({ y0: 41, y1: 79 });
    expect(r[2]).toMatchObject({ y0: 81, y1: 82 });
  });
});
