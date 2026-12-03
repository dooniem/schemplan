// Baseline ved musepeker: hvilken boks en baseline-strek hører til. Når musen er over streken (eller over
// boksen), får boksen en ramme og baseline-perioden vises som en stiplet skyggeboks i samme høyde, så det
// er lett å se hvor boksen skulle vært. Bare på skjermen, aldri på arket eller i PDF-en.
import type { Layout, ProgressMark } from './layout/layout';
import { BASELINE_GAP, BASELINE_TICK } from './layout/progress';

const NS = 'http://www.w3.org/2000/svg';
const ACCENT = '#1F5FBF';
/** Hvor nær streken musen må være, i mm på arket. */
const HIT = 0.75;

/** Baseline-streken nærmest punktet (mm på arket), eller null når ingen er nær nok. */
export function baselineAt(marks: ProgressMark[], x: number, y: number): ProgressMark | null {
  let best: ProgressMark | null = null;
  let bestD = HIT;
  for (const m of marks) {
    if (!m.base || x < m.base.x0 - 0.3 || x > m.base.x1 + 0.3) continue;
    const by = m.y + m.h + BASELINE_GAP;
    // Klammen er streken og endestrekene opp mot boksen
    const d = y > by ? y - by : Math.max(0, by - BASELINE_TICK - y);
    if (d < bestD) {
      bestD = d;
      best = m;
    }
  }
  return best;
}

const el = (tag: string, attrs: Record<string, string | number>, parent: Element) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
};

/** Fjern fremhevingen. */
export function clearBaselineHover(svg: SVGSVGElement | null): void {
  svg?.querySelectorAll('g.baseline-hover').forEach((g) => g.remove());
}

/** Fremhev boksen og baseline-perioden dens. */
export function showBaselineHover(svg: SVGSVGElement, L: Layout, id: string): void {
  clearBaselineHover(svg);
  const m = L.progress.find((p) => p.id === id);
  if (!m?.base) return;
  const g = el('g', { class: 'edit-overlay baseline-hover', 'pointer-events': 'none' }, svg);
  const pad = 0.5;
  el('rect', { x: m.x0 - pad, y: m.y - pad, width: m.x1 - m.x0 + pad * 2, height: m.h + pad * 2, rx: 0.6, fill: 'none', stroke: ACCENT, 'stroke-width': 0.6 }, g);
  const { x0, x1 } = m.base;
  el('rect', { x: x0, y: m.y, width: Math.max(0.3, x1 - x0), height: m.h, fill: ACCENT, 'fill-opacity': 0.1, stroke: ACCENT, 'stroke-width': 0.4, 'stroke-dasharray': '1.2 0.7' }, g);
  // Ligger baseline helt før eller etter boksen, binder en stiplet linje dem sammen
  const mid = m.y + m.h / 2;
  const gap = x0 > m.x1 + pad ? [m.x1 + pad, x0] : x1 < m.x0 - pad ? [x1, m.x0 - pad] : null;
  if (gap) el('line', { x1: gap[0], x2: gap[1], y1: mid, y2: mid, stroke: ACCENT, 'stroke-width': 0.3, 'stroke-dasharray': '0.8 0.6' }, g);
  const by = m.y + m.h + BASELINE_GAP;
  el('path', { d: `M${x0} ${by - BASELINE_TICK} L${x0} ${by} L${x1} ${by} L${x1} ${by - BASELINE_TICK}`, fill: 'none', stroke: ACCENT, 'stroke-width': 0.6 }, g);
}
