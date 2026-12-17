// Plassering av teksten i boksen i panelet: et rutenett med ni punkter (som ankeret i et bildeprogram),
// lanen teksten står i for Multi Lane-bokser, og knappen som starter «Flytt teksten fritt».
// Står teksten i callout, flytter de samme valgene callouten: raden er høyden langs boksen (streken
// fra boksen følger med), og kolonnen er siden den står på, i midten velger appen siden.
import type { Box, Lane, TextPos } from './format/types';
import type { BoxItem } from './layout/layout';
import { GRID, posOf } from './layout/textalign';
import { sideCol } from './layout/calloutplace';
import { plainText } from './format/text';
import type { IconName } from './ctxmenu';

export interface PlaceKit {
  el: <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string>, text?: string) => HTMLElementTagNameMap[K];
  btn: (text: string, ico: IconName | null, onClick: () => void, title?: string, cls?: string) => HTMLButtonElement;
}

const CALLOUT_HINT = 'Raden velger hvor høyt callouten og streken fra boksen står, kolonnen siden. I midten velger appen siden.';
const ROW = ['Øverst', 'Midt', 'Nederst'];
const COL = ['til venstre', 'i midten', 'til høyre'];
const CALLOUT_COL = ['til venstre', 'på siden appen velger', 'til høyre'];
const idx = (v: number) => (v < 0.25 ? 0 : v > 0.75 ? 2 : 1);
const exact = (v: number) => v === 0 || v === 0.5 || v === 1;

/** Navnet på plasseringen, f.eks. «Nederst til venstre», eller «Egen plassering» mellom punktene. */
export function placeName(p: TextPos, header = false, callout = false): string {
  if (callout) return `${exact(p.y) ? ROW[idx(p.y)] : 'Egen høyde'} ${CALLOUT_COL[idx(p.x)]}`;
  if (!exact(p.x) || (!header && !exact(p.y))) return 'Egen plassering';
  if (idx(p.y) === 1 && idx(p.x) === 1) return 'Midt i boksen';
  return `${ROW[idx(p.y)]} ${COL[idx(p.x)]}`;
}

export function placementRows(
  k: PlaceKit,
  b: Box,
  it: BoxItem | undefined,
  /** Multi Lane: lanene boksen går gjennom, ovenfra. */
  lanes: readonly Lane[],
  /** callout: høyden langs boksen (y) og siden (x: 0 venstre, 0,5 velges selv, 1 høyre). */
  on: { pos: (p: TextPos) => void; callout: (p: TextPos) => void; lane: (id: string | null) => void; move: () => void },
): HTMLElement[] {
  // De samme valgene gjelder callouten når teksten står der, så panelet ikke hopper når Callout slås av eller på
  const inCallout = !!it?.callout;
  const header = !!b.header && b.spanTo === undefined;
  const now = inCallout ? { x: sideCol(b.calloutSide), y: posOf(b).y } : posOf(b);
  const out: HTMLElement[] = [];

  if (b.spanTo !== undefined && lanes.length > 1) {
    const wrap = k.el('label', { class: 'prop prop-inline' });
    wrap.append(k.el('span', { class: 'prop-label' }, 'I lanen'));
    const sel = k.el('select', { id: 'text-lane', 'aria-label': 'Lanen teksten står i' });
    const opt = (v: string, text: string) => {
      const o = k.el('option', { value: v }, text);
      o.selected = (b.textLane ?? '') === v;
      sel.append(o);
    };
    opt('', 'Hele boksen');
    for (const l of lanes) opt(l.id, plainText(l.name.replace(/\|/g, ' ')) || 'Uten navn');
    sel.addEventListener('change', () => on.lane(sel.value || null));
    wrap.append(sel);
    out.push(wrap);
  }

  const row = k.el('div', { class: 'prop prop-inline' });
  row.append(k.el('span', { class: 'prop-label', id: 'place-label' }, 'Plassering'));
  const right = k.el('div', { class: 'place-row' });
  const grid = k.el('div', { class: inCallout ? 'place-grid is-callout' : 'place-grid', role: 'group', 'aria-labelledby': 'place-label' });
  for (const p of GRID) {
    const name = placeName(p, false, inCallout);
    const off = header && p.y === 0.5;
    const pressed = exact(now.x) && exact(now.y) && p.x === now.x && p.y === now.y;
    const bt = k.el('button', { type: 'button', 'aria-pressed': String(pressed), 'aria-label': inCallout ? `Callout ${name.toLowerCase()}` : name, title: off ? 'Teksten i en overskriftsboks står øverst eller nederst, så boksene inni ikke ligger over den' : inCallout ? `Callout ${name.toLowerCase()}` : name });
    bt.disabled = off;
    bt.append(k.el('i', { 'aria-hidden': 'true' }));
    bt.addEventListener('click', () => (inCallout ? on.callout(p) : on.pos(p)));
    grid.append(bt);
  }
  right.append(grid, k.el('span', { class: 'place-name' }, placeName(now, header, inCallout)));
  row.append(right);
  out.push(row);

  const move = k.btn(
    inCallout ? 'Flytt callouten fritt …' : 'Flytt teksten fritt …',
    'textMove',
    on.move,
    inCallout ? 'Dra callouten opp eller ned langs boksen, eller over på den andre siden. Streken fra boksen følger med. Esc avslutter.' : 'Dra teksten dit du vil ha den i boksen, også mellom punktene. Esc avslutter.',
    'linkish',
  );
  out.push(move);
  const why = inCallout
    ? CALLOUT_HINT
    : b.spanTo !== undefined
      ? 'Står teksten bak andre bokser, velg lanen der det er ledig plass.'
      : header
        ? 'Teksten nederst: boksen blir så høy at teksten står under boksene inni.'
        : 'Høyden har bare noe å si når boksen er høyere enn teksten.';
  out.push(k.el('p', { class: 'hint' }, why));
  return out;
}
