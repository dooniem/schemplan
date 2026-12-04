import { describe, expect, it } from 'vitest';
import { itemAt } from './hittest';
import type { BoxItem, Item, MilestoneItem } from './layout/layout';

const box = (id: string, x0: number, x1: number, y: number, h: number, extra: Partial<BoxItem> = {}): Item =>
  ({ kind: 'box', id, x0, x1, y, h, callout: null, ...extra }) as BoxItem;
const ms = (id: string, x: number, y: number, label: { x: number; y: number; w: number; h: number }): Item =>
  ({ kind: 'milestone', id, x, y, size: 2.4, labelBox: label }) as MilestoneItem;
// 3 skjermpunkter per mm
const PX = 1 / 3;

describe('itemAt', () => {
  it('teksten til en milepæl går foran symbolet til en milepæl like ved', () => {
    // A har tekst til høyre for symbolet, B står rett under, nær teksten til A
    const a = ms('A', 10, 10, { x: 11.5, y: 8.8, w: 20, h: 4 });
    const b = ms('B', 16, 14.5, { x: 17.5, y: 13.3, w: 10, h: 4 });
    expect(itemAt([a, b], { x: 16, y: 12.5 }, PX, null)).toBe('A');
    // Rett på symbolet (innenfor 2 punkter) vinner fortsatt symbolet
    expect(itemAt([a, b], { x: 16, y: 13.4 }, PX, null)).toBe('B');
  });

  it('like ved et milepælssymbol utenfor all tekst treffer milepælen', () => {
    const b = ms('B', 16, 14.5, { x: 17.5, y: 13.3, w: 10, h: 4 });
    expect(itemAt([b], { x: 13.5, y: 14.5 }, PX, null)).toBe('B');
  });

  it('den minste boksen vinner, og overskriftsboksen bare når ingenting annet er der', () => {
    const big = box('stor', 0, 100, 0, 20, { header: true });
    const small = box('liten', 10, 20, 5, 4);
    expect(itemAt([big, small], { x: 15, y: 6 }, PX, null)).toBe('liten');
    expect(itemAt([big, small], { x: 50, y: 6 }, PX, null)).toBe('stor');
  });

  it('slingringsmonnet velger nærmeste, og valgt boks vinner', () => {
    const a = box('a', 0, 10, 0, 4);
    const b = box('b', 0, 10, 4.5, 4);
    expect(itemAt([a, b], { x: 5, y: 4.3 }, PX, null)).toBe('b');
    expect(itemAt([a, b], { x: 5, y: 4.3 }, PX, 'a')).toBe('a');
    expect(itemAt([a, b], { x: 5, y: 20 }, PX, null)).toBe(null);
  });

  it('elementet under markøren spørres bare når ingen regel treffer', () => {
    const a = box('a', 0, 10, 0, 4);
    expect(itemAt([a], { x: 5, y: 2 }, PX, null, () => 'x')).toBe('a');
    expect(itemAt([a], { x: 50, y: 50 }, PX, null, () => 'x')).toBe('x');
  });
});
