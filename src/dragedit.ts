// Dra i tegningen: høyden på en boks eller Multi Lane-boks, plassen i lanen (også til en annen lane og
// sidelengs med nye datoer), høyden og rekkefølgen på lanes, og rektangelvalg med Shift.
// Under dra vises en skygge, snapping mot kantene til andre bokser og skyvingen med Ctrl.
import type { PlanFile } from './format/types';
import type { BoxItem, Item, LaneLayout, Layout } from './layout/layout';
import { createPushHint, pieceHeight, pieceRect, pinAt, pinOffset, pushDown, settle } from './pushmove';
import { addDaysIso, bounds, daysBetween, findBox, findLane, inHeaderBox, laneOf, lines, moveBox, snapshotOf } from './editmodel';
import { settleLaneGroups } from './lanegroup';
import type { Drag, EditorHost } from './editor';

const NS = 'http://www.w3.org/2000/svg';
const ACCENT = '#1F5FBF';

export interface DragEditHost {
  host: EditorHost;
  svg(): SVGSVGElement | null;
  layout(): Layout | null;
  group(): string[];
  selected(): string | null;
  /** Velger boksen uten å bygge panelet på nytt (det gjøres når endringen lagres). */
  setSelected(id: string): void;
  /** Velger lanen og tar bort valgt boks. */
  setSelectedLane(id: string): void;
  setGroup(ids: string[]): void;
  setSpan(id: string, on: boolean | string, end?: number): void;
  commit(fn: (plan: PlanFile) => void, nudgeKey?: string): void;
  toMm(clientX: number, clientY: number): { x: number; y: number };
  laneAt(y: number): LaneLayout | undefined;
  clamp(v: number, lo: number, hi: number): number;
}

export function createDragEdit(ed: DragEditHost) {
  const { host, setGroup, setSpan, commit, toMm, laneAt, clamp } = ed;
  const ghostLayer = () => {
    ed.svg()?.querySelector('g.edit-ghost')?.remove();
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'edit-overlay edit-ghost');
    g.setAttribute('pointer-events', 'none');
    ed.svg()?.append(g);
    return g;
  };
  const shape = <K extends 'rect' | 'line'>(g: SVGGElement, tag: K, attrs: Record<string, string | number>) => {
    const e = document.createElementNS(NS, tag);
    for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
    g.append(e);
    return e;
  };
  const set = (e: Element, attrs: Record<string, string | number>) => Object.entries(attrs).forEach(([k, v]) => e.setAttribute(k, String(v)));

  /** Alt holdt nede under dra: ingen snapping. */
  let snapOff = false;
  /** Ctrl holdt nede under dra: boksene under skyves ned (se pushmove.ts). */
  let pushOn = false;
  const pushHint = createPushHint();
  /**
   * Snapping mot kanten av andre bokser når høyde eller plass dras, så bunner og topper kan
   * stilles på linje uten øyemål. En stiplet hjelpelinje viser kanten, og boksen den hører til
   * rammes inn. Gjelder bokser i hele planen, også i andre lanes.
   */
  const snapper = (g: SVGGElement, skip: Set<string>) => {
    const L = ed.layout()!;
    const edges = L.items.filter((o): o is BoxItem => o.kind === 'box' && !skip.has(o.id)).flatMap((o) => [
      { y: o.y, o },
      { y: o.y + o.h, o },
    ]);
    const guide = shape(g, 'line', { x1: L.laneTitleX, x2: L.plot.x1, y1: 0, y2: 0, stroke: ACCENT, 'stroke-width': 1.5, 'stroke-dasharray': '5 3', 'vector-effect': 'non-scaling-stroke', visibility: 'hidden' });
    const mark = shape(g, 'rect', { fill: 'none', stroke: ACCENT, 'stroke-width': 1.5, 'vector-effect': 'non-scaling-stroke', visibility: 'hidden' });
    // Omtrent seks skjermpunkter, uansett zoom
    const tol = () => {
      const a = toMm(0, 0);
      const b = toMm(0, 6);
      return Math.abs(b.y - a.y) || 1;
    };
    const hide = () => {
      set(guide, { visibility: 'hidden' });
      set(mark, { visibility: 'hidden' });
    };
    return {
      /** Finner kanten nærmest en av de dragne kantene (ys). Gir hvor langt den må flyttes, eller null. */
      find(ys: number[]): { d: number; y: number; o: BoxItem } | null {
        if (snapOff) return null;
        const t = tol();
        let best: { d: number; y: number; o: BoxItem } | null = null;
        for (const y of ys)
          for (const e of edges) {
            const d = e.y - y;
            if (Math.abs(d) <= t && (!best || Math.abs(d) < Math.abs(best.d))) best = { d, y: e.y, o: e.o };
          }
        return best;
      },
      show(hit: { y: number; o: BoxItem } | null) {
        if (!hit) return hide();
        set(guide, { y1: hit.y, y2: hit.y, visibility: 'visible' });
        set(mark, { x: hit.o.x0, y: hit.o.y, width: hit.o.x1 - hit.o.x0, height: hit.o.h, visibility: 'visible' });
      },
    };
  };

  /**
   * Multi Lane-boks: bunnen dras fritt nedover lanene, i trinn på en kvart tekstlinje. Den snapper til
   * bunnen av hver lane (og til kantene på andre bokser), så den lett fyller en lane helt.
   */
  const startSpanResize = (it: BoxItem): Drag | null => {
    const L = ed.layout();
    const home = laneAt(it.y);
    if (!L || !home) return null;
    const unit = L.unit;
    const pad = home.top - home.y0;
    const below = L.lanes.slice(L.lanes.indexOf(home));
    const minBottom = it.y + (it.minH ?? unit);
    const maxBottom = below[below.length - 1].y1 - pad;
    const g = ghostLayer();
    const r = shape(g, 'rect', { x: it.x0, y: it.y, width: it.x1 - it.x0, height: it.h, fill: ACCENT, 'fill-opacity': 0.15, stroke: ACCENT, 'stroke-width': 0.4, 'stroke-dasharray': '1 0.6' });
    // Snapping til lanebunnen vises annerledes enn snapping til bokser: lanen tones, og en heltrukken
    // strek legger seg på skillelinjen mellom lanene
    const tint = shape(g, 'rect', { x: L.laneTitleX, y: 0, width: L.plot.x1 - L.laneTitleX, height: 0, fill: ACCENT, 'fill-opacity': 0.08, visibility: 'hidden' });
    const line = shape(g, 'line', { x1: L.laneTitleX, x2: L.plot.x1, y1: 0, y2: 0, stroke: ACCENT, 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke', visibility: 'hidden' });
    const snap = snapper(g, new Set([it.id]));
    // Lanebunnene trekker litt sterkere enn kantene på andre bokser: omtrent ti skjermpunkter
    const laneTol = () => Math.abs(toMm(0, 10).y - toMm(0, 0).y) || 1.5;
    let bottom = it.y + it.h;
    let filled: LaneLayout | null = null;
    return {
      startY: it.y + it.h,
      startClient: 0,
      moved: false,
      move(dy) {
        const want = clamp(it.y + it.h + dy, minBottom, maxBottom);
        filled = null;
        snap.show(null);
        const t = laneTol();
        const near = snapOff ? undefined : below.filter((l) => l.y1 - pad >= minBottom - 1e-6).find((l) => Math.abs(l.y1 - pad - want) <= t);
        if (near) {
          filled = near;
          bottom = near.y1 - pad;
        } else {
          // Kanter like ved en lanebunn (som toppen av boksene i lanen under) snapper ikke, så de ikke forveksles
          const found = snap.find([want]);
          const hit = found && below.some((l) => Math.abs(found.y - (l.y1 - pad)) < 2 * t) ? null : found;
          bottom = hit ? clamp(want + hit.d, minBottom, maxBottom) : clamp(it.y + Math.round((want - it.y) / (unit / 4)) * (unit / 4), minBottom, maxBottom);
          if (hit && Math.abs(bottom - hit.y) < 1e-6) snap.show(hit);
        }
        set(line, { y1: filled?.y1 ?? 0, y2: filled?.y1 ?? 0, visibility: filled ? 'visible' : 'hidden' });
        set(tint, filled ? { y: filled.y0, height: filled.y1 - filled.y0, visibility: 'visible' } : { visibility: 'hidden' });
        set(r, { height: bottom - it.y });
      },
      end() {
        g.remove();
        if (Math.abs(bottom - (it.y + it.h)) < 1e-6) return;
        const lane = filled ?? below.find((l) => bottom <= l.y1 - pad + 1e-6) ?? below[below.length - 1];
        const end = Math.max(0, lines(bottom - lane.top, unit));
        // Kompakt i samme lane: bunnen lagres bare for Kompakt, så «Fyll hele arket» er som før
        if (L.compact && lane.id === findBox(host.getPlan()!, it.id)?.spanTo)
          return commit((pl) => {
            const b = findBox(pl, it.id);
            if (b) b.compactSpanEnd = end;
          });
        if (filled) return setSpan(it.id, filled.id);
        setSpan(it.id, lane.id, end);
      },
    };
  };

  const startBoxResize = (it: BoxItem): Drag | null => {
    if (it.span) return startSpanResize(it);
    const lane = laneAt(it.y);
    const L0 = ed.layout();
    if (!lane || !L0) return null;
    const unit = L0.unit;
    const pad = lane.top - lane.y0;
    const minH = it.minH ?? it.h;
    const maxH = Math.max(minH, lane.y1 - pad - it.y);
    const g = ghostLayer();
    const r = shape(g, 'rect', { x: it.x0, y: it.y, width: it.x1 - it.x0, height: it.h, fill: ACCENT, 'fill-opacity': 0.15, stroke: ACCENT, 'stroke-width': 0.4, 'stroke-dasharray': '1 0.6' });
    const snap = snapper(g, new Set([it.id]));
    let h = it.h;
    return {
      startY: it.y + it.h,
      startClient: 0,
      moved: false,
      move(dy) {
        // Bunnen snapper til kanten av en annen boks, ellers trinn på en kvart tekstlinje
        const hit = snap.find([it.y + it.h + dy]);
        const want = hit ? it.y + it.h + dy + hit.d - it.y : Math.round((it.h + dy) / (unit / 4)) * (unit / 4);
        h = clamp(want, minH, maxH);
        snap.show(hit && Math.abs(h - want) < 1e-6 ? hit : null);
        set(r, { height: h });
      },
      end() {
        g.remove();
        if (Math.abs(h - it.h) < 1e-6) return;
        commit((plan) => {
          const b = findBox(plan, it.id);
          if (!b) return;
          if (h <= minH + 1e-6) delete b.height;
          else b.height = lines(h, unit);
          // Høyden alene fester ikke boksen: appen finner plassen i lanen som før
        });
      },
    };
  };

  /**
   * Flytter boksen eller milepælen `it`, og med flere valgt også de andre valgte (`ids`), like langt.
   * Ett slipp gir ett angresteg.
   */
  const startMove = (it: Item, ids: string[] = [it.id]): Drag | null => {
    const L = ed.layout();
    if (!L) return null;
    const plan0 = host.getPlan();
    const unit = L.unit;
    const many = ids.length > 1;
    type Unit = {
      it: Item;
      r: ReturnType<typeof bounds>;
      home: LaneLayout;
      span: boolean;
      /** Høyden som teller i lanen: for Multi Lane-bokser bare teksten øverst. */
      fh: number;
      /** Fra toppen av tegningen (bounds) ned til der plassen i lanen regnes fra (milepæler). */
      off: number;
      /** Kanten som snapper: selve boksen, ikke callouten. */
      bh: number;
      sideways: boolean;
      /** Bokser inne i en overskriftsboks, med avstanden fra toppen av overskriftsboksen. */
      kids: { id: string; dy: number }[];
      lane: LaneLayout;
      y: number;
      ghost?: SVGRectElement;
    };
    const unitOf = (o: Item): Unit | null => {
      const r = bounds(o);
      // Lanen boksen hører til. Et flagg øverst i lanen kan stikke litt over kanten, så toppen av
      // tegningen kan ligge i lanen over (eller over den første lanen).
      const own = plan0 ? laneOf(plan0, o.id)?.id : undefined;
      const home = L.lanes.find((l) => l.id === own) ?? laneAt(r.y0);
      if (!home) return null;
      // Multi Lane-boks: i lanen tar den bare plass til teksten øverst, så det er den som flyttes innenfor lanen
      const span = o.kind === 'box' && !!o.span;
      const fh = span ? Math.min((o as BoxItem).minH ?? r.y1 - r.y0, r.y1 - r.y0) : pieceHeight(o);
      // Egne bokser og milepæler kan også dras sidelengs til nye datoer (ikke når de følger en annen boks)
      const b = plan0 ? findBox(plan0, o.id) : null;
      const sideways = !!b?.manual && !b.follows && !!b.resolved && !(o.kind === 'box' && (o.header || o.span));
      const kids = o.kind === 'box' && o.header && !o.span ? L.items.filter((k) => inHeaderBox(o, k)).map((k) => ({ id: k.id, dy: bounds(k).y0 - r.y0 })) : [];
      return { it: o, r, home, span, fh, off: pinOffset(o), bh: o.kind === 'box' ? o.h : fh, sideways, kids, lane: home, y: r.y0 };
    };
    const lead = unitOf(it);
    if (!lead) return null;
    const units: Unit[] = [lead];
    for (const id of ids) {
      const o = id === it.id ? undefined : L.items.find((i) => i.id === id);
      const u = o && unitOf(o);
      if (u) units.push(u);
    }
    // En boks inne i en valgt overskriftsboks følger overskriftsboksen og flyttes ikke for seg
    const carried = new Set(units.flatMap((u) => u.kids.map((k) => k.id)));
    const moving = units.filter((u) => u === lead || !carried.has(u.it.id));
    for (const u of moving) u.kids = u.kids.filter((k) => !moving.some((m) => m.it.id === k.id));
    const skip = new Set(moving.flatMap((u) => [u.it.id, ...u.kids.map((k) => k.id)]));
    const { r, span } = lead;
    let g: SVGGElement | null = null;
    let target: SVGRectElement | null = null;
    let snap: ReturnType<typeof snapper> | null = null;
    const refX = it.kind === 'box' ? it.x0 : it.x;
    const anySideways = moving.some((u) => u.sideways);
    let days = 0;
    let xShift = 0;
    let last = { dy: 0, dx: 0 };
    // Ctrl: bokser i lanen som treffes, skyves ned, med ny topp og lanen de står i
    const laneOfId = new Map((plan0?.lanes ?? []).flatMap((l) => l.boxes.map((b) => [b.id, l.id] as const)));
    let pushed = new Map<string, { y: number; lane: LaneLayout }>();
    const pushGhosts = new Map<string, SVGRectElement>();
    const first = L.lanes[0];
    const lastLane = L.lanes[L.lanes.length - 1];
    /** Plassen for `u` når toppen ønskes ved `top`. `exact`: toppen skal ikke rundes av (snappet, eller fulgt av en annen). */
    const place = (u: Unit, top: number, exact: boolean) => {
      // Boksen kan dras til en annen lane; midten av boksen bestemmer hvilken
      // Regnes fra plassen i lanen; for en milepæl ligger den litt under toppen av tegningen (u.off)
      const lane = laneAt(clamp(top + u.off + u.fh / 2, first.y0, lastLane.y1 - 1e-3)) ?? u.home;
      const pad = lane.top - lane.y0;
      const maxY = Math.max(lane.top, lane.y1 - pad - u.fh) - u.off;
      // Ellers trinn på en kvart tekstlinje
      const want = exact ? top : lane.top - u.off + Math.round((top + u.off - lane.top) / (unit / 4)) * (unit / 4);
      // I samme lane står bunnen av en Multi Lane-boks fast, så toppen kan flyttes ned uten at bunnen følger
      u.lane = lane;
      u.y = clamp(want, lane.top - u.off, u.span && lane === u.home ? Math.min(maxY, u.r.y1 - u.fh) : maxY);
      return want;
    };
    /** Med Ctrl: hvilke bokser som skyves ned, og skyggene som viser hvor de havner. */
    const showPush = (g: SVGGElement) => {
      pushed = new Map();
      if (pushOn)
        for (const lane of new Set(moving.map((u) => u.lane))) {
          const dx = (u: Unit) => (u.sideways ? xShift : 0);
          const movers = moving.filter((u) => u.lane === lane).map((u) => ({ id: u.it.id, x0: u.r.x0 + dx(u), x1: u.r.x1 + dx(u), y0: u.y + u.off, y1: u.y + u.off + u.fh }));
          // Overskrifts- og Multi Lane-bokser skyves ikke; boksene inni en overskriftsboks som flyttes, følger den
          const others = L.items.filter((o) => laneOfId.get(o.id) === lane.id && !skip.has(o.id) && !(o.kind === 'box' && (o.header || o.span))).map(pieceRect);
          for (const [id, y] of pushDown(movers, others)) pushed.set(id, { y, lane });
        }
      for (const [id, e] of pushGhosts) if (!pushed.has(id)) (e.remove(), pushGhosts.delete(id));
      for (const [id, { y }] of pushed) {
        const o = L.items.find((i) => i.id === id)!;
        const b = pieceRect(o);
        let e = pushGhosts.get(id);
        if (!e) {
          e = shape(g, 'rect', { x: b.x0, width: b.x1 - b.x0, height: b.y1 - b.y0, fill: ACCENT, 'fill-opacity': 0.08, stroke: ACCENT, 'stroke-width': 0.3, 'stroke-dasharray': '0.6 0.6' });
          pushGhosts.set(id, e);
        }
        set(e, { y });
      }
      pushHint.show(pushOn);
    };
    const drag: Drag = {
      startY: r.y0,
      startClient: 0,
      moved: false,
      again() {
        if (g) drag.move(last.dy, last.dx);
      },
      move(dy, dx) {
        last = { dy, dx };
        if (anySideways) {
          // Hele dager: datoen under venstre kant (midten for milepæler) bestemmer forskyvningen
          const x = clamp(refX + dx, L.plot.x0, L.plot.x1 - 1e-3);
          days = daysBetween(L.dateAt(refX), L.dateAt(x));
          const nx = L.xOfDate(addDaysIso(L.dateAt(refX), days));
          const ox = L.xOfDate(L.dateAt(refX));
          xShift = nx !== null && ox !== null ? nx - ox : dx;
        }
        if (!g) {
          g = ghostLayer();
          // Lanen boksen havner i, markert svakt (bare når én boks dras)
          if (!many) target = shape(g, 'rect', { x: L.laneTitleX, y: lead.home.y0, width: L.plot.x1 - L.laneTitleX, height: lead.home.y1 - lead.home.y0, fill: ACCENT, 'fill-opacity': 0.06 });
          for (const u of moving) u.ghost = shape(g, 'rect', { x: u.r.x0, y: u.r.y0, width: u.r.x1 - u.r.x0, height: u.r.y1 - u.r.y0, fill: ACCENT, 'fill-opacity': 0.15, stroke: ACCENT, 'stroke-width': 0.4, 'stroke-dasharray': '1 0.6' });
        }
        // Topp eller bunn på boksen det dras i snapper til kanten av en annen boks. De andre valgte flyttes like langt.
        if (!snap) snap = snapper(g, skip);
        const top = r.y0 + dy;
        const hit = it.kind === 'box' ? snap.find(span ? [top] : [top, top + lead.bh]) : null;
        const want = place(lead, hit ? top + hit.d : top, !!hit);
        const shift = want - r.y0;
        // Ikke rundet av for seg, så de valgte står like i forhold til hverandre
        for (const u of moving) if (u !== lead) place(u, u.r.y0 + shift, true);
        snap.show(hit && Math.abs(lead.y - want) < 1e-6 ? hit : null);
        for (const u of moving) {
          set(u.ghost!, u.span && u.lane === u.home ? { y: u.y, height: u.r.y1 - u.y } : { y: u.y, height: u.r.y1 - u.r.y0 });
          set(u.ghost!, { x: u.r.x0 + (u.sideways ? xShift : 0) });
        }
        if (target) set(target, { y: lead.lane.y0, height: lead.lane.y1 - lead.lane.y0, 'fill-opacity': lead.lane === lead.home ? 0 : 0.06 });
        showPush(g);
      },
      end() {
        g?.remove();
        pushHint.hide();
        const vertical = moving.some((u) => !(Math.abs(u.y - u.r.y0) < 1e-6 && u.lane === u.home));
        if (!vertical && !days) return;
        if (!many) ed.setSelected(it.id);
        const shiftDates = (plan: PlanFile) => {
          if (!days) return;
          for (const u of moving) {
            const b = u.sideways ? findBox(plan, u.it.id) : null;
            if (b?.resolved) b.resolved = { ...b.resolved, start: addDaysIso(b.resolved.start, days), finish: addDaysIso(b.resolved.finish, days) };
          }
        };
        const pushing = pushOn;
        const applyMove = (plan: PlanFile) => {
          if (!vertical) return shiftDates(plan);
          shiftDates(plan);
          for (const u of moving) {
            const { lane, home, y } = u;
            // Med «Fyll hele arket» fordeles ledig plass likt på lanene. Slippes boksen lenger ned enn
            // innholdet i lanen gikk, ville lanen blitt høyere og lanene over lavere, så boksen havnet
            // nesten der den var. Lanen beholder derfor høyden den har, så boksen står der den ble sluppet.
            const pl = findLane(plan, lane.id);
            if (!L.compact && pl && !pl.height && y + (u.r.y1 - u.r.y0) - lane.y0 > lane.minH + 1e-6) pl.height = lines(lane.y1 - lane.y0, unit);
            // En overskriftsboks tar med seg boksene som ligger inne i den
            for (const m of [{ id: u.it.id, dy: 0 }, ...u.kids]) {
              if (lane !== home) moveBox(plan, m.id, lane.id);
              const b = findBox(plan, m.id);
              // I Kompakt lagres plassen bare for Kompakt, så «Fyll hele arket» er som før.
              // Til en annen lane gjelder plassen begge, den gamle hører til forrige lane.
              if (b) {
                const mi = L.items.find((i) => i.id === m.id);
                const at = lines(y + m.dy + (mi ? pinOffset(mi) : 0) - lane.top, unit);
                if (!L.compact || lane !== home) b.top = at;
                if (L.compact) b.compactTop = at;
                else if (lane !== home) delete b.compactTop;
              }
              // Multi Lane-boks i en annen lane: den går like mange lanes ned som før
              if (b && u.span && m.id === u.it.id && lane !== home && b.spanTo !== undefined) {
                const from = L.lanes.findIndex((l) => l.id === b.spanTo);
                const shift = L.lanes.indexOf(lane) - L.lanes.indexOf(home);
                if (from >= 0) b.spanTo = L.lanes[clamp(from + shift, L.lanes.indexOf(lane), L.lanes.length - 1)].id;
              }
            }
          }
        };
        if (!pushing) return commit(applyMove);
        // Ctrl: de skjøvne boksene festes der de havner. Løse bokser som ellers ville hoppet, festes der de står.
        const apply = (plan: PlanFile) => {
          applyMove(plan);
          for (const [id, { y, lane }] of pushed) {
            const b = findBox(plan, id);
            if (b) pinAt(b, lines(y - lane.top, unit), L.compact);
          }
        };
        const trial = snapshotOf(plan0!);
        apply(trial);
        const lanes = new Set(moving.flatMap((u) => [u.lane.id, u.home.id]));
        const extra = settle(trial, L, lanes, (p) => host.layoutOf(p), new Set(pushed.keys()));
        commit((plan) => {
          apply(plan);
          for (const [id, { at, side }] of extra) {
            const b = findBox(plan, id);
            if (!b) continue;
            if (!Number.isNaN(at)) pinAt(b, at, L.compact);
            if (side) b.calloutSide = side;
          }
        });
      },
    };
    return drag;
  };

  const startLaneResize = (ln: LaneLayout): Drag | null => {
    const L = ed.layout();
    if (!L) return null;
    const unit = L.unit;
    const g = ghostLayer();
    const lineAttrs = { x1: L.laneTitleX, x2: L.plot.x1, 'vector-effect': 'non-scaling-stroke' };
    const ghost = shape(g, 'line', { ...lineAttrs, y1: ln.y1, y2: ln.y1, stroke: ACCENT, 'stroke-width': 2 });
    // Rød stiplet strek: lanen kan ikke bli lavere enn innholdet
    const floor = shape(g, 'line', { ...lineAttrs, y1: ln.y0 + ln.minH, y2: ln.y0 + ln.minH, stroke: '#D0021B', 'stroke-width': 2, 'stroke-dasharray': '6 4', visibility: 'hidden' });
    const startH = ln.y1 - ln.y0;
    let h = startH;
    return {
      startY: ln.y1,
      startClient: 0,
      moved: false,
      move(dy) {
        const raw = Math.round((startH + dy) / (unit / 4)) * (unit / 4);
        h = Math.max(ln.minH, raw);
        set(ghost, { y1: ln.y0 + h, y2: ln.y0 + h });
        set(floor, { visibility: raw < ln.minH ? 'visible' : 'hidden' });
      },
      end() {
        g.remove();
        if (Math.abs(h - startH) < 1e-6 && ln.manual) return;
        commit((plan) => {
          const lane = findLane(plan, ln.id);
          if (lane) lane.height = lines(h, unit);
        });
      },
    };
  };

  /** Dra lane-navnet opp eller ned for å endre rekkefølgen. */
  const startLaneMove = (ln: LaneLayout): Drag | null => {
    const L = ed.layout();
    if (!L) return null;
    const others = L.lanes.filter((x) => x !== ln);
    let g: SVGGElement | null = null;
    let rect: SVGRectElement | null = null;
    let mark: SVGLineElement | null = null;
    let k = L.lanes.indexOf(ln);
    const h = ln.y1 - ln.y0;
    return {
      startY: ln.y0,
      startClient: 0,
      moved: false,
      move(dy) {
        if (!g) {
          g = ghostLayer();
          rect = shape(g, 'rect', { x: L.laneTitleX, y: ln.y0, width: L.plot.x0 - L.laneTitleX, height: h, fill: ACCENT, 'fill-opacity': 0.15, stroke: ACCENT, 'stroke-width': 0.4, 'stroke-dasharray': '1 0.6' });
          mark = shape(g, 'line', { x1: L.laneTitleX, x2: L.plot.x1, y1: 0, y2: 0, stroke: ACCENT, 'stroke-width': 3, 'vector-effect': 'non-scaling-stroke' });
        }
        const mid = ln.y0 + dy + h / 2;
        // Ny plass: foran den første lanen som har midten sin under midten av den som dras
        k = others.findIndex((o) => (o.y0 + o.y1) / 2 > mid);
        if (k < 0) k = others.length;
        const at = k < others.length ? others[k].y0 : others[others.length - 1]?.y1 ?? ln.y1;
        set(rect!, { y: clamp(ln.y0 + dy, L.lanes[0].y0, L.lanes[L.lanes.length - 1].y1 - h) });
        set(mark!, { y1: at, y2: at });
      },
      end() {
        g?.remove();
        if (k === L.lanes.indexOf(ln)) return;
        const before = others[k]?.id;
        const last = others[others.length - 1]?.id;
        ed.setSelectedLane(ln.id);
        commit((plan) => {
          const i = plan.lanes.findIndex((x) => x.id === ln.id);
          if (i < 0) return;
          const [lane] = plan.lanes.splice(i, 1);
          const j = before ? plan.lanes.findIndex((x) => x.id === before) : plan.lanes.findIndex((x) => x.id === last) + 1;
          plan.lanes.splice(Math.max(0, j), 0, lane);
          settleLaneGroups(plan, lane.id);
        });
      },
    };
  };

  /** Shift + dra på tom plass: velg alle bokser rektangelet berører. */
  const startMarquee = (x: number, y: number): Drag | null => {
    const L = ed.layout();
    if (!L) return null;
    let g: SVGGElement | null = null;
    let rect: SVGRectElement | null = null;
    let x1 = x;
    let y1 = y;
    const box = () => ({ x0: Math.min(x, x1), x1: Math.max(x, x1), y0: Math.min(y, y1), y1: Math.max(y, y1) });
    return {
      startY: y,
      startClient: 0,
      moved: false,
      move() {},
      moveXY(px, py) {
        x1 = px;
        y1 = py;
        if (!g) {
          g = ghostLayer();
          rect = shape(g, 'rect', { fill: ACCENT, 'fill-opacity': 0.08, stroke: ACCENT, 'stroke-width': 1, 'vector-effect': 'non-scaling-stroke', 'stroke-dasharray': '4 3' });
        }
        const b = box();
        set(rect!, { x: b.x0, y: b.y0, width: b.x1 - b.x0, height: b.y1 - b.y0 });
      },
      end() {
        g?.remove();
        const b = box();
        const hit = L.items.filter((it) => {
          const r = bounds(it);
          return r.x1 >= b.x0 && r.x0 <= b.x1 && r.y1 >= b.y0 && r.y0 <= b.y1;
        }).map((it) => it.id);
        const group = ed.group();
        const selected = ed.selected();
        const base = group.length ? group : selected ? [selected] : [];
        setGroup([...new Set([...base, ...hit])]);
      },
    };
  };

  return {
    startBoxResize,
    startMove,
    startLaneResize,
    startLaneMove,
    startMarquee,
    /** Alt og Ctrl under dra, satt av editoren fra tastene. */
    keys: {
      get snapOff() {
        return snapOff;
      },
      set snapOff(v: boolean) {
        snapOff = v;
      },
      get pushOn() {
        return pushOn;
      },
      set pushOn(v: boolean) {
        pushOn = v;
      },
    },
  };
}
