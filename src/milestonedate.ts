// Planlagt dato eller frist på milepæler, valgt per milepæl i appen.
// Valget går foran det Project har valgt. Mangler fristen, brukes planlagt dato.
import type { Box, IsoDate, PlanFile, Task } from './format/types';

export type DateSource = 'scheduled' | 'deadline';

/** Aktivitetene bak boksen, eller null når ikke alle er milepæler (da lar appen datoene fra Project stå). */
function milestoneTasks(plan: PlanFile, b: Box): Task[] | null {
  if (b.manual || !b.resolved?.isMilestone || !b.taskIds.length) return null;
  const byUid = new Map(plan.tasks.map((t) => [t.uid, t]));
  const ts = b.taskIds.map((id) => byUid.get(id));
  return ts.every((t) => t && t.milestone && !t.summary) ? (ts as Task[]) : null;
}

/** Kan milepælen bytte mellom planlagt dato og frist? */
export const canPickDateSource = (plan: PlanFile, b: Box): boolean => !!milestoneTasks(plan, b);

/** Valget Project har for milepælen. Uten valg i Project er det planlagt dato. */
export const projectDateSource = (b: Box): DateSource => b.milestone?.dateSource ?? 'scheduled';

/** Valget som gjelder: appens valg, ellers Project sitt. */
export const dateSourceOf = (b: Box): DateSource => b.dateSource ?? projectDateSource(b);

/** Har minst én av aktivitetene en frist i Project? */
export function hasDeadline(plan: PlanFile, b: Box): boolean {
  return !!milestoneTasks(plan, b)?.some((t) => t.deadline);
}

/** Datoen milepælen får med valget. Frist uten dato i Project gir planlagt dato. */
function datesFor(ts: Task[], src: DateSource): { start: IsoDate; finish: IsoDate } {
  const ds = ts.map((t) => (src === 'deadline' && t.deadline ? t.deadline : t.finish));
  const sorted = [...ds].sort();
  return { start: sorted[0], finish: sorted[sorted.length - 1] };
}

/**
 * Setter datoen på milepælen etter valget som gjelder. Uten valg i appen står datoen fra Project urørt,
 * så milepæler appen ikke kan regne på, aldri endres.
 */
export function applyDateSource(plan: PlanFile, b: Box, force = false): void {
  if (!b.dateSource && !force) return;
  const ts = milestoneTasks(plan, b);
  if (!ts || !b.resolved) return;
  Object.assign(b.resolved, datesFor(ts, dateSourceOf(b)));
}

/** Velger planlagt dato eller frist. Samme valg som i Project lagres ikke, så milepælen følger Project igjen. */
export function setDateSource(plan: PlanFile, b: Box, src: DateSource | null): void {
  if (!src || src === projectDateSource(b)) delete b.dateSource;
  else b.dateSource = src;
  applyDateSource(plan, b, true);
}

/** Gjelder valgene i appen for alle milepæler i planen (etter oppdatering fra Project). */
export function applyDateSources(plan: PlanFile): void {
  for (const l of plan.lanes) for (const b of l.boxes) applyDateSource(plan, b);
}
