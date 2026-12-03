import { describe, expect, it } from 'vitest';
import { baselineColor, boxBaseline, finishSlip } from './baseline';
import type { Task } from '../format/types';

const task = (baselineStart: string | null, baselineFinish: string | null) => ({ baselineStart, baselineFinish }) as unknown as Task;

describe('boxBaseline', () => {
  it('tar første start og siste slutt', () => {
    expect(boxBaseline([task('2027-02-01', '2027-03-01'), task('2027-01-15', '2027-02-10')])).toEqual({ start: '2027-01-15', finish: '2027-03-01' });
  });
  it('er null uten baseline', () => {
    expect(boxBaseline([task(null, null)])).toBeNull();
  });
});

describe('baselineColor', () => {
  it('bruker fyllet når det er mørkt nok', () => {
    expect(baselineColor('#7030A0', '#000000')).toBe('#7030A0');
  });
  it('bruker kanten på lyse fyll', () => {
    expect(baselineColor('#FFFF00', '#808000')).toBe('#808000');
    expect(baselineColor('#FFFFFF', null)).not.toBe('#FFFFFF');
  });
});

describe('finishSlip', () => {
  it('teller dager senere og tidligere', () => {
    expect(finishSlip('2027-03-01', '2027-03-11')).toBe(10);
    expect(finishSlip('2027-03-11', '2027-03-01')).toBe(-10);
  });
});
