import { describe, expect, it } from 'vitest';
import { baselineAt } from './baselinehover';
import type { ProgressMark } from './layout/layout';

const mark = (id: string, y: number, x0: number, x1: number): ProgressMark => ({ id, x0: 10, x1: 50, y, h: 5, done: null, xDone: 10, base: { x0, x1, start: '2027-01-01', finish: '2027-02-01', color: '#404040', slip: null } });

describe('baselineAt', () => {
  const marks = [mark('a', 10, 20, 60), mark('b', 20, 0, 30)];
  it('finner streken under boksen', () => {
    expect(baselineAt(marks, 40, 15.45)?.id).toBe('a');
    expect(baselineAt(marks, 5, 25.6)?.id).toBe('b');
  });
  it('treffer ikke utenfor streken', () => {
    expect(baselineAt(marks, 70, 15.45)).toBeNull();
    expect(baselineAt(marks, 40, 12)).toBeNull();
  });
  it('hopper over bokser uten baseline', () => {
    expect(baselineAt([{ ...marks[0], base: null }], 40, 15.45)).toBeNull();
  });
});
