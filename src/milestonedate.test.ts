import { describe, expect, it } from 'vitest';
import { applyDateSource, canPickDateSource, hasDeadline, setDateSource } from './milestonedate';
import { mergePlans } from './merge';
import { resetBoxInPlan } from './editmodel';
import { testplan } from './test/testplaner';
import { validatePlan } from './format/validate';
import type { PlanFile } from './format/types';

const box = (p: PlanFile, id: string) => p.lanes.flatMap((l) => l.boxes).find((b) => b.id === id)!;
const task = (p: PlanFile, uid: number) => p.tasks.find((t) => t.uid === uid)!;

describe('planlagt dato eller frist på milepæler', () => {
  it('bytter til fristen og tilbake', () => {
    const p = testplan();
    task(p, 116).deadline = '2026-10-09';
    task(p, 117).deadline = '2026-10-09';
    const b = box(p, '3_3');
    expect(canPickDateSource(p, b)).toBe(true);
    setDateSource(p, b, 'deadline');
    expect(b.dateSource).toBe('deadline');
    expect(b.resolved).toMatchObject({ start: '2026-10-09', finish: '2026-10-09' });
    setDateSource(p, b, 'scheduled');
    expect(b.dateSource).toBeUndefined();
    expect(b.resolved).toMatchObject({ start: '2026-10-01', finish: '2026-10-01' });
    expect(validatePlan(JSON.stringify(p)).errors).toEqual([]);
  });

  it('bruker planlagt dato når fristen mangler, men husker valget', () => {
    const p = testplan();
    const b = box(p, '3_3');
    expect(hasDeadline(p, b)).toBe(false);
    setDateSource(p, b, 'deadline');
    expect(b.dateSource).toBe('deadline');
    expect(b.resolved!.start).toBe('2026-10-01');
  });

  it('lar vanlige bokser og egne milepæler være', () => {
    const p = testplan();
    expect(canPickDateSource(p, box(p, '1_1'))).toBe(false);
    const b = box(p, '1_1');
    b.dateSource = 'deadline';
    applyDateSource(p, b);
    expect(b.resolved!.start).toBe('2026-01-05');
  });

  it('Tilbakestill gir datoen fra Project igjen', () => {
    const p = testplan();
    task(p, 116).deadline = '2026-10-09';
    setDateSource(p, box(p, '3_3'), 'deadline');
    resetBoxInPlan(p, '3_3');
    expect(box(p, '3_3').dateSource).toBeUndefined();
    expect(box(p, '3_3').resolved!.start).toBe('2026-10-01');
  });

  it('fanger opp ny frist fra Project ved oppdatering', () => {
    const work = testplan();
    task(work, 116).deadline = '2026-10-09';
    setDateSource(work, box(work, '3_3'), 'deadline');
    expect(box(work, '3_3').resolved!.start).toBe('2026-10-01'); // 117 har ingen frist og er tidligst
    const fresh = testplan();
    task(fresh, 116).deadline = '2026-10-20';
    task(fresh, 117).deadline = '2026-10-20';
    const { plan } = mergePlans(work, fresh);
    const b = box(plan, '3_3');
    expect(b.dateSource).toBe('deadline');
    expect(b.resolved).toMatchObject({ start: '2026-10-20', finish: '2026-10-20' });
    expect(plan.plan.layout.changes?.['3_3']).toMatchObject({ kind: 'moved', start: '2026-10-01' });
  });

  it('melder ikke milepælen som flyttet når bare valget i appen skiller', () => {
    const work = testplan();
    task(work, 116).deadline = '2026-10-09';
    task(work, 117).deadline = '2026-10-09';
    setDateSource(work, box(work, '3_3'), 'deadline');
    const fresh = testplan();
    task(fresh, 116).deadline = '2026-10-09';
    task(fresh, 117).deadline = '2026-10-09';
    const { plan } = mergePlans(work, fresh);
    expect(box(plan, '3_3').resolved!.start).toBe('2026-10-09');
    expect(plan.plan.layout.changes?.['3_3']).toBeUndefined();
  });
});
