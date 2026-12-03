// Baseline-klammen under boksen, i valgt stil. Brukes både på arket og i baseline-fokus på skjermen.
import type { ProgressMark } from '../layout/layout';
import { BASELINE_GAP, BASELINE_TICK } from '../layout/progress';
import { EARLY_COLOR, LATE_COLOR, type BaselineStyle } from '../layout/baseline';

const NS = 'http://www.w3.org/2000/svg';
const r = (v: number) => Math.round(v * 1000) / 1000;

const el = (tag: string, attrs: Record<string, string | number>, parent: Element) => {
  const e = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  parent.append(e);
  return e;
};

/** Tykkelsene i mm: tynn klamme, klamme i boksens farge, og avviket. Fokus tegner alt kraftigere. */
const WIDTH = { thin: 0.25, color: 0.6, slipLine: 0.3, slip: 0.6, focus: 0.8 };

/**
 * Tegn baseline for én boks. Med avvik står klammen i mørk grå, og strekket fra baseline-slutt til der
 * boksen slutter nå er rødt (senere) eller grønt (tidligere), med en kort strek opp til boksens slutt.
 */
export function drawBaseline(m: ProgressMark, parent: Element, style: BaselineStyle, focus = false): void {
  const b = m.base;
  if (!b) return;
  const by = m.y + m.h + BASELINE_GAP;
  const d = `M${r(b.x0)} ${r(by - BASELINE_TICK)} L${r(b.x0)} ${r(by)} L${r(b.x1)} ${r(by)} L${r(b.x1)} ${r(by - BASELINE_TICK)}`;
  const withSlip = focus || style === 'deviation';
  const color = focus || style === 'color' ? b.color : style === 'deviation' ? '#303030' : '#404040';
  const width = focus ? WIDTH.focus : style === 'color' ? WIDTH.color : style === 'deviation' ? WIDTH.slipLine : WIDTH.thin;
  el('path', { 'data-for': m.id, class: 'baseline', d, fill: 'none', stroke: color, 'stroke-width': width }, parent);
  if (!withSlip || !b.slip) return;
  const s = b.slip;
  const c = s.late ? LATE_COLOR : EARLY_COLOR;
  const w = focus ? WIDTH.focus : WIDTH.slip;
  el('line', { 'data-for': m.id, class: 'baseline-slip', x1: r(s.x0), x2: r(s.x1), y1: r(by), y2: r(by), stroke: c, 'stroke-width': w }, parent);
  // Kort strek opp til der boksen slutter nå (senere: høyre ende, tidligere: venstre ende)
  const xNow = s.late ? s.x1 : s.x0;
  el('line', { 'data-for': m.id, class: 'baseline-slip', x1: r(xNow), x2: r(xNow), y1: r(m.y + m.h), y2: r(by + w / 2), stroke: c, 'stroke-width': 0.2 }, parent);
}

/** Forklaringen for avviket: en kort grå klamme med rød eller grønn ende. */
export function drawSlipLegend(late: boolean, x: number, y: number, w: number, h: number, parent: Element): void {
  const by = y + h * 0.7;
  const xs = x + w * 0.55;
  el('path', { d: `M${r(x)} ${r(by - h * 0.35)} L${r(x)} ${r(by)} L${r(xs)} ${r(by)} L${r(xs)} ${r(by - h * 0.35)}`, fill: 'none', stroke: '#303030', 'stroke-width': WIDTH.slipLine }, parent);
  el('line', { x1: r(xs), x2: r(x + w), y1: r(by), y2: r(by), stroke: late ? LATE_COLOR : EARLY_COLOR, 'stroke-width': WIDTH.slip }, parent);
}
