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
  commit: (fn: (pl: PlanFile) => void) => void;
}

/** Panelet for kalenderen: tekststørrelsen i punkter, med standarden som stopp og tilbakestilling. */
export function buildCalendarPanel(k: CalendarKit, plan: PlanFile, L: Layout): void {
  const { el, panelHead, section, sizeStepper, commit } = k;
  panelHead('Kalender', 'År, måneder og uker øverst og nederst');
  const std = L.calendarBasePt;
  const own = plan.plan.layout.calendarTextSize;
  const fmt = (v: number) => v.toLocaleString('nb-NO', { maximumFractionDigits: 2 });
  const s = section('Tekst');
  s.append(
    // Størrelsen lagres i punkter, så den står fast selv om planens tekst krymper eller vokser
    ...sizeStepper(own === undefined ? undefined : own / std, std, (v) =>
      commit((pl) => {
        if (v === undefined) delete pl.plan.layout.calendarTextSize;
        else pl.plan.layout.calendarTextSize = Math.min(CALENDAR_MAX_PT, Math.max(CALENDAR_MIN_PT, Math.round(std * v * 2) / 2));
      }), {
      note: 'Egen størrelse',
      std: `standard er ${fmt(std)} pt`,
      resetLabel: 'Standard',
      resetTitle: 'Kalenderen følger planens tekst igjen',
      max: Math.max(1, CALENDAR_MAX_PT / std),
    }),
    el('p', { class: 'hint' }, own === undefined
      ? 'Følger teksten i planen, men blir ikke mindre enn minste tekststørrelse i Innstillinger › Tekst. Større kalender gir litt mindre plass til lanene.'
      : 'Står fast i punkter, uansett hvor mye planens tekst krymper for å få plass. Større kalender gir litt mindre plass til lanene.'),
  );
}
