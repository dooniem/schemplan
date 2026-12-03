import { describe, expect, it } from 'vitest';
import { anonymizePlan, scrambler } from './anonymize';
import { testplan } from './test/testplaner';
import { validatePlan } from './format/validate';
import { computeLayout } from './layout/layout';
import { approxMeasure } from './layout/text';
import type { PlanFile } from './format/types';

const PH = 'data:image/png;base64,UExBU1M=';
const deps = { placeholder: () => PH, renderNote: () => ({ data: PH, px: [300, 100] as [number, number] }) };
const shape = (s: string) => s.replace(/\p{Lu}/gu, 'A').replace(/\p{Ll}/gu, 'a').replace(/\d/g, '0');

function rik(): PlanFile {
  const p = testplan();
  const b = p.lanes[0].boxes[0];
  b.text = 'Støp dekke|akse 1–4';
  b.textColors = [{ from: 0, to: 4, color: '#FF0000' }];
  b.comment = { text: 'Ring Ola\n[ ] bestille\n[x] avklart', images: [{ data: 'data:image/png;base64,SEVNTUVMSUc=', w: 800, h: 600 }] };
  p.plan.layout.tradeColors = { Betong: { fill: '#123456' } };
  p.plan.layout.legendItems = { Elektro: { text: 'Strøm' }, '(ferie)': { text: 'Fellesferie' } };
  p.plan.layout.headerRight = 'Byggherre AS';
  p.plan.layout.logo = { data: 'data:image/png;base64,TE9HTw==', aspect: 2 };
  p.plan.layout.laneGroups = [{ id: 'g1', name: 'Felt A', fill: '#DDDDDD', lanes: ['1', '2'] }];
  p.plan.layout.images = [
    { id: 'i1', data: 'data:image/png;base64,QklMREU=', px: [1200, 800], x: 0.5, y: 0.5, w: 0.1, h: 0.0667, rotation: 0 },
    { id: 'n1', data: 'data:image/png;base64,Tk9URQ==', px: [200, 100], x: 0.3, y: 0.3, w: 0.04, h: 0.02, rotation: 0, note: { text: 'Hemmelig\nnotat', sizePt: 12 } },
  ];
  return p;
}

describe('anonymisert kopi', () => {
  it('bytter bokstaver og sifre, men beholder lengde, linjeskift og tegnsetting', () => {
    const t = scrambler(() => 0.42);
    const s = '*Støp dekke|akse 1–4\nNy linje';
    const out = t(s);
    expect(out).not.toBe(s);
    expect(out.length).toBe(s.length);
    expect(shape(out)).toBe(shape(s));
    expect(t(s)).toBe(out);
  });

  it('beholder gjøremålene i kommentarer', () => {
    const out = scrambler()('Ring Ola\n[ ] bestille\n[x] avklart');
    expect(out).toMatch(/\n\[ \] \w+\n\[x\] \w+$/);
  });

  it('fjerner all tekst og alle bilder, og planen er fortsatt gyldig', () => {
    const før = rik();
    const p = anonymizePlan(structuredClone(før), deps);
    expect(validatePlan(p).errors).toEqual([]);
    expect(p.anonymized).toBe(true);
    const json = JSON.stringify(p);
    for (const ord of ['Støp', 'Ola', 'bestille', 'Betong', 'Elektro', 'Strøm', 'Fellesferie', 'Byggherre', 'Felt A', 'Hemmelig', 'Eksempelplan', 'Loremipsumdol', 'SEVNTUVMSUc', 'TE9HTw', 'QklMREU', 'Tk9URQ'])
      expect(json).not.toContain(ord);
    // Nøkler i parentes står
    expect(p.plan.layout.legendItems!['(ferie)']).toBeDefined();
    expect(p.colors.some((c) => c.name === '(none)')).toBe(true);
  });

  it('fagnavnene byttes likt overalt', () => {
    const p = anonymizePlan(rik(), deps);
    const betong = Object.keys(p.plan.layout.tradeColors!)[0];
    expect(p.colors.map((c) => c.name)).toContain(betong);
    const boxTrades = new Set(p.lanes.flatMap((l) => l.boxes.map((b) => b.resolved?.trade)));
    for (const t of boxTrades) expect(p.colors.map((c) => c.name)).toContain(t);
    const taskTrades = new Set(p.tasks.map((t) => t.trade).filter((t) => t !== null));
    for (const t of taskTrades) expect(p.colors.map((c) => c.name)).toContain(t);
  });

  it('beholder datoer, farger, størrelser og bildeplassering', () => {
    const før = rik();
    const p = anonymizePlan(structuredClone(før), deps);
    const dates = (x: PlanFile) => x.lanes.flatMap((l) => l.boxes.map((b) => [b.id, b.resolved?.start, b.resolved?.finish, b.height, b.top, b.fill]));
    expect(dates(p)).toEqual(dates(før));
    expect(p.lanes[0].boxes[0].textColors).toEqual(før.lanes[0].boxes[0].textColors);
    const [bilde, note] = p.plan.layout.images!;
    expect(bilde).toMatchObject({ x: 0.5, y: 0.5, w: 0.1, px: [1200, 800], data: PH });
    // Friteksten er tegnet på nytt i samme skala: 200 px var 0,04, så 300 px blir 0,06
    expect(note.w).toBeCloseTo(0.06);
    expect(note.h).toBeCloseTo(0.02);
    expect(note.note!.text).toMatch(/^\w{8}\n\w{5}$/);
    expect(p.plan.layout.logo!.aspect).toBe(2);
  });

  it('kan legges ut som før', () => {
    const p = anonymizePlan(rik(), deps);
    const L = computeLayout(p, { orientation: 'landscape', heightMode: 'fill', textSizePt: 9, fitToSheet: true }, approxMeasure);
    expect(L.items.length).toBeGreaterThan(0);
  });
});

describe('like brede ord', () => {
  // Grov skrift der smale og brede bokstaver har ulik bredde
  const widthOf = (s: string) => [...s].reduce((w, c) => w + ('iltfjrI'.includes(c) ? 0.3 : 'mwMW'.includes(c) ? 0.9 : 0.55), 0);
  it('velger ord som er like brede som originalen', () => {
    const t = scrambler(Math.random, widthOf);
    for (const s of ['Støp dekke akse 1–4', 'Montering av himling', 'MMM iii Wwl']) {
      const out = t(s);
      expect(out.length).toBe(s.length);
      expect(widthOf(out)).toBeCloseTo(widthOf(s), 1);
    }
  });
});

describe('behold bildene', () => {
  it('bytter teksten, men lar bilder, logo og kommentarbilder stå', () => {
    const før = rik();
    const p = anonymizePlan(structuredClone(før), { ...deps, keepImages: true });
    expect(p.plan.layout.images![0].data).toBe(før.plan.layout.images![0].data);
    expect(p.plan.layout.logo!.data).toBe(før.plan.layout.logo!.data);
    expect(p.lanes[0].boxes[0].comment!.images![0].data).toBe(før.lanes[0].boxes[0].comment!.images![0].data);
    // Friteksten er tekst og byttes likevel
    expect(p.plan.layout.images![1].note!.text).not.toBe('Hemmelig\nnotat');
    expect(JSON.stringify(p)).not.toContain('Støp');
  });
});
