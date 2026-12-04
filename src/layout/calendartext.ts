// Tekststørrelsen i kalenderen (år, måneder og uker) øverst og nederst på arket.

/** Kalenderen er litt mindre enn teksten i boksene. */
export const CALENDAR_RATIO = 0.9;
/** Grensene for egen størrelse på kalenderen, i punkter. */
export const CALENDAR_MIN_PT = 4;
export const CALENDAR_MAX_PT = 24;

/**
 * Standardstørrelsen på kalenderen, i punkter. Den følger planens tekst, men som forklaringen krymper
 * den ikke under minste tekststørrelse når planen tilpasses arket. Ellers blir kalenderen uleselig
 * på tette planer, der boksene ofte har fått større tekst enn planen selv.
 */
export function calendarStandardPt(planPt: number, chosenPt: number, minPt: number): number {
  return CALENDAR_RATIO * Math.max(planPt, Math.min(minPt, chosenPt));
}

/**
 * Datoen ved statuslinjen står som et flagg over kalenderen og følger kalenderen øverst,
 * litt mindre, som før (0,85 mot 0,9 av planens tekst). Avvikslappene i fremdriftsfronten
 * følger kalenderens standard, så de heller ikke krymper under minste tekststørrelse.
 */
export const STATUS_LABEL_RATIO = 0.85 / CALENDAR_RATIO;
export const FRONT_LABEL_RATIO = 0.8 / CALENDAR_RATIO;

/** Størrelsen kalenderen tegnes med: valgt størrelse, ellers standarden. */
export function calendarPt(chosen: number | undefined, standardPt: number): number {
  return chosen === undefined ? standardPt : calendarSizeOk(chosen) ? chosen : Math.min(CALENDAR_MAX_PT, Math.max(CALENDAR_MIN_PT, chosen));
}

export function calendarSizeOk(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= CALENDAR_MIN_PT && v <= CALENDAR_MAX_PT;
}

/** Rader i kalenderen som et punkt (i mm) treffer, til klikk i redigeringen. */
export function inCalendar(rows: { y: number; h: number }[][], x0: number, x1: number, p: { x: number; y: number }): boolean {
  if (p.x < x0 || p.x > x1) return false;
  return rows.some((r) => r.length > 0 && p.y >= Math.min(...r.map((c) => c.y)) && p.y <= Math.max(...r.map((c) => c.y + c.h)));
}
