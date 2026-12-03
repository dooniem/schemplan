import { describe, expect, it } from 'vitest';
import { testplan } from '../test/testplaner';
import { computeLayout } from './layout';
import { approxMeasure } from './text';
import { validatePlan } from '../format/validate';
import { resetBox } from '../editmodel';
import { placedRotated, placedText, posOf, setPos } from './textalign';

const o = {
  orientation: 'landscape' as const,
  heightMode: 'compact' as const,
  textSizePt: 9,
  fitToSheet: true,
};
const pick = () => {
  const p = testplan();
  const lane = p.lanes.find((l) => l.shown && !l.hidden && l.boxes.some((b) => b.shown && !b.resolved?.isMilestone && b.text.trim()))!;
  const box = lane.boxes.find((b) => b.shown && !b.resolved?.isMilestone && b.text.trim())!;
  box.rotation = 0;
  return { p, box };
};
const textOf = (p: ReturnType<typeof testplan>, id: string) => {
  const it = computeLayout(p, o, approxMeasure).items.find((i) => i.id === id)!;
  if (it.kind !== 'box' || !it.text) throw new Error('ingen tekst');
  return { it, t: it.text };
};

describe('tekstjustering', () => {
  it('venstre og høyre i overskriftsboks, midtstilt uten valg', () => {
    const { p, box } = pick();
    box.header = true;
    const mid = textOf(p, box.id);
    expect(mid.t.anchor).toBe('middle');
    box.textAlign = 'left';
    const left = textOf(p, box.id);
    expect(left.t.anchor).toBe('start');
    expect(left.t.x).toBeCloseTo(left.it.x0 + 1, 0);
    box.textAlign = 'right';
    const right = textOf(p, box.id);
    expect(right.t.anchor).toBe('end');
    expect(right.t.x).toBeLessThan(right.it.x1);
    expect(right.t.x).toBeGreaterThan(mid.t.x);
  });

  it('gjelder vanlige bokser og Multi Lane, men ikke rotert tekst', () => {
    const { p, box } = pick();
    box.textAlign = 'left';
    expect(textOf(p, box.id).t.anchor).toBe('start');
    box.spanTo = p.lanes[p.lanes.length - 1].id;
    expect(textOf(p, box.id).t.anchor).toBe('start');
    delete box.spanTo;
    box.rotation = 90;
    expect(textOf(p, box.id).t.anchor).toBe('middle');
  });

  it('rotert tekst i en høyere boks: oppe, midt eller nede', () => {
    const { p, box } = pick();
    box.rotation = -90;
    box.height = 30;
    const mid = textOf(p, box.id).t.y;
    box.textAt = 'top';
    const top = textOf(p, box.id);
    box.textAt = 'bottom';
    const bottom = textOf(p, box.id);
    expect(top.t.y).toBeLessThan(mid);
    expect(bottom.t.y).toBeGreaterThan(mid);
    expect(top.t.y).toBeGreaterThan(top.it.y);
    expect(bottom.t.y).toBeLessThan(bottom.it.y + bottom.it.h);
  });

  it('valideres og fjernes av Tilbakestill', () => {
    const { p, box } = pick();
    (box as { textAlign?: string }).textAlign = 'justify';
    expect(validatePlan(JSON.parse(JSON.stringify(p))).errors.some((e) => e.includes('textAlign'))).toBe(true);
    box.textAlign = 'right';
    resetBox(box);
    expect(box.textAlign).toBeUndefined();
  });
});

describe('plassering av teksten (textPos)', () => {
  it('eldre valg leses som plassering, og setPos fjerner dem', () => {
    const { box } = pick();
    box.textAlign = 'left';
    expect(posOf(box)).toEqual({ x: 0, y: 0.5 });
    setPos(box, { x: 1, y: 1 });
    expect(box.textAlign).toBeUndefined();
    expect(box.textPos).toEqual({ x: 1, y: 1 });
    // Lik standard lagres ikke
    setPos(box, { x: 0.5, y: 0.5 });
    expect(box.textPos).toBeUndefined();
    box.spanTo = 'x';
    box.textMiddle = true;
    expect(posOf(box).y).toBe(0.5);
    setPos(box, { x: 0.5, y: 0 });
    expect(box.textMiddle).toBeUndefined();
    expect(box.textPos).toBeUndefined();
  });

  it('nederst til høyre i en høy boks, og fritt mellom punktene', () => {
    const { p, box } = pick();
    box.height = 12;
    const mid = textOf(p, box.id);
    box.textPos = { x: 1, y: 1 };
    const br = textOf(p, box.id);
    expect(br.t.anchor).toBe('end');
    expect(br.t.y).toBeGreaterThan(mid.t.y);
    box.textPos = { x: 0.25, y: 0 };
    const free = textOf(p, box.id);
    expect(free.t.anchor).toBe('middle');
    expect(free.t.x).toBeLessThan(mid.t.x);
    expect(free.t.y).toBeLessThan(mid.t.y);
  });

  it('overskriftsboks med teksten nederst blir høy nok til boksene inni', () => {
    const { p, box } = pick();
    box.header = true;
    const top = textOf(p, box.id);
    box.textPos = { x: 0.5, y: 1 };
    const bottom = textOf(p, box.id);
    expect(bottom.it.h).toBeGreaterThanOrEqual(top.it.h - 1e-6);
    expect(bottom.t.y - bottom.it.y).toBeGreaterThanOrEqual(top.t.y - top.it.y - 1e-6);
    // Midt i blir øverst eller nederst
    box.textPos = { x: 0.5, y: 0.4 };
    expect(posOf(box).y).toBe(0);
  });

  it('Multi Lane: teksten står i lanen som er valgt', () => {
    const { p, box } = pick();
    const vis = p.lanes.filter((l) => l.shown && !l.hidden);
    const at = vis.findIndex((l) => l.boxes.includes(box));
    const last = vis[vis.length - 1];
    box.spanTo = last.id;
    box.rotation = -90;
    const L0 = computeLayout(p, o, approxMeasure);
    const it0 = L0.items.find((i) => i.id === box.id)!;
    expect(it0.kind === 'box' && it0.span).toBe(true);
    box.textLane = last.id;
    box.textPos = { x: 0.5, y: 1 };
    const L = computeLayout(p, o, approxMeasure);
    const it = L.items.find((i) => i.id === box.id)!;
    const lane = L.lanes.find((l) => l.id === last.id)!;
    if (it.kind !== 'box' || !it.text) throw new Error('ingen tekst');
    expect(at).toBeGreaterThanOrEqual(0);
    // Rotert tekst har midten i y. Den står nederst i den nederste lanen, men aldri utenfor boksen.
    if (it0.kind !== 'box' || !it0.text) throw new Error('ingen tekst');
    expect(it.text.y).toBeGreaterThan(it0.text.y);
    const [, r1] = it.textRange!;
    expect(it.y + r1).toBeGreaterThan(lane.y0);
    expect(r1).toBeLessThanOrEqual(it.h + 1e-6);
    expect(it.text.y + (it.tsize!.h / 2)).toBeCloseTo(it.y + r1, 3);
  });

  it('textPos og textLane valideres og fjernes av Tilbakestill', () => {
    const { p, box } = pick();
    (box as { textPos?: unknown }).textPos = { x: 2, y: 0 };
    expect(validatePlan(JSON.parse(JSON.stringify(p))).errors.some((e) => e.includes('textPos'))).toBe(true);
    box.textPos = { x: 0, y: 1 };
    box.textLane = 'a';
    expect(validatePlan(JSON.parse(JSON.stringify(p))).errors.some((e) => e.includes('textPos'))).toBe(false);
    resetBox(box);
    expect(box.textPos).toBeUndefined();
    expect(box.textLane).toBeUndefined();
  });
});

describe('smal boks med rotert tekst', () => {
  it('teksten står midt i boksen når linjene er bredere enn boksen', () => {
    expect(placedRotated(0.5, 10, 4, 1, 6)).toBe(12);
    expect(placedRotated(0, 10, 4, 1, 6)).toBe(12);
    expect(placedRotated(0.5, 10, 20, 1, 6)).toBe(20);
    expect(placedText(0.5, 10, 4, 1, 6)).toEqual({ x: 12, anchor: 'middle' });
  });

  it('eldre planer: rotert tekst uten valg står midt i boksen, også i smale bokser', () => {
    const { p, box } = pick();
    box.rotation = -90;
    box.text = 'Gulvbehandling og mer tekst';
    const { it, t } = textOf(p, box.id);
    expect(t.x).toBeCloseTo(it.x0 + (it.x1 - it.x0 - (it.tsize?.inset ?? 0)) / 2, 6);
  });
});
