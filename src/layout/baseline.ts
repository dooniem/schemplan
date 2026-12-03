// Baseline under boksene: hvilken periode baseline sa, hvilken farge streken får, og avviket mot
// datoene slik de er nå. Tegnes i render/baseline.ts.
import type { PlanFile, Task } from '../format/types';
import { derivedBorder, luminance } from './color';

/** Hvordan baseline tegnes: tynn grå klamme (standard), i boksens farge, eller med avviket markert. */
export type BaselineStyle = 'thin' | 'color' | 'deviation';
export const BASELINE_STYLES: BaselineStyle[] = ['thin', 'color', 'deviation'];

/** Senere enn baseline: rødt. Tidligere: grønt. */
export const LATE_COLOR = '#C62828';
export const EARLY_COLOR = '#2E7D32';

/** Nøklene i plan.layout.legendItems for avviket. */
export const BASELINE_KEYS = { late: '(senere enn baseline)', early: '(tidligere enn baseline)' } as const;
export const BASELINE_LEGEND = { late: 'Senere enn baseline', early: 'Tidligere enn baseline' } as const;

/** Første baseline-start og siste baseline-slutt blant aktivitetene, eller null uten baseline. */
export function boxBaseline(tasks: Task[]): { start: string; finish: string } | null {
  const start = tasks.map((t) => t.baselineStart).filter((d): d is string => !!d).sort()[0];
  const finish = tasks.map((t) => t.baselineFinish).filter((d): d is string => !!d).sort().pop();
  return start && finish && finish >= start ? { start, finish } : null;
}

/**
 * Streken i boksens farge. Lyse fyll (gult, hvitt, lys grå) synes ikke som en tynn strek på hvitt,
 * så de får kantfargen i stedet, som er mørkere i samme tone.
 */
export function baselineColor(fill: string, border: string | null): string {
  if (!/^#[0-9a-f]{3}([0-9a-f]{3})?$/i.test(fill)) return '#404040';
  return luminance(fill) > 0.45 ? (border && /^#/.test(border) ? border : derivedBorder(fill)) : fill;
}

/** Avviket i hele dager: positivt når boksen slutter senere enn baseline. */
export function finishSlip(baselineFinish: string, finish: string): number {
  return Math.round((Date.parse(`${finish}T00:00:00Z`) - Date.parse(`${baselineFinish}T00:00:00Z`)) / 86400000);
}

/** Om noen boks på arket slutter senere eller tidligere enn baseline, til forklaringen. */
export function slipKinds(file: PlanFile): { late: boolean; early: boolean } {
  const tasks = new Map(file.tasks.map((t) => [t.uid, t]));
  let late = false;
  let early = false;
  for (const l of file.lanes) {
    if (!l.shown || l.hidden) continue;
    for (const b of l.boxes) {
      if (!b.shown || b.hidden || b.header || b.spanTo || b.resolved?.isMilestone || !b.resolved?.finish) continue;
      const base = boxBaseline((b.taskIds ?? []).map((id) => tasks.get(id)).filter((t): t is Task => !!t));
      if (!base) continue;
      const d = finishSlip(base.finish, b.resolved.finish);
      if (d > 0) late = true;
      if (d < 0) early = true;
    }
  }
  return { late, early };
}
