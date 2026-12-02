import type { Box, TextAlign, TextPos } from '../format/types';

/**
 * Plassering av teksten i en boks, som andel av den ledige plassen sidelengs (x) og i høyden (y):
 * 0 er venstre/øverst, 0,5 midt og 1 høyre/nederst. Fordi det er en andel og ikke en posisjon,
 * gjelder plasseringen like godt når boksen blir større eller mindre, eller teksten tilpasses.
 */

/** Plassering kan velges for alle bokser, men ikke milepæler. */
export const canPlace = (b: Box) => !b.resolved?.isMilestone;

/** Justeringen kan velges for alle bokser med vannrett tekst, ikke milepæler. Uten valg er teksten midtstilt. */
export const canAlign = (b: Box) => canPlace(b) && b.rotation === 0;

/** Høyden uten valg: øverst i overskrifts- og Multi Lane-bokser, ellers i midten. */
export const defaultY = (b: Box) => (b.header || b.spanTo !== undefined ? 0 : 0.5);

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Plasseringen som gjelder for boksen. Eldre valg (Justering, Oppe/Nede for rotert tekst og
 * «I midten» for Multi Lane) leses som plasseringer, så planer laget før gir samme tegning.
 */
export function posOf(b: Box): TextPos {
  const legacyX = b.rotation === 0 && b.textAlign ? (b.textAlign === 'left' ? 0 : b.textAlign === 'right' ? 1 : 0.5) : 0.5;
  const legacyY =
    b.spanTo !== undefined ? (b.textMiddle ? 0.5 : 0) : b.header ? 0 : b.rotation !== 0 && b.textAt ? (b.textAt === 'top' ? 0 : 1) : 0.5;
  const x = clamp01(b.textPos?.x ?? legacyX);
  let y = clamp01(b.textPos?.y ?? legacyY);
  // Overskriftsboks: teksten står øverst eller nederst, aldri midt i innholdet
  if (b.header && b.spanTo === undefined) y = y >= 0.5 ? 1 : 0;
  return { x, y };
}

/** Justeringen sidelengs (for oppsummeringer og eldre kode). */
export const alignOf = (b: Box): TextAlign => {
  if (!canAlign(b)) return 'center';
  const { x } = posOf(b);
  return x < 0.25 ? 'left' : x > 0.75 ? 'right' : 'center';
};

/**
 * Setter plasseringen og fjerner de eldre valgene. Er den lik det boksen har uten valg, lagres ingenting.
 * Lanen teksten står i (Multi Lane) beholdes; se `setTextLane`.
 */
export function setPos(b: Box, pos: TextPos) {
  delete b.textAlign;
  delete b.textAt;
  delete b.textMiddle;
  const x = Math.round(clamp01(pos.x) * 1000) / 1000;
  const y = Math.round(clamp01(pos.y) * 1000) / 1000;
  if (x === 0.5 && y === defaultY(b)) delete b.textPos;
  else b.textPos = { x, y };
}

/**
 * x og anker for teksten i en boks fra x0 med bredden w (uten ikonene), luften pad på sidene og
 * tekstblokken bw bred. Helt til venstre eller høyre står linjene kant i kant; ellers er de midtstilt.
 */
export function placedText(fx: number, x0: number, w: number, pad: number, bw: number): { x: number; anchor: 'start' | 'middle' | 'end' } {
  if (fx <= 0) return { x: x0 + pad, anchor: 'start' };
  if (fx >= 1) return { x: x0 + w - pad, anchor: 'end' };
  const room = w - 2 * pad - bw;
  // Teksten er bredere enn plassen: midt i boksen, så den stikker like langt ut på begge sider
  if (room <= 0) return { x: x0 + w / 2, anchor: 'middle' };
  return { x: x0 + pad + bw / 2 + room * fx, anchor: 'middle' };
}

/** Sentrum av rotert tekst sidelengs: linjene ligger side om side og er bw brede til sammen. */
export function placedRotated(fx: number, x0: number, w: number, pad: number, bw: number): number {
  const room = w - 2 * pad - bw;
  // Linjene er bredere enn plassen (smal boks): midt i boksen, som før plassering kom
  if (room <= 0) return x0 + w / 2;
  return x0 + pad + bw / 2 + room * clamp01(fx);
}

/** Plasseringene i rutenettet, i rekkefølge rad for rad. */
export const GRID: readonly TextPos[] = [0, 0.5, 1].flatMap((y) => [0, 0.5, 1].map((x) => ({ x, y })));

/** Nærmeste punkt i rutenettet (0, 0,5 eller 1). */
export const snap3 = (v: number) => (v < 0.25 ? 0 : v > 0.75 ? 1 : 0.5);
