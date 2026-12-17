// Visninger: navngitte utvalg av lanes. En visning tegner bare lanene sine, uten å skjule noe i
// selve planen, og kan lagres som egen PDF. Visningene lagres i plan.layout og følger med når
// planen oppdateres. Lanes som ikke finnes eller vises lenger, hoppes over.
import type { PlanFile, PlanView } from './format/types';
import { plainText } from './format/text';

const shownLanes = (plan: PlanFile) => plan.lanes.filter((l) => l.shown && !l.hidden);

export const viewsOf = (plan: PlanFile): PlanView[] => plan.plan.layout.views ?? [];

export const findView = (plan: PlanFile, id: string | null | undefined): PlanView | undefined => (id ? viewsOf(plan).find((v) => v.id === id) : undefined);

/** Lanene i visningen som finnes og vises i planen, i rekkefølgen på arket. */
export function viewLanes(plan: PlanFile, view: PlanView): string[] {
  const want = new Set(view.lanes);
  return shownLanes(plan).filter((l) => want.has(l.id)).map((l) => l.id);
}

/** Visningene som har minst én lane å vise. */
export const usableViews = (plan: PlanFile): PlanView[] => viewsOf(plan).filter((v) => viewLanes(plan, v).length > 0);

/**
 * Kopi av planen der bare lanene i visningen tegnes. Visningens navn kommer etter overskriften.
 * Planen selv endres ikke. Uten lanes å vise gis planen tilbake som den er.
 */
export function applyView(file: PlanFile, view: PlanView): PlanFile {
  const keep = new Set(viewLanes(file, view));
  if (!keep.size) return file;
  const title = file.plan.layout.title ?? file.plan.title;
  const name = plainText(view.name).trim();
  // Bilder og fritekst festet til en lane utenfor visningen tas bort. En sammenslått lane regnes som lanen den er slått inn i.
  const inView = (id: string) => {
    const seen = new Set<string>();
    for (let cur: string | undefined = id; cur && !seen.has(cur); cur = file.lanes.find((l) => l.id === cur)?.mergedInto) {
      if (keep.has(cur)) return true;
      seen.add(cur);
    }
    return false;
  };
  // Valgte visninger på bildet går foran
  const images = file.plan.layout.images?.filter((im) => (im.views ? im.views.includes(view.id) : !im.lane || inView(im.lane.id)));
  return {
    ...file,
    plan: { ...file.plan, layout: { ...file.plan.layout, title: name ? `${title} – ${name}` : title, ...(images ? { images } : {}) } },
    lanes: file.lanes.map((l) => (keep.has(l.id) || l.hidden || !l.shown ? l : { ...l, hidden: true })),
  };
}

/** Navn på visningen til bruk i et filnavn. */
export const viewFileTag = (view: PlanView): string =>
  plainText(view.name).trim().replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '') || 'visning';

function nextId(plan: PlanFile): string {
  const used = new Set(viewsOf(plan).map((v) => v.id));
  let n = used.size + 1;
  while (used.has(`view_${n}`)) n++;
  return `view_${n}`;
}

const sameLanes = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Legger til en visning. Gir den nye visningen. */
export function addView(plan: PlanFile, name: string, lanes: string[]): PlanView {
  const v: PlanView = { id: nextId(plan), name, lanes: [...lanes] };
  plan.plan.layout.views = [...viewsOf(plan), v];
  return v;
}

export function updateView(plan: PlanFile, id: string, change: Partial<Pick<PlanView, 'name' | 'lanes'>>): void {
  const v = findView(plan, id);
  if (!v) return;
  if (change.name !== undefined) v.name = change.name;
  if (change.lanes !== undefined) v.lanes = [...change.lanes];
}

export function removeView(plan: PlanFile, id: string): void {
  // Bildene som var valgt til visningen, glemmer den
  for (const im of plan.plan.layout.images ?? []) if (im.views) im.views = im.views.filter((x) => x !== id);
  const left = viewsOf(plan).filter((v) => v.id !== id);
  if (left.length) plan.plan.layout.views = left;
  else delete plan.plan.layout.views;
}

/** Flytter visningen ett hakk opp (-1) eller ned (1) i listen. Rekkefølgen er også rekkefølgen i PDF-ene. */
export function stepView(plan: PlanFile, id: string, d: -1 | 1): void {
  const vs = viewsOf(plan);
  const i = vs.findIndex((v) => v.id === id);
  const j = i + d;
  if (i < 0 || j < 0 || j >= vs.length) return;
  [vs[i], vs[j]] = [vs[j], vs[i]];
}

/** Lager visningene, men hopper over dem som har samme lanes som en visning som finnes. Gir antallet nye. */
function addMany(plan: PlanFile, list: { name: string; lanes: string[] }[]): number {
  let n = 0;
  for (const it of list) {
    if (!it.lanes.length || viewsOf(plan).some((v) => sameLanes(viewLanes(plan, v), it.lanes))) continue;
    addView(plan, it.name, it.lanes);
    n++;
  }
  return n;
}

/** Én visning per lane som vises, med lanens navn. */
export function addViewPerLane(plan: PlanFile): number {
  return addMany(plan, shownLanes(plan).map((l) => ({ name: plainText(l.name).replace(/\s+/g, ' ').trim() || 'Lane', lanes: [l.id] })));
}

/** Én visning per lanegruppe, med gruppens navn. Lanes utenfor grupper blir ikke med. */
export function addViewPerGroup(plan: PlanFile): number {
  const shown = shownLanes(plan).map((l) => l.id);
  const groups = (plan.plan.layout.laneGroups ?? [])
    .map((g) => ({ name: plainText(g.name).replace(/\s+/g, ' ').trim() || 'Gruppe', lanes: shown.filter((id) => g.lanes.includes(id)) }))
    .filter((g) => g.lanes.length)
    // I rekkefølgen på arket
    .sort((a, b) => shown.indexOf(a.lanes[0]) - shown.indexOf(b.lanes[0]));
  return addMany(plan, groups);
}

/** Antall lanegrupper med lanes som vises, til å vise eller gråe ut «per lanegruppe». */
export const groupCount = (plan: PlanFile): number => {
  const shown = new Set(shownLanes(plan).map((l) => l.id));
  return (plan.plan.layout.laneGroups ?? []).filter((g) => g.lanes.some((id) => shown.has(id))).length;
};
