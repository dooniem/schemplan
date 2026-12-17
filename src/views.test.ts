import { describe, expect, it } from 'vitest';
import type { PlanImage } from './format/types';
import { addView, addViewPerGroup, addViewPerLane, applyView, removeView, stepView, updateView, usableViews, viewFileTag, viewLanes, viewsOf } from './views';
import { createLaneGroup } from './lanegroup';
import { mergePlans } from './merge';
import { validatePlan } from './format/validate';
import { computeLayout } from './layout/layout';
import { approxMeasure } from './layout/text';
import { testplan } from './test/testplaner';

const opts = { orientation: 'landscape' as const, heightMode: 'fill' as const, textSizePt: 9, fitToSheet: true };

describe('visninger', () => {
  it('tegner bare lanene i visningen, uten å endre planen', () => {
    const p = testplan();
    const v = addView(p, 'Område 1', ['3', '1']);
    expect(viewLanes(p, v)).toEqual(['1', '3']);
    const shown = applyView(p, v);
    expect(p.lanes.every((l) => !l.hidden)).toBe(true);
    const L = computeLayout(shown, opts, approxMeasure);
    expect(L.lanes.map((l) => l.id)).toEqual(['1', '3']);
    expect(shown.plan.layout.title).toBe(`${p.plan.title} – Område 1`);
    expect(validatePlan(JSON.stringify(p)).errors).toEqual([]);
  });

  it('tar bort bilder festet til lanes utenfor visningen, men beholder dem i lanene og de uten feste', () => {
    const p = testplan();
    const img = (id: string, lane?: string) => ({ id, data: 'data:image/png;base64,AAAA', px: [10, 10], x: 0.5, y: 0.5, w: 0.1, h: 0.1, rotation: 0, ...(lane ? { lane: { id: lane, v: 0.5 } } : {}) });
    p.lanes[2].mergedInto = '1';
    p.plan.layout.images = [img('i1', '1'), img('i2', '2'), img('i3'), img('i4', '3')] as unknown as PlanImage[];
    const v = addView(p, 'En', ['1']);
    expect(applyView(p, v).plan.layout.images!.map((i) => i.id)).toEqual(['i1', 'i3', 'i4']);
    expect(p.plan.layout.images).toHaveLength(4);
    // Valgte visninger går foran lanefestet
    const w = addView(p, 'To', ['2']);
    p.plan.layout.images![0].views = [w.id];
    p.plan.layout.images![2].views = [];
    expect(applyView(p, v).plan.layout.images!.map((i) => i.id)).toEqual(['i4']);
    expect(applyView(p, w).plan.layout.images!.map((i) => i.id)).toEqual(['i1', 'i2']);
    removeView(p, w.id);
    expect(p.plan.layout.images![0].views).toEqual([]);
    expect(validatePlan(JSON.stringify(p)).errors).toEqual([]);
  });

  it('hopper over lanes som er borte eller skjult, og en tom visning tegner hele planen', () => {
    const p = testplan();
    const v = addView(p, 'Tom', ['finnes-ikke']);
    expect(usableViews(p)).toEqual([]);
    expect(applyView(p, v)).toBe(p);
    p.lanes[1].hidden = true;
    const w = addView(p, 'To', ['1', '2']);
    expect(viewLanes(p, w)).toEqual(['1']);
  });

  it('én per lane og én per lanegruppe, uten dobbelt opp', () => {
    const p = testplan();
    const n = addViewPerLane(p);
    expect(n).toBe(p.lanes.length);
    expect(addViewPerLane(p)).toBe(0);
    const q = testplan();
    createLaneGroup(q, '4', '5')!.name = 'Bygg B';
    createLaneGroup(q, '1', '2')!.name = 'Bygg A';
    expect(addViewPerGroup(q)).toBe(2);
    expect(viewsOf(q).map((v) => [v.name, v.lanes])).toEqual([['Bygg A', ['1', '2']], ['Bygg B', ['4', '5']]]);
  });

  it('endrer, flytter og sletter', () => {
    const p = testplan();
    const a = addView(p, 'A', ['1']);
    const b = addView(p, 'B', ['2']);
    updateView(p, a.id, { name: 'A2', lanes: ['1', '3'] });
    stepView(p, b.id, -1);
    expect(viewsOf(p).map((v) => v.name)).toEqual(['B', 'A2']);
    removeView(p, a.id);
    removeView(p, b.id);
    expect(p.plan.layout.views).toBeUndefined();
  });

  it('filnavnet tåler tegn som ikke er lov i filnavn', () => {
    expect(viewFileTag({ id: 'x', name: 'Bygg A / B|2', lanes: [] })).toBe('Bygg-A-B-2');
    expect(viewFileTag({ id: 'x', name: '  ', lanes: [] })).toBe('visning');
  });

  it('overlever «Oppdater fra Project»', () => {
    const work = testplan();
    addView(work, 'Område 1', ['2', '3']);
    const { plan } = mergePlans(work, testplan());
    expect(viewsOf(plan).map((v) => v.lanes)).toEqual([['2', '3']]);
  });
});
