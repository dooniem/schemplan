import { describe, expect, it } from 'vitest';
import { testplan } from '../test/testplaner';
import { computeLayout } from './layout';
import { approxMeasure, PT_TO_MM } from './text';
import { calendarPt, calendarStandardPt, inCalendar } from './calendartext';
import { validatePlan } from '../format/validate';

describe('kalenderens tekststørrelse', () => {
  it('følger planens tekst, men krymper ikke under minste tekststørrelse', () => {
    // Planen får plass med valgt tekst: som før, 0,9 × teksten
    expect(calendarStandardPt(9, 9, 6)).toBeCloseTo(8.1);
    // Krympet, men ikke under minimum: som før
    expect(calendarStandardPt(7, 9, 6)).toBeCloseTo(6.3);
    // Krympet under minimum for å få plass: kalenderen stopper ved 0,9 × minimum
    expect(calendarStandardPt(4.25, 24, 10)).toBeCloseTo(9);
    // Minimum over valgt tekst gir aldri større kalender enn valgt tekst
    expect(calendarStandardPt(5, 5, 10)).toBeCloseTo(4.5);
  });

  it('egen størrelse går foran standarden og holdes innenfor grensene', () => {
    expect(calendarPt(undefined, 8.1)).toBeCloseTo(8.1);
    expect(calendarPt(12, 8.1)).toBe(12);
    expect(calendarPt(100, 8.1)).toBe(24);
  });

  it('treffer bare radene i kalenderen og innenfor planen', () => {
    const rows = [[{ y: 10, h: 3 }, { y: 13, h: 3 }], [{ y: 200, h: 3 }]];
    expect(inCalendar(rows, 20, 400, { x: 50, y: 12 })).toBe(true);
    expect(inCalendar(rows, 20, 400, { x: 50, y: 201 })).toBe(true);
    expect(inCalendar(rows, 20, 400, { x: 50, y: 100 })).toBe(false);
    expect(inCalendar(rows, 20, 400, { x: 10, y: 12 })).toBe(false);
  });

  it('planen tegnes med valgt størrelse, og kalenderen blir høyere', () => {
    const p = testplan();
    const opts = { orientation: 'landscape', heightMode: 'fill', textSizePt: 9, fitToSheet: false, style: 'ny' } as const;
    const A = computeLayout(p, opts, approxMeasure);
    expect(A.calendarPt).toBeCloseTo(A.calendarBasePt);
    expect(A.calendarTop.some((r) => Math.abs(r.size / PT_TO_MM - A.calendarPt) < 1e-6)).toBe(true);
    p.plan.layout.calendarTextSize = 14;
    expect(validatePlan(p).errors).toEqual([]);
    const B = computeLayout(p, opts, approxMeasure);
    expect(B.calendarPt).toBe(14);
    expect(B.calendarTop.some((r) => Math.abs(r.size / PT_TO_MM - 14) < 1e-6)).toBe(true);
    expect(B.plot.y0).toBeGreaterThan(A.plot.y0);
    p.plan.layout.calendarTextSize = 50;
    expect(validatePlan(p).errors.some((e) => e.includes('calendarTextSize'))).toBe(true);
  });
});

describe('ulik størrelse øverst og nederst', () => {
  it('nederst følger øverst, til den får egen størrelse', () => {
    const p = testplan();
    p.plan.calendar.bottomCalendar = true;
    const opts = { orientation: 'landscape', heightMode: 'fill', textSizePt: 9, fitToSheet: false, style: 'ny', showBottomCalendar: true } as const;
    p.plan.layout.calendarTextSize = 12;
    const A = computeLayout(p, opts, approxMeasure);
    expect(A.calendarBottomPt).toBeCloseTo(12);
    p.plan.layout.calendarBottomTextSize = 8;
    expect(validatePlan(p).errors).toEqual([]);
    const B = computeLayout(p, opts, approxMeasure);
    expect(B.calendarPt).toBeCloseTo(12);
    expect(B.calendarBottomPt).toBeCloseTo(8);
    expect(B.calendarBottom.some((r) => Math.abs(r.size / PT_TO_MM - 8) < 1e-6)).toBe(true);
    // Lavere kalender nederst gir mer plass til planen
    expect(B.plot.y1).toBeGreaterThan(A.plot.y1);
    p.plan.layout.calendarBottomTextSize = 2;
    expect(validatePlan(p).errors.some((e) => e.includes('calendarBottomTextSize'))).toBe(true);
  });
});
