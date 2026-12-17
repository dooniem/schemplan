import { describe, expect, it } from 'vitest';
import { testplan } from '../test/testplaner';
import { computeLayout, type BoxItem } from './layout';
import { approxMeasure } from './text';
import { colSide, placeCallout, setCalloutPlace, sideCol } from './calloutplace';

const o = {
  orientation: 'landscape' as const,
  heightMode: 'compact' as const,
  textSizePt: 9,
  fitToSheet: true,
};
const pick = () => {
  const p = testplan();
  const vis = p.lanes.filter((l) => l.shown && !l.hidden);
  const lane = vis.find((l, i) => i < vis.length - 2 && l.boxes.some((b) => b.shown && !b.resolved?.isMilestone && b.text.trim()))!;
  const box = lane.boxes.find((b) => b.shown && !b.resolved?.isMilestone && b.text.trim())!;
  box.rotation = -90;
  box.spanTo = vis[vis.length - 1].id;
  return { p, box, vis };
};
const itemOf = (p: ReturnType<typeof testplan>, id: string) => {
  const L = computeLayout(p, o, approxMeasure);
  const it = L.items.find((i) => i.id === id)!;
  if (it.kind !== 'box') throw new Error('ikke boks');
  return { L, it };
};
const mid = (it: BoxItem) => it.callout!.box.y + it.callout!.box.h / 2;

describe('callout på Multi Lane-bokser', () => {
  it('ingen callout uten valg, også med * fra Project, men callout når Vis er På', () => {
    const { p, box } = pick();
    expect(itemOf(p, box.id).it.callout).toBeNull();
    box.text = '*' + box.text;
    expect(itemOf(p, box.id).it.callout).toBeNull();
    box.callout = 'on';
    const { it } = itemOf(p, box.id);
    expect(it.span).toBe(true);
    expect(it.callout).not.toBeNull();
    expect(it.text).toBeNull();
  });

  it('callouten og streken fra boksen følger høyden og siden som er valgt', () => {
    const { p, box } = pick();
    box.callout = 'on';
    box.calloutSide = 'right';
    const top = itemOf(p, box.id).it;
    expect(top.callout!.box.x).toBeGreaterThanOrEqual(top.x1);
    expect(top.callout!.box.y).toBeCloseTo(top.y, 5);
    setCalloutPlace(box, { x: 0, y: 1 });
    expect(box.calloutSide).toBe('left');
    const low = itemOf(p, box.id).it;
    expect(low.callout!.box.x + low.callout!.box.w).toBeLessThanOrEqual(low.x0);
    // Nederst i boksen, og utspringet inne i boksen står ved callouten
    expect(low.callout!.box.y + low.callout!.box.h).toBeCloseTo(low.y + low.h, 5);
    expect(Math.abs(low.callout!.leader[1] - mid(low))).toBeLessThan(low.callout!.box.h);
    expect(low.callout!.leader[low.callout!.leader.length - 1]).toBeCloseTo(mid(low), 5);
    setCalloutPlace(box, { x: 0.5, y: 0.5 });
    expect(box.calloutSide).toBeUndefined();
  });

  it('callouten står i lanen som er valgt', () => {
    const { p, box, vis } = pick();
    box.callout = 'on';
    const last = vis[vis.length - 1];
    box.textLane = last.id;
    box.textPos = { x: 0.5, y: 0 };
    const { L, it } = itemOf(p, box.id);
    const lane = L.lanes.find((l) => l.id === last.id)!;
    expect(it.callout!.box.y).toBeGreaterThanOrEqual(lane.y0 - 1e-6);
    expect(it.callout!.box.y).toBeLessThan(lane.y1);
  });

  it('vanlig høy boks: callouten i midten som før uten valg, øverst når det er valgt', () => {
    const p = testplan();
    const box = p.lanes.flatMap((l) => l.boxes).find((b) => b.shown && !b.resolved?.isMilestone && b.text.trim())!;
    box.rotation = 0;
    box.callout = 'on';
    box.height = 6;
    const a = itemOf(p, box.id).it;
    expect(mid(a)).toBeCloseTo(a.y + a.h / 2, 5);
    box.textPos = { x: 0.5, y: 0 };
    const b = itemOf(p, box.id).it;
    expect(b.callout!.box.y).toBeCloseTo(b.y, 5);
  });
});

describe('placeCallout', () => {
  it('flytter tekst, boks og strek, og strekker streken rundt midten', () => {
    const c = { box: { x: 0, y: 0, w: 5, h: 2 }, text: { x: 0, y: 1, lines: [], size: 1, color: '#000', anchor: 'start' as const }, leader: [0, 1.24, 1, 0.8, 2, 1] };
    placeCallout(c, 0, 2, 0, 10, 1);
    expect(c.box.y).toBe(8);
    expect(c.text.y).toBe(9);
    expect(c.leader[5]).toBeCloseTo(9);
    expect(c.leader[1]).toBeCloseTo(9.24);
  });
  it('kolonnen i rutenettet er siden', () => {
    expect(colSide(0)).toBe('left');
    expect(colSide(0.5)).toBe('auto');
    expect(colSide(1)).toBe('right');
    expect(sideCol(undefined)).toBe(0.5);
    expect(sideCol('left')).toBe(0);
  });
});
