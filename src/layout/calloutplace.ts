// Callouten langs boksen: høyden følger tekstplasseringen (andel av ledig plass, som teksten inne i
// boksen), og streken fra boksen flyttes med, så utspringet alltid står ved siden av callout-teksten.
import type { Box, TextPos } from '../format/types';
import type { BoxItem } from './layout';
import { posOf, setPos } from './textalign';

type Callout = NonNullable<BoxItem['callout']>;

/**
 * Flytter callouten til andelen `fy` av området r0–r1 (mm fra toppen av boksen, som står ved `y0`).
 * Streken fra boksen følger med og strekkes `scale` ganger i høyden rundt midten av callouten.
 * Kalles én gang, mens streken fortsatt har formen den fikk i en boks med høyden `h0`.
 * Callouten er høyere enn området: den flukter med toppen av området.
 */
export function placeCallout(c: Callout, y0: number, h0: number, r0: number, r1: number, fy: number, scale = 1) {
  const room = r1 - r0;
  const top = y0 + r0 + Math.max(0, room - c.box.h) * Math.min(1, Math.max(0, fy));
  const dy = top - c.box.y;
  c.box.y += dy;
  c.text.y += dy;
  const mid = top + Math.min(c.box.h, room) / 2;
  for (let k = 1; k < c.leader.length; k += 2) c.leader[k] = mid + (c.leader[k] - y0 - h0 / 2) * scale;
}

/** Siden callouten står på, som kolonne i rutenettet: venstre 0, velges selv 0,5, høyre 1. */
export const sideCol = (side: 'auto' | 'left' | 'right' | undefined) => (side === 'left' ? 0 : side === 'right' ? 1 : 0.5);

/** Kolonnen i rutenettet som side for callouten. */
export const colSide = (x: number): 'auto' | 'left' | 'right' => (x < 0.25 ? 'left' : x > 0.75 ? 'right' : 'auto');

/** Setter høyden (p.y) og siden (p.x som kolonne) for callouten. Plasseringen sidelengs inne i boksen beholdes. */
export function setCalloutPlace(b: Box, p: TextPos) {
  setPos(b, { x: posOf(b).x, y: p.y });
  const side = colSide(p.x);
  if (side === 'auto') delete b.calloutSide;
  else b.calloutSide = side;
}
