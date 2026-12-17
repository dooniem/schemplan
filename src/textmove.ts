// «Flytt teksten fritt»: teksten i en boks dras dit den skal stå, uten at boksen flyttes.
// Plasseringen lagres som andel av den ledige plassen (Box.textPos), så den holder når boksen
// endrer størrelse eller teksten tilpasses. Multi Lane-bokser får i tillegg lanen teksten står i.
// Står teksten i callout, dras callouten opp eller ned langs boksen og over på den andre siden.
import type { Box, PlanFile, TextPos } from './format/types';
import type { BoxItem, Layout, LaneLayout } from './layout/layout';
import type { Drag } from './editor';
import { findBox } from './editmodel';
import { plainText } from './format/text';
import { GRID, posOf, setPos, snap3 } from './layout/textalign';
import { setCalloutPlace } from './layout/calloutplace';

const NS = 'http://www.w3.org/2000/svg';

/** Området teksten kan stå i: sidelengs uten ikonene, og i høyden hele boksen eller én lane. */
export interface TextRoom {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** Lanen området gjelder (bare Multi Lane-bokser). */
  lane?: string;
}

/** Lanene en Multi Lane-boks går gjennom, med plassen for bokser i hver (uten luften i kanten). */
export function spanRooms(it: BoxItem, lanes: readonly LaneLayout[]): TextRoom[] {
  const x1 = it.x1 - (it.tsize?.inset ?? 0);
  const out: TextRoom[] = [];
  for (const l of lanes) {
    const pad = l.top - l.y0;
    const y0 = Math.max(it.y, l.top);
    const y1 = Math.min(it.y + it.h, l.y1 - pad);
    if (y1 > y0 + 1e-6) out.push({ x0: it.x0, x1, y0, y1, lane: l.id });
  }
  return out;
}

/** Området teksten står i nå. */
export function roomOf(it: BoxItem, box: Box, lanes: readonly LaneLayout[]): TextRoom {
  const whole: TextRoom = { x0: it.x0, x1: it.x1 - (it.tsize?.inset ?? 0), y0: it.y, y1: it.y + it.h };
  if (!it.span || !box.textLane) return whole;
  // Samme område som tegningen bruker: lanen, men aldri lavere enn teksten
  if (it.textRange) return { ...whole, y0: it.y + it.textRange[0], y1: it.y + it.textRange[1], lane: box.textLane };
  return spanRooms(it, lanes).find((r) => r.lane === box.textLane) ?? whole;
}

/** Midten av tekstfeltet når plasseringen er `p` i området. */
export function centerOf(room: TextRoom, size: { w: number; h: number }, p: TextPos): { x: number; y: number } {
  const fx = room.x1 - room.x0 - size.w;
  const fy = room.y1 - room.y0 - size.h;
  // Større enn området: midt i det, som tegningen
  return { x: fx > 0 ? room.x0 + size.w / 2 + fx * p.x : (room.x0 + room.x1) / 2, y: fy > 0 ? room.y0 + size.h / 2 + fy * p.y : room.y0 + size.h / 2 };
}

/**
 * Plasseringen som gir tekstfeltet midten (cx, cy). Teksten flyttes fritt, men trekkes til et av de ni
 * punktene når den er nærmere enn `snap` mm (0: ingen tiltrekning). Er det ikke plass å flytte på i en
 * retning, beholdes `keep` der.
 */
export function posAt(room: TextRoom, size: { w: number; h: number }, cx: number, cy: number, keep: TextPos, snap: number): TextPos {
  const fx = room.x1 - room.x0 - size.w;
  const fy = room.y1 - room.y0 - size.h;
  const frac = (v: number, span: number, was: number) => {
    if (span <= 0.05) return was;
    const f = Math.min(1, Math.max(0, v / span));
    const near = snap3(f);
    return Math.abs(f - near) * span <= snap + 1e-9 ? near : Math.round(f * 1000) / 1000;
  };
  return { x: frac(cx - size.w / 2 - room.x0, fx, keep.x), y: frac(cy - size.h / 2 - room.y0, fy, keep.y) };
}

export interface TextMove {
  /** Boksen teksten flyttes i, eller null når valget ikke er i gang. */
  readonly id: string | null;
  start(id: string): void;
  end(): void;
  /** Starter dragningen når punktet (mm) er i boksen. */
  startDrag(x: number, y: number): Drag | null;
  /** De ni punktene, lanene og tekstfeltet der det vil havne. */
  draw(g: SVGGElement, L: Layout): void;
  /** Er punktet (mm) i boksen eller callouten den har? */
  hits(L: Layout, x: number, y: number): boolean;
}

export function createTextMove(o: {
  bar: HTMLElement;
  accent: string;
  getPlan: () => PlanFile | null;
  layout: () => Layout | null;
  /** Endrer planen som ett angresteg. */
  commit: (fn: (plan: PlanFile) => void) => void;
  /** Hvor nær et av de ni punktene (mm) teksten må være for å trekkes dit. 0 når Alt holdes nede. */
  snap: () => number;
  /** Valget startet, sluttet eller dragningen flyttet seg: tegn merkingen på nytt. */
  onChange: () => void;
}): TextMove {
  const text = o.bar.querySelector<HTMLElement>('.textmove-text')!;
  let id: string | null = null;
  /** Der teksten havner når musen slippes, mens den dras. */
  let preview: { pos: TextPos; room: TextRoom } | null = null;
  /** Alt-tasten i linjen øverst, som lyser mens den holdes nede. */
  let altKey: HTMLElement | null = null;
  const onAlt = (e: KeyboardEvent) => {
    if (id !== null && altKey) altKey.classList.toggle('on', e.altKey);
  };
  window.addEventListener('keydown', onAlt);
  window.addEventListener('keyup', onAlt);

  const name = (b: Box | null | undefined) => `«${(b && plainText(b.text.replace(/\|/g, ' '))) || 'Boks'}»`;
  const itemOf = (L: Layout) => {
    const it = id ? L.items.find((i) => i.id === id) : undefined;
    return it?.kind === 'box' && (it.callout || (it.text && it.tsize)) ? it : null;
  };
  /** Callouten midt på hver side av boksen, sidelengs. */
  const sidesOf = (it: BoxItem) => {
    const cb = it.callout!.box;
    const right = cb.x >= it.x0;
    return { left: right ? it.x0 - 2 - cb.w / 2 : cb.x + cb.w / 2, right: right ? cb.x + cb.w / 2 : it.x1 + 2 + cb.w / 2 };
  };
  /** Hele boksen, eller lanen musen står i for Multi Lane. */
  const roomAt = (it: BoxItem, b: Box, L: Layout, cy: number): TextRoom => {
    const rooms = it.span ? spanRooms(it, L.lanes) : [];
    return rooms.find((r) => cy >= r.y0 && cy <= r.y1) ?? (rooms.length ? (cy < rooms[0].y0 ? rooms[0] : rooms[rooms.length - 1]) : roomOf(it, b, L.lanes));
  };

  const start = (bid: string) => {
    const plan = o.getPlan();
    const b = plan && findBox(plan, bid);
    if (!b) return;
    id = bid;
    preview = null;
    // To linjer: hva du gjør, og tastene. Alt lyser når den holdes nede.
    const line = document.createElement('span');
    const L = o.layout();
    const inCallout = !!(L && L.items.find((i) => i.id === bid && i.kind === 'box' && i.callout));
    line.textContent = inCallout
      ? `Dra callouten til ${name(b)} opp eller ned langs boksen${b.spanTo !== undefined ? ', også ned i en annen lane' : ''}, eller over på den andre siden. Nær et av punktene trekkes den dit.`
      : `Dra teksten i ${name(b)} dit du vil ha den${b.spanTo !== undefined ? ', også ned i en annen lane' : ''}. Nær et av punktene trekkes den dit.`;
    const keys = document.createElement('span');
    keys.className = 'textmove-keys';
    altKey = document.createElement('kbd');
    altKey.textContent = 'Alt';
    const esc = document.createElement('kbd');
    esc.textContent = 'Esc';
    keys.append(altKey, ' uten tiltrekning', esc, ' avslutt');
    text.replaceChildren(line, keys);
    o.bar.hidden = false;
    o.onChange();
  };
  const end = () => {
    if (id === null) return;
    id = null;
    preview = null;
    o.bar.hidden = true;
    o.onChange();
  };

  const startDrag = (x: number, y: number): Drag | null => {
    const L = o.layout();
    const plan = o.getPlan();
    const b = plan && id ? findBox(plan, id) : null;
    const it = L && itemOf(L);
    if (!L || !b || !it) return null;
    if (it.callout) return calloutDrag(it, b, L, x, y);
    if (!it.tsize) return null;
    if (x < it.x0 || x > it.x1 || y < it.y || y > it.y + it.h) return null;
    const size = it.tsize;
    const was = posOf(b);
    const c0 = centerOf(roomOf(it, b, L.lanes), size, was);
    const header = !!b.header && b.spanTo === undefined;
    const target = (dx: number, dy: number) => {
      const cx = c0.x + dx;
      const cy = c0.y + dy;
      // Multi Lane: lanen musen står i, ellers hele boksen
      const rooms = it.span ? spanRooms(it, L.lanes) : [];
      const room = rooms.find((r) => cy >= r.y0 && cy <= r.y1) ?? (rooms.length ? (cy < rooms[0].y0 ? rooms[0] : rooms[rooms.length - 1]) : roomOf(it, b, L.lanes));
      // Lanen kan være lavere enn teksten: da står teksten øverst i den
      const pos = posAt(room, size, cx, cy, was, o.snap());
      if (header) pos.y = pos.y >= 0.5 ? 1 : 0;
      return { pos, room };
    };
    return {
      startY: y,
      startClient: 0,
      moved: false,
      move(dy, dx) {
        preview = target(dx, dy);
        o.onChange();
      },
      again() {
        o.onChange();
      },
      end() {
        const p = preview;
        preview = null;
        if (!p || !id) return o.onChange();
        const bid = id;
        o.commit((pl) => {
          const x = findBox(pl, bid);
          if (!x) return;
          setPos(x, p.pos);
          if (x.spanTo !== undefined && p.room.lane) x.textLane = p.room.lane;
        });
        o.onChange();
      },
    };
  };

  /** Callouten dras: høyden langs boksen (eller lanen), og siden etter hvilken halvdel av boksen den er over. */
  const calloutDrag = (it: BoxItem, b: Box, L: Layout, x: number, y: number): Drag | null => {
    const cb = it.callout!.box;
    const inBox = x >= it.x0 && x <= it.x1 && y >= it.y && y <= it.y + it.h;
    const inCallout = x >= cb.x && x <= cb.x + cb.w && y >= cb.y && y <= cb.y + cb.h;
    if (!inBox && !inCallout) return null;
    const size = { w: cb.w, h: cb.h };
    const was = posOf(b);
    const c0 = { x: cb.x + cb.w / 2, y: cb.y + cb.h / 2 };
    const mid = (it.x0 + it.x1) / 2;
    const target = (dx: number, dy: number) => {
      const cx = c0.x + dx;
      const cy = c0.y + dy;
      const room = roomAt(it, b, L, cy);
      // Bare høyden flyttes fritt; sidelengs står callouten til venstre eller høyre for boksen
      const y = posAt({ ...room, x0: 0, x1: 0 }, size, 0, cy, was, o.snap()).y;
      return { pos: { x: cx < mid ? 0 : 1, y }, room };
    };
    return {
      startY: y,
      startClient: 0,
      moved: false,
      move(dy, dx) {
        preview = target(dx, dy);
        o.onChange();
      },
      again() {
        o.onChange();
      },
      end() {
        const p = preview;
        preview = null;
        if (!p || !id) return o.onChange();
        const bid = id;
        o.commit((pl) => {
          const x = findBox(pl, bid);
          if (!x) return;
          setCalloutPlace(x, p.pos);
          if (x.spanTo !== undefined && p.room.lane) x.textLane = p.room.lane;
        });
        o.onChange();
      },
    };
  };

  const node = (g: SVGGElement, tag: string, a: Record<string, string | number>) => {
    const n = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(a)) n.setAttribute(k, String(v));
    g.append(n);
    return n;
  };
  const draw = (g: SVGGElement, L: Layout) => {
    const plan = o.getPlan();
    const b = plan && id ? findBox(plan, id) : null;
    const it = itemOf(L);
    if (!b || !it) return;
    if (it.callout) return drawCallout(g, b, it, L);
    if (!it.tsize) return;
    const size = it.tsize;
    const room = preview?.room ?? roomOf(it, b, L.lanes);
    const pos = preview?.pos ?? posOf(b);
    const header = !!b.header && b.spanTo === undefined;
    const sw = Math.max(0.25, Math.min(0.5, (it.x1 - it.x0) / 40));
    // Multi Lane: lanegrensene i boksen, og lanen teksten havner i er svakt farget
    if (it.span)
      for (const r of spanRooms(it, L.lanes)) {
        const on = r.lane === room.lane;
        node(g, 'rect', { x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0, fill: o.accent, 'fill-opacity': on ? 0.16 : 0.04, stroke: o.accent, 'stroke-width': sw * 0.6, 'stroke-dasharray': '1 0.8', 'pointer-events': 'none' });
      }
    // De ni punktene: der midten av tekstfeltet kan feste seg
    const dot = Math.max(0.35, Math.min(0.9, Math.min(room.x1 - room.x0, room.y1 - room.y0) / 14));
    for (const p of GRID) {
      if (header && p.y === 0.5) continue;
      const c = centerOf(room, size, p);
      const on = Math.abs(p.x - pos.x) < 1e-3 && Math.abs(p.y - pos.y) < 1e-3;
      node(g, 'circle', { cx: c.x, cy: c.y, r: on ? dot * 1.4 : dot, fill: o.accent, 'fill-opacity': on ? 1 : 0.45, stroke: '#FFFFFF', 'stroke-width': dot * 0.35, 'pointer-events': 'none' });
    }
    // Tekstfeltet der teksten står, eller havner når musen slippes
    const c = centerOf(room, size, pos);
    const w = Math.min(size.w, it.x1 - it.x0);
    node(g, 'rect', { x: c.x - w / 2, y: c.y - size.h / 2, width: w, height: size.h, fill: o.accent, 'fill-opacity': preview ? 0.12 : 0.06, stroke: o.accent, 'stroke-width': sw, 'stroke-dasharray': '1.4 0.9', 'pointer-events': 'none' });
  };

  /** Seks punkter (tre høyder på hver side), lanene og callouten der den havner. */
  const drawCallout = (g: SVGGElement, b: Box, it: BoxItem, L: Layout) => {
    const cb = it.callout!.box;
    const size = { w: cb.w, h: cb.h };
    const room = preview?.room ?? roomOf(it, b, L.lanes);
    const xs = sidesOf(it);
    const nowX = preview ? preview.pos.x : cb.x >= it.x0 ? 1 : 0;
    const y = preview?.pos.y ?? posOf(b).y;
    const sw = Math.max(0.25, Math.min(0.5, (it.x1 - it.x0) / 40));
    if (it.span)
      for (const r of spanRooms(it, L.lanes)) {
        const on = r.lane === room.lane;
        node(g, 'rect', { x: r.x0, y: r.y0, width: r.x1 - r.x0, height: r.y1 - r.y0, fill: o.accent, 'fill-opacity': on ? 0.16 : 0.04, stroke: o.accent, 'stroke-width': sw * 0.6, 'stroke-dasharray': '1 0.8', 'pointer-events': 'none' });
      }
    const dot = Math.max(0.35, Math.min(0.9, cb.h / 5));
    for (const p of GRID) {
      if (p.x === 0.5) continue;
      const c = centerOf(room, size, p);
      const on = p.x === nowX && Math.abs(p.y - y) < 1e-3;
      node(g, 'circle', { cx: p.x ? xs.right : xs.left, cy: c.y, r: on ? dot * 1.4 : dot, fill: o.accent, 'fill-opacity': on ? 1 : 0.45, stroke: '#FFFFFF', 'stroke-width': dot * 0.35, 'pointer-events': 'none' });
    }
    const c = centerOf(room, size, { x: 0, y });
    const cx = nowX ? xs.right : xs.left;
    node(g, 'rect', { x: cx - size.w / 2, y: c.y - size.h / 2, width: size.w, height: size.h, fill: o.accent, 'fill-opacity': preview ? 0.12 : 0.06, stroke: o.accent, 'stroke-width': sw, 'stroke-dasharray': '1.4 0.9', 'pointer-events': 'none' });
  };

  o.bar.querySelector('#textmove-done')?.addEventListener('click', () => end());

  return {
    get id() {
      return id;
    },
    start,
    end,
    startDrag,
    draw,
    hits(L, x, y) {
      const it = L.items.find((i) => i.id === id);
      if (it?.kind !== 'box') return false;
      const cb = it.callout?.box;
      return (x >= it.x0 && x <= it.x1 && y >= it.y && y <= it.y + it.h) || (!!cb && x >= cb.x && x <= cb.x + cb.w && y >= cb.y && y <= cb.y + cb.h);
    },
  };
}
