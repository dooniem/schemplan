// Hva et klikk i tegningen treffer: regnet ut fra plasseringene i layouten, ikke bare elementet under markøren.
// Ingen DOM her, så reglene kan testes for seg.
import type { Item } from './layout/layout';

type R = { x: number; y: number; w: number; h: number };

const body = (it: Item): R => (it.kind === 'box' ? { x: it.x0, y: it.y, w: it.x1 - it.x0, h: it.h } : { x: it.x - it.size / 2, y: it.y - it.size / 2, w: it.size, h: it.size });
const text = (it: Item): R | null => (it.kind === 'box' ? (it.callout?.box ?? null) : it.labelBox);
const behind = (it: Item) => it.kind === 'box' && !!(it.header || it.span);

/**
 * Boksen eller milepælen i punktet `p` (mm). Callout-teksten til en boks kan ligge over naboen, grepene på
 * valgt boks likeså, og et klikk like ved kanten skal også treffe. Overskrifts- og Multi Lane-bokser ligger
 * bak de andre og treffes bare når ingenting annet er der. Rekkefølgen:
 * 0. inne i en boks merket «Tegn fremst» (den minste), 1. milepælssymbolet, 2. inne i en boks (den minste),
 * 3. callouten eller milepælsteksten, 4. like ved et milepælssymbol (det er lite), 5. inne i en overskrifts- eller
 * Multi Lane-boks, 6. elementet under markøren, 7. den nærmeste innenfor slingringsmonnet, der valgt boks vinner.
 * Teksten du peker rett på, går foran et milepælssymbol like ved, ellers velger et klikk på teksten
 * til en milepæl naboen når symbolene står tett.
 * @param px millimeter per skjermpunkt, så slingringsmonnet er likt uansett zoom
 * @param under id-en til elementet under markøren, spurt bare når reglene over ikke treffer
 */
export function itemAt(items: readonly Item[], p: { x: number; y: number }, px: number, selected: string | null, under: () => string | null = () => null): string | null {
  const dist = (r: R) => Math.hypot(Math.max(r.x - p.x, 0, p.x - (r.x + r.w)), Math.max(r.y - p.y, 0, p.y - (r.y + r.h)));
  /** Den minste av dem som treffes innenfor `pad`, den nærmeste først. */
  const pick = (list: readonly Item[], rect: (it: Item) => R | null, pad = 0): string | null => {
    let best = Infinity;
    let hit: string | null = null;
    for (const it of list) {
      const r = rect(it);
      if (!r) continue;
      const d = dist(r);
      if (d > pad + 1e-9) continue;
      const score = d * 1e6 + r.w * r.h;
      if (score < best) [best, hit] = [score, it.id];
    }
    return hit;
  };
  const ms = items.filter((it) => it.kind === 'milestone');
  const front = items.filter((it) => it.kind === 'box' && !behind(it));
  const back = items.filter(behind);
  const found =
    pick(items.filter((it) => it.kind === 'box' && it.front), body) ??
    pick(ms, body, 2 * px) ??
    pick(front, body) ??
    pick([...front, ...ms], text) ??
    pick(ms, body, 10 * px) ??
    pick(back, body) ??
    under();
  if (found) return found;
  const slack = 8 * px;
  let best = Infinity;
  let hit: string | null = null;
  for (const it of items) {
    const t = text(it);
    const d = Math.min(dist(body(it)), t ? dist(t) : Infinity);
    if (d > slack) continue;
    const r = body(it);
    const score = it.id === selected ? -1 : d * 1e6 + r.w * r.h;
    if (score < best) [best, hit] = [score, it.id];
  }
  return hit;
}
