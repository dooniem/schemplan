// Størrelsen på datoen ved statuslinjen («Status 6.11») i Innstillinger › Statuslinje.
import type { StatusLine } from './format/types';
import type { Layout } from './layout/layout';
import { CALENDAR_MAX_PT, CALENDAR_MIN_PT } from './layout/calendartext';

const STEP = 0.5;
const fmt = (v: number) => v.toLocaleString('nb-NO', { maximumFractionDigits: 2 });

/**
 * − / + i halve punkter, med standarden som stopp på veien. Standarden følger kalenderen øverst,
 * så datoen vokser med kalenderen. Egen størrelse lagres i punkter i statusLine.labelSize.
 */
export function createStatusLabelSize(o: { rule: () => StatusLine; set: (change: Partial<StatusLine>) => void; layout: () => Layout | null }) {
  const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
  const row = $<HTMLElement>('sl-size-row');
  const out = $<HTMLOutputElement>('sl-size');
  const down = $<HTMLButtonElement>('sl-size-down');
  const up = $<HTMLButtonElement>('sl-size-up');
  const reset = $<HTMLButtonElement>('sl-size-reset');
  const note = $<HTMLElement>('sl-size-note');

  const now = () => {
    const L = o.layout();
    const std = L?.statusLabelBasePt ?? 0;
    return { std, cur: o.rule().labelSize ?? std };
  };
  const setPt = (pt: number) => {
    const { std } = now();
    const v = Math.min(CALENDAR_MAX_PT, Math.max(CALENDAR_MIN_PT, pt));
    // Lik standarden: følg kalenderen igjen, så filen holdes ren
    if (Math.abs(v - std) < 1e-3) o.set({ labelSize: undefined });
    else o.set({ labelSize: v });
  };
  down.addEventListener('click', () => {
    const { std, cur } = now();
    const next = Math.ceil(cur / STEP - 0.02) * STEP - STEP;
    setPt(std < cur - 1e-3 && std > next + 1e-3 ? std : next);
  });
  up.addEventListener('click', () => {
    const { std, cur } = now();
    const next = Math.floor(cur / STEP + 0.02) * STEP + STEP;
    setPt(std > cur + 1e-3 && std < next - 1e-3 ? std : next);
  });
  reset.addEventListener('click', () => o.set({ labelSize: undefined }));

  /** Oppdaterer raden etter planen og valget. */
  return function sync() {
    const r = o.rule();
    const L = o.layout();
    row.hidden = !r.on || !r.label || !L;
    if (row.hidden) return;
    const { std, cur } = now();
    out.value = `${fmt(cur)} pt`;
    down.disabled = cur <= CALENDAR_MIN_PT + 1e-3;
    up.disabled = cur >= CALENDAR_MAX_PT - 1e-3;
    reset.hidden = r.labelSize === undefined;
    note.textContent = r.labelSize === undefined ? 'Følger kalenderen' : `Egen størrelse, standard er ${fmt(std)} pt`;
  };
}
