// Kalenderen i redigeringen: klikk på måneder eller uker øverst eller nederst for å endre tekststørrelsen.
import type { PlanFile } from './format/types';
import type { Layout } from './layout/layout';
import { CALENDAR_MAX_PT, CALENDAR_MIN_PT, inCalendar } from './layout/calendartext';

/** Kalenderen velges som en egen «oppføring», på samme måte som ferie og merker i forklaringen. */
export const CALENDAR_KEY = '(kalender)';

/** Om et punkt (i mm) på arket ligger i kalenderen øverst eller nederst. */
export function calendarAt(L: Layout, p: { x: number; y: number }): boolean {
  return inCalendar([L.calendarTop, L.calendarBottom], L.plot.x0, L.plot.x1, p);
}

/** Rammene rundt kalenderen når den er valgt: én for raden øverst og én for raden nederst. */
export function calendarRects(L: Layout): { x: number; y: number; w: number; h: number }[] {
  return [L.calendarTop, L.calendarBottom]
    .filter((rows) => rows.length)
    .map((rows) => {
      const y0 = Math.min(...rows.map((r) => r.y));
      const y1 = Math.max(...rows.map((r) => r.y + r.h));
      return { x: L.plot.x0, y: y0, w: L.plot.x1 - L.plot.x0, h: y1 - y0 };
    });
}

interface CalendarKit {
  el: (tag: 'p', attrs: Record<string, string>, text?: string) => HTMLElement;
  panelHead: (title: string, sub?: string) => void;
  section: (title: string) => HTMLElement;
  sizeStepper: (scaleNow: number | undefined, planPt: number, set: (s: number | undefined) => void, o?: { note?: string; std?: string; resetLabel?: string; resetTitle?: string; max?: number }) => HTMLElement[];
  switchRow: (label: string, on: boolean, onChange: (v: boolean) => void, title?: string) => HTMLElement;
  commit: (fn: (pl: PlanFile) => void) => void;
}

const clampPt = (pt: number) => Math.min(CALENDAR_MAX_PT, Math.max(CALENDAR_MIN_PT, Math.round(pt * 2) / 2));

/**
 * Panelet for kalenderen: tekststørrelsen i punkter, med standarden som stopp og tilbakestilling.
 * Som standard gjelder størrelsen både øverst og nederst. Med «Ulik størrelse» får kalenderen
 * nederst sin egen størrelse (calendarBottomTextSize), som starter likt med den øverst.
 */
export function buildCalendarPanel(k: CalendarKit, plan: PlanFile, L: Layout): void {
  const { el, panelHead, section, sizeStepper, switchRow, commit } = k;
  const lay = plan.plan.layout;
  const hasBottom = L.calendarBottom.length > 0;
  const split = lay.calendarBottomTextSize !== undefined;
  panelHead('Kalender', hasBottom ? 'År, måneder og uker øverst og nederst' : 'År, måneder og uker øverst');
  const std = L.calendarBasePt;
  const fmt = (v: number) => v.toLocaleString('nb-NO', { maximumFractionDigits: 2 });
  const opts = {
    note: 'Egen størrelse',
    std: `standard er ${fmt(std)} pt`,
    resetLabel: 'Standard',
    resetTitle: 'Kalenderen følger planens tekst igjen',
    max: Math.max(1, CALENDAR_MAX_PT / std),
  };
  // Størrelsen lagres i punkter, så den står fast selv om planens tekst krymper eller vokser
  const topStepper = () =>
    sizeStepper(lay.calendarTextSize === undefined ? undefined : lay.calendarTextSize / std, std, (v) =>
      commit((pl) => {
        if (v === undefined) delete pl.plan.layout.calendarTextSize;
        else pl.plan.layout.calendarTextSize = clampPt(std * v);
      }), opts);

  let last: HTMLElement;
  if (!split || !hasBottom) {
    const s = (last = section('Tekst'));
    s.append(...topStepper());
    if (hasBottom)
      s.append(switchRow('Ulik størrelse øverst og nederst', false, (on) =>
        commit((pl) => {
          if (on) pl.plan.layout.calendarBottomTextSize = clampPt(L.calendarPt);
        }), 'Gir kalenderen nederst sin egen størrelse'));
  } else {
    section('Øverst').append(...topStepper());
    const bottom = lay.calendarBottomTextSize!;
    (last = section('Nederst')).append(
      // Standard nederst er standardstørrelsen, men valget om ulik størrelse beholdes
      ...sizeStepper(Math.abs(bottom - std) < 1e-3 ? undefined : bottom / std, std, (v) =>
        commit((pl) => {
          pl.plan.layout.calendarBottomTextSize = clampPt(std * (v ?? 1));
        }), opts),
      switchRow('Ulik størrelse øverst og nederst', true, (on) =>
        commit((pl) => {
          if (!on) delete pl.plan.layout.calendarBottomTextSize;
        }), 'Slås den av, får kalenderen nederst samme størrelse som øverst'),
    );
  }
  last.append(
    el('p', { class: 'hint' }, lay.calendarTextSize === undefined && !split
      ? 'Følger teksten i planen, men blir ikke mindre enn minste tekststørrelse i Innstillinger › Tekst. Større kalender gir litt mindre plass til lanene.'
      : 'Står fast i punkter, uansett hvor mye planens tekst krymper for å få plass. Større kalender gir litt mindre plass til lanene.'),
  );
}
