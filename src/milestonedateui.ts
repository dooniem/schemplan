// Valget mellom planlagt dato og frist i panelet for en milepæl fra Project.
import type { Box, PlanFile } from './format/types';
import { findBox } from './editmodel';
import { formatLong } from './layout/dates';
import { canPickDateSource, dateSourceOf, hasDeadline, projectDateSource, setDateSource, type DateSource } from './milestonedate';

export interface DateSourceKit {
  el: <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string>, text?: string) => HTMLElementTagNameMap[K];
  section: (title: string) => HTMLElement;
  segmented: <T extends string | number>(label: string, value: T, options: [T, string][], onPick: (v: T) => void) => HTMLElement;
  lockedRow: (text: string, button: string, title: string, onClick: () => void) => HTMLElement;
  commit: (fn: (pl: PlanFile) => void) => void;
}

const WORD: Record<DateSource, string> = { scheduled: 'planlagt dato', deadline: 'frist' };

/** Seksjonen «Dato» for en milepæl, eller ingenting når appen ikke kan regne datoen selv. */
export function dateSourceSection(k: DateSourceKit, plan: PlanFile, b: Box): void {
  if (!canPickDateSource(plan, b)) return;
  const set = (v: DateSource | null) =>
    k.commit((pl) => {
      const x = findBox(pl, b.id);
      if (x) setDateSource(pl, x, v);
    });
  const now = dateSourceOf(b);
  const sd = k.section('Dato');
  sd.append(
    k.segmented<DateSource>('Bruker', now, [['scheduled', 'Planlagt'], ['deadline', 'Frist']], (v) => set(v)),
  );
  const deadlines = plan.tasks.filter((t) => b.taskIds.includes(t.uid) && t.deadline).map((t) => t.deadline!);
  if (now === 'deadline' && !hasDeadline(plan, b))
    sd.append(k.el('p', { class: 'hint' }, 'Milepælen har ingen frist i Project, så planlagt dato brukes. Får den en frist, brukes den ved neste oppdatering.'));
  else if (now === 'scheduled' && deadlines.length)
    sd.append(k.el('p', { class: 'hint' }, `Fristen i Project er ${formatLong([...deadlines].sort()[0])}.`));
  if (b.dateSource)
    sd.append(k.lockedRow(`Project bruker ${WORD[projectDateSource(b)]}`, 'Som Project', 'Bruker det samme som milepælen har i Project', () => set(null)));
}
