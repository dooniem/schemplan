import type { Box, PlanFile, PlanImage } from './format/types';
import type { LaneLayout, Layout } from './layout/layout';
import { BASELINE_KEYS } from './layout/baseline';
import { CHANGE_KEYS, FERIE_KEY, PROGRESS_KEY } from './layout/layout';
import type { createCtxMenu, CtxGroup, CtxItem } from './ctxmenu';
import type { AreaEdge, AreaEdit } from './areaedit';
import type { LaneWidthEdit } from './lanewidthui';
import type { Edge } from './links';
import { mergedInto, mergeTargets, SPLIT_HINT } from './lanemerge';
import { laneName } from './lanepick';
import { canTakeHeight } from './heightcopy';
import type { ImageEdit } from './imageedit';
import { CALENDAR_KEY, calendarAt } from './calendarui';
import { frontMenuItem, setFront } from './frontui';
import { datesMenuItem } from './boxdatesui';
import { setBoxDates } from './layout/boxdates';
import { marksMenuItems, setMarks } from './marksui';
import { MARK_NAMES, markName, markOfKey, type MarkKind } from './layout/marks';
import { findGroup } from './lanegroup';
import { laneGroupItems, laneGroupMenu, type GroupKit } from './lanegroupui';
import { findBox, findLane, lines, newBox, newMilestone, pasteBoxes, pinned, unpinBox } from './editmodel';
import { plainText } from './format/text';
import { formatLong } from './layout/dates';
import { boxTrade, setBoxTrade } from './trades';
import type { BoxPanelHost } from './boxpanel';
import type { EditorHost } from './editor';

/** Det høyreklikkmenyene trenger fra editoren. */
export interface EditMenusHost extends Pick<BoxPanelHost,
  'calRange' | 'commit' | 'setSpan' | 'setHeader' | 'createTrade' | 'setLegendItem' | 'legendName' | 'removeSelected' | 'copySelected'
  | 'select' | 'selectTrade' | 'boxName' | 'edgeWord' | 'startFollowPick' | 'stopFollowing' | 'startTextMove' | 'startHeightCopy' | 'canCopyHeight'> {
  host: EditorHost;
  // Det som endrer seg mens du redigerer
  active(): boolean;
  layout(): Layout | null;
  group(): string[];
  selected(): string | null;
  clipboard(): { box: Box; lane: string; symbol?: PlanImage; followText?: string }[];
  /** Velg én boks; `clearGroup` tømmer flervalget først. */
  setSelected(id: string, clearGroup?: boolean): void;
  canMoveText: boolean;
  // Verktøy og moduser i editoren
  ctx: ReturnType<typeof createCtxMenu>;
  areaEdit: Pick<AreaEdit, 'menu'>;
  laneWidth: Pick<LaneWidthEdit, 'menu'>;
  images: ImageEdit;
  groupKit: () => GroupKit;
  toMm: (clientX: number, clientY: number) => { x: number; y: number };
  boxAt: (e: MouseEvent) => string | null;
  laneAt: (y: number) => LaneLayout | undefined;
  inHeader: (e: MouseEvent) => boolean;
  addLane: (afterId: string | null) => void;
  addSymbols: (pl: PlanFile, pairs: [PlanImage | undefined, Box][]) => void;
  removeLaneById: (id: string) => void;
  startLaneMerge: (id: string) => void;
  splitLaneOut: (id: string) => void;
  copyToClipboard: () => void;
  sameHeightAsSelected: (id: string, ids: string[]) => void;
  selectLane: (id: string | null) => void;
  selectHeader: () => void;
}

/** Høyreklikkmenyene på arket: bokser, milepæler, lanes, kalender, bilder og tomt ark. */
export function createEditMenus(ed: EditMenusHost) {
  const { host, ctx, images, calRange, commit, setSpan, setHeader, createTrade, setLegendItem, legendName, removeSelected, copySelected, select, selectTrade, boxName, edgeWord,
    startFollowPick, stopFollowing, startTextMove, startHeightCopy, groupKit, toMm, boxAt, laneAt, inHeader, addLane, addSymbols, removeLaneById, startLaneMerge, splitLaneOut,
    copyToClipboard, sameHeightAsSelected, selectLane, selectHeader } = ed;
  const { placedOf, deletePoint, setImageMode, imageMenu, insertItem, insertNoteItem, milestoneImageGroup } = images;
  /** Ny lane rett over lanen: etter lanen foran den i rekkefølgen, eller først. */
  const addLaneAbove = (id: string) => {
    const lanes = host.getPlan()?.lanes ?? [];
    const i = lanes.findIndex((l) => l.id === id);
    addLane(i > 0 ? lanes[i - 1].id : null);
  };
  // ---- Samme høyde som en annen boks ----
  /** Høyreklikk-valgene for å gi andre bokser samme høyde som `id`. Med flere valgt også «de valgte». */
  const sameHeightItems = (id: string): CtxItem[] => {
    const plan = host.getPlan();
    if (!plan || !ed.canCopyHeight || !canTakeHeight(findBox(plan, id))) return [];
    const group = ed.group();
    const others = group.includes(id) ? group.filter((x) => x !== id && canTakeHeight(findBox(plan, x))) : [];
    return [
      ...(others.length
        ? [{ label: 'Gi de valgte samme høyde', icon: 'sameHeight' as const, hint: `${others.length === 1 ? 'Den andre valgte boksen' : `De ${others.length} andre valgte boksene`} blir like høye som denne. Får ikke teksten plass, havner den i callout.`, onSelect: () => sameHeightAsSelected(id, others) }]
        : []),
      { label: 'Gi andre bokser samme høyde …', icon: 'sameHeight', hint: 'Klikk boksene som skal bli like høye som denne. Får ikke teksten plass, havner den i callout. Esc avslutter.', onSelect: () => startHeightCopy(id) },
    ];
  };
  /** Kan teksten i boksen flyttes? Ikke milepæler. Står teksten i callout, flyttes callouten. */
  const inCallout = (id: string) => {
    const it = ed.layout()?.items.find((i) => i.id === id);
    return it?.kind === 'box' && !!it.callout;
  };
  const canMoveText = (id: string) => {
    const it = ed.layout()?.items.find((i) => i.id === id);
    return it?.kind === 'box' && (!!it.text || !!it.callout);
  };
  /** Høyreklikk på en egen boks: følg start eller slutt på en annen boks. */
  const followGroup = (plan: PlanFile, b: Box): CtxGroup => {
    const f = b.follows;
    const t = f ? findBox(plan, f.box) : null;
    const item = (edge: Edge): CtxItem => ({
      label: edge === 'start' ? 'Følg startdatoen til …' : 'Følg sluttdatoen til …',
      icon: 'link',
      checked: f?.edge === edge ? true : undefined,
      hint:
        f?.edge === edge
          ? `Følger ${edgeWord(edge)} til ${boxName(t)}. Velg igjen for å bytte boks.`
          : 'Klikk så boksen den skal følge. Når den boksen flytter seg, også ved oppdatering fra Project, flyttes denne like mange dager.',
      onSelect: () => startFollowPick(b.id, edge),
    });
    return {
      items: [
        item('start'),
        item('finish'),
        ...(f ? [{ label: 'Slutt å følge', icon: 'unlink' as const, hint: 'Boksen blir stående med datoene den har nå.', onSelect: () => stopFollowing(b.id) }] : []),
      ],
    };
  };
  /** Boksene et valg i høyreklikkmenyen gjelder: alle valgte når boksen er blant dem, ellers bare den. */
  const marksTargets = (plan: PlanFile, id: string): Box[] =>
    (ed.group().includes(id) ? ed.group() : [id]).map((x) => findBox(plan, x)).filter((x): x is Box => !!x && !x.resolved?.isMilestone);
  /** Høyreklikk i tegningen. */
  const open = (e: MouseEvent) => {
    const active = ed.active();
    const layoutNow = ed.layout();
    const group = ed.group();
    const selected = ed.selected();
    const clipboard = ed.clipboard();
    if (!active || !layoutNow) return;
    const plan = host.getPlan();
    const p = toMm(e.clientX, e.clientY);
    const L = layoutNow;
    // Høyreklikk på kanten av planområdet eller et punkt på den
    const areaT = (e.target as Element | null)?.closest?.('.area-pt, .area-mid, .area-edge');
    if (plan && areaT && L.area) {
      e.preventDefault();
      ed.areaEdit.menu(e, areaT.getAttribute('data-edge') as AreaEdge, areaT.classList.contains('area-pt') ? Number(areaT.getAttribute('data-i')) : -1);
      return;
    }
    // Høyreklikk på et bilde eller et punkt i punktbeskjæringen
    const imgT = (e.target as Element | null)?.closest?.('g.images > g[data-image], .img-size, .img-rot, .img-crop, .img-pt, .img-mid, .note-tip, .note-bend, g.note-arrows > g[data-arrow]');
    if (plan && imgT) {
      e.preventDefault();
      if (imgT.classList.contains('img-pt')) {
        const i = Number(imgT.getAttribute('data-i'));
        const n = placedOf(images.selected!)?.points?.length ?? 0;
        ctx.open(e.clientX, e.clientY, 'Punkt', [
          { items: [{ label: 'Slett punkt', icon: 'trash', kbd: 'Ctrl+klikk', disabled: n <= 3, hint: n <= 3 ? 'Mangekanten må ha minst tre punkter.' : 'Kantene på hver side slås sammen.', onSelect: () => deletePoint(i) }] },
          { items: [{ label: 'Ferdig med punktene', icon: 'check', kbd: 'Enter', hint: 'Avslutter punktbeskjæringen. Bildet er fortsatt valgt.', onSelect: () => setImageMode('points') }] },
        ], 'Rediger punkter');
      } else imageMenu(e, imgT.getAttribute('data-image') ?? imgT.getAttribute('data-arrow') ?? images.selected!);
      return;
    }
    // Utenfor lanene (marger, kalender, forklaring): bare bilder kan settes inn
    const sheetMenu = () => {
      e.preventDefault();
      ctx.open(e.clientX, e.clientY, 'Arket', [{ items: [insertItem(p), insertNoteItem(p)] }]);
    };
    // Høyreklikk i forklaringen: skjul oppføringen eller endre den
    const legHit = (e.target as Element | null)?.closest?.('g[data-trade], g[data-legend]');
    if (plan && legHit) {
      e.preventDefault();
      const key = legHit.getAttribute('data-trade') ?? legHit.getAttribute('data-legend')!;
      const legMark = markOfKey(key);
      const isTrade = key !== FERIE_KEY && key !== PROGRESS_KEY && !(Object.values(BASELINE_KEYS) as string[]).includes(key) && !(Object.values(CHANGE_KEYS) as string[]).includes(key) && !legMark;
      // Valgte bokser (ikke milepæler) kan få faget herfra
      const ids = (group.length ? group : selected ? [selected] : []).filter((id) => {
        const x = findBox(plan, id);
        return x && !x.resolved?.isMilestone;
      });
      const n = ids.length;
      ctx.open(e.clientX, e.clientY, legendName(key), [
        ...(isTrade && n
          ? [{
              items: [{
                label: n === 1 ? 'Gi valgt boks dette faget' : `Gi ${n} valgte bokser dette faget`,
                icon: 'tag' as const,
                hint: 'Boksene får fargen til faget, med mindre de har egen farge.',
                disabled: ids.every((id) => boxTrade(findBox(plan, id)!) === key),
                onSelect: () => commit((pl) => setBoxTrade(pl, ids, key)),
              }],
            }]
          : []),
        ...(legMark && n
          ? [{
              items: [{
                label: n === 1 ? 'Merk valgt boks' : `Merk ${n} valgte bokser`,
                icon: legMark === 'loud' ? ('speaker' as const) : legMark === 'night' ? ('moon' as const) : ('image' as const),
                hint: `Gir boksene merket ${legMark === 'custom' ? markName('custom', plan.plan.layout.customMark?.name) : MARK_NAMES[legMark].toLowerCase()}.`,
                disabled: ids.every((id) => !!findBox(plan, id)![legMark]),
                onSelect: () => commit((pl) => setMarks(pl, ids, legMark, true)),
              }],
            }]
          : []),
        {
          items: [
            { label: isTrade ? 'Endre tekst og farge' : 'Endre tekst', icon: 'pencil', kbd: 'Klikk', hint: 'Åpner oppføringen i panelet til høyre.', onSelect: () => selectTrade(key) },
            { label: 'Skjul i forklaringen', icon: 'hide', hint: legMark ? 'Ikonene står fortsatt på boksene. Vis oppføringen igjen fra panelet når ingenting er valgt.' : 'Boksene beholder fargen. Vis den igjen fra panelet når ingenting er valgt.', onSelect: () => setLegendItem(key, { hidden: true }) },
          ],
        },
        {
          items: [
            {
              label: n ? 'Nytt fag til valgte' : 'Nytt fag',
              icon: 'plus',
              hint: n ? `Lager et nytt fag og gir det til ${n === 1 ? 'valgt boks' : `de ${n} valgte boksene`}. Navn og farge velger du i panelet.` : 'Lager et nytt fag. Navn og farge velger du i panelet, og bokser får faget fra boksens panel.',
              onSelect: () => createTrade(ids),
            },
          ],
        },
      ], 'Forklaring');
      return;
    }
    if (plan && inHeader(e)) {
      e.preventDefault();
      ctx.open(e.clientX, e.clientY, 'Topptekst', [
        { items: [{ label: 'Endre overskrift og tekst til høyre', icon: 'pencil', kbd: 'Dobbeltklikk', hint: 'Åpner toppteksten i panelet til høyre.', onSelect: () => selectHeader() }] },
        { items: [insertItem(p), insertNoteItem(p)] },
      ]);
      return;
    }
    if (plan && calendarAt(L, p)) {
      e.preventDefault();
      ctx.open(e.clientX, e.clientY, 'Kalender', [
        { items: [{ label: 'Endre tekststørrelse i kalenderen', icon: 'pencil', hint: 'Åpner kalenderen i panelet til høyre.', onSelect: () => selectTrade(CALENDAR_KEY) }] },
      ]);
      return;
    }
    if (!plan) return;
    if (p.x < L.laneTitleX || p.x > L.plot.x1) return sheetMenu();
    const ln = laneAt(p.y);
    const lane = ln && findLane(plan, ln.id);
    if (!ln || !lane) return sheetMenu();
    e.preventDefault();
    const hitId = boxAt(e);
    const box = hitId ? findBox(plan, hitId) : null;
    const onTitle = p.x < L.plot.x0;
    const gb = onTitle ? L.laneGroups.find((x) => p.x >= x.x0 && p.x < x.x1 && p.y >= x.y0 && p.y < x.y1) : undefined;
    const lgr = gb && findGroup(plan, gb.id);
    if (lgr) {
      ctx.open(e.clientX, e.clientY, plainText(lgr.name.replace(/\|/g, ' ')) || 'Gruppe', laneGroupMenu(groupKit(), plan, lgr), 'Gruppe');
    } else if (onTitle) {
      // Sammenslåtte lanes vises ikke igjen herfra. De skilles ut fra lanen de er slått sammen med.
      const hiddenLanes = plan.lanes.filter((x) => x.shown && x.hidden && !x.mergedInto);
      ctx.open(e.clientX, e.clientY, plainText(lane.name), [
        ...(L.compact ? [] : [{
          heading: 'Høyde',
          items: [
            { label: 'Automatisk', radio: true, checked: !lane.height, hint: 'Så høy som innholdet krever, og fyller ledig plass.', onSelect: () => commit((pl) => delete findLane(pl, ln.id)!.height) },
            { label: 'Fast', radio: true, checked: !!lane.height, hint: 'Beholder høyden. Dra i nederste kant av lane-navnet for å endre den.', onSelect: () => commit((pl) => (findLane(pl, ln.id)!.height = lines(ln.y1 - ln.y0, L.unit))) },
          ],
        }]),
        ed.laneWidth.menu(),
        {
          items: [
            { label: 'Endre navn og farge', icon: 'pencil', kbd: 'Dobbeltklikk', hint: 'Åpner lanen i panelet til høyre.', onSelect: () => selectLane(ln.id) },
            { label: 'Ny lane over', icon: 'laneAddAbove', hint: 'Lanen lages i appen og følger ikke Project.', onSelect: () => addLaneAbove(ln.id) },
            { label: 'Ny lane under', icon: 'laneAdd', hint: 'Lanen lages i appen og følger ikke Project.', onSelect: () => addLane(ln.id) },
            { label: 'Slå sammen med …', icon: 'merge', hint: 'Klikk lanen den skal slås sammen med. Bokser og milepæler flyttes dit, og denne lanen blir borte.', disabled: !mergeTargets(plan, ln.id).length, onSelect: () => startLaneMerge(ln.id) },
          ],
        },
        { items: mergedInto(plan, ln.id).map((m) => ({ label: `Skill ut ${laneName(m.name)} igjen`, icon: 'merge' as const, hint: SPLIT_HINT, onSelect: () => splitLaneOut(m.id) })) },
        { items: laneGroupItems(groupKit(), plan, ln.id) },
        {
          items: [
            lane.manual
              ? { label: 'Slett lane', icon: 'trash', danger: true, kbd: 'Delete', hint: 'Lanen er laget i appen og blir borte. Angre med Ctrl+Z.', disabled: L.lanes.length <= 1, onSelect: () => removeLaneById(ln.id) }
              : { label: 'Skjul lane', icon: 'hide', kbd: 'Delete', hint: 'Lanen skjules. Vis den igjen fra denne menyen.', disabled: L.lanes.length <= 1, onSelect: () => removeLaneById(ln.id) },
          ],
        },
        {
          heading: hiddenLanes.length ? 'Skjulte lanes' : undefined,
          items: hiddenLanes.map((hl) => ({ label: plainText(hl.name), icon: 'show' as const, hint: 'Vis lanen igjen på samme plass.', onSelect: () => commit((pl) => delete findLane(pl, hl.id)!.hidden) })),
        },
      ], 'Lane');
    } else if (box) {
      const id = box.id;
      const ms = !!box.resolved?.isMilestone;
      const dates = box.resolved ? (ms ? formatLong(box.resolved.start) : `${formatLong(box.resolved.start)} – ${formatLong(box.resolved.finish)}`) : '';
      // Bilde som symbol: gjelder alle valgte milepæler når milepælen er blant dem
      const msIds = ms ? (group.includes(id) ? group.filter((x) => findBox(plan, x)?.resolved?.isMilestone) : [id]) : [];
      ctx.open(e.clientX, e.clientY, plainText(box.text) || (ms ? 'Milepæl' : 'Boks'), [
        ...(ms ? [milestoneImageGroup(plan, msIds)] : []),
        ...(box.manual ? [followGroup(plan, box)] : []),
        {
          items: ms
            ? []
            : [
                { label: 'Overskriftsboks', icon: 'header', checked: !!box.header, hint: 'Teksten øverst, og andre bokser kan ligge inne i boksen.', onSelect: () => setHeader(id, !box.header) },
                { label: 'Multi Lane-boks', icon: 'span', checked: box.spanTo !== undefined, hint: 'Går ned over lanen under uten å gjøre lanene høyere. Velg hvor langt i panelet, eller dra i streken nederst.', onSelect: () => setSpan(id, box.spanTo === undefined) },
                // Gjelder alle valgte bokser når boksen er blant dem
                frontMenuItem(marksTargets(plan, id), (v) => commit((pl) => setFront(pl, marksTargets(plan, id).map((x) => x.id), v))),
              ],
        },
        // Høylytt arbeid og nattarbeid: gjelder alle valgte bokser når boksen er blant dem
        ...(ms ? [] : [{ items: marksMenuItems(plan, marksTargets(plan, id), (k: MarkKind, v: boolean) => commit((pl) => setMarks(pl, marksTargets(plan, id).map((x) => x.id), k, v))) }]),
        // Datoene: gjelder alle valgte bokser når boksen er blant dem
        ...(ms ? [] : [{ items: [datesMenuItem(plan, marksTargets(plan, id), (v) => commit((pl) => setBoxDates(pl, marksTargets(plan, id).map((x) => x.id), v)))] }]),
        {
          items: [
            { label: 'Dupliser', icon: 'copy', kbd: 'Ctrl+D', hint: 'Lager en kopi rett under. Kopien følger ikke Project.', onSelect: () => { ed.setSelected(id); copySelected(); } },
            { label: 'Kopier', icon: 'copy', kbd: 'Ctrl+C', hint: 'Lim inn i en annen lane med Ctrl+V eller høyreklikk der.', onSelect: () => { if (!ed.group().includes(id)) ed.setSelected(id, true); copyToClipboard(); } },
          ],
        },
        {
          items: [
            ...sameHeightItems(id),
            ...(ms || !ed.canMoveText || !canMoveText(id) ? [] : [inCallout(id)
                  ? { label: 'Flytt callouten fritt …', icon: 'textMove' as const, hint: 'Dra callouten opp eller ned langs boksen, eller over på den andre siden. Streken fra boksen følger med; hold Alt for å slippe tiltrekningen. Esc avslutter.', onSelect: () => startTextMove(id) }
                  : { label: 'Flytt teksten fritt …', icon: 'textMove' as const, hint: 'Dra teksten dit du vil ha den i boksen. Nær et av de ni punktene trekkes den dit; hold Alt for å slippe det. Esc avslutter.', onSelect: () => startTextMove(id) }]),
            ...(ms ? [] : [{ label: 'Standard høyde', icon: 'height' as const, hint: box.height ? 'Så høy som teksten krever.' : 'Boksen har allerede standard høyde.', disabled: !box.height, onSelect: () => commit((pl) => delete findBox(pl, id)!.height) }]),
            { label: 'Løsne', icon: 'pin', hint: !pinned(box) ? 'Boksen er ikke festet. Den festes når du drar den opp eller ned.' : 'Appen velger plassen i lanen igjen.', disabled: !pinned(box), onSelect: () => commit((pl) => unpinBox(findBox(pl, id)!)) },
          ],
        },
        {
          items: [
            box.manual
              ? { label: 'Slett', icon: 'trash', danger: true, kbd: 'Delete', hint: 'Boksen er laget i appen og blir borte. Angre med Ctrl+Z.', onSelect: () => { ed.setSelected(id); removeSelected(); } }
              : { label: 'Skjul', icon: 'hide', kbd: 'Delete', hint: 'Vis den igjen ved å høyreklikke på et tomt sted i lanen.', onSelect: () => { ed.setSelected(id); removeSelected(); } },
          ],
        },
      ], dates);
    } else {
      // Ny boks der du høyreklikket, en måned lang (to uker i ukesvisning)
      const start = L.dateAt(Math.max(p.x, L.plot.x0));
      // Lengden følger visningen som er valgt i appen (måned/uke), ikke bare den fra Project
      const days = (layoutNow?.calendarMode ?? plan.plan.calendar.mode) === 'week' ? 13 : 29;
      const finishT = new Date(`${start}T00:00:00Z`);
      finishT.setUTCDate(finishT.getUTCDate() + days);
      const finish = [finishT.toISOString().slice(0, 10), calRange(plan).end].sort()[0];
      const hiddenBoxes = lane.boxes.filter((b) => b.hidden);
      ctx.open(e.clientX, e.clientY, plainText(lane.name), [
        {
          items: [
            {
              label: `Ny boks fra ${formatLong(start)}`,
              icon: 'plus',
              hint: 'Boksen lages i appen og følger ikke Project.',
              onSelect: () => {
                let made: Box | null = null;
                commit((pl) => {
                  made = newBox(pl, ln.id, start, finish);
                  if (made) made.top = lines(Math.max(0, p.y - ln.top), L.unit);
                });
                if (made) select((made as Box).id);
              },
            },
            {
              label: `Ny milepæl ${formatLong(start)}`,
              icon: 'flag',
              hint: 'Milepælen lages i appen og følger ikke Project.',
              onSelect: () => {
                let made: Box | null = null;
                commit((pl) => {
                  made = newMilestone(pl, ln.id, start);
                  if (made) made.top = lines(Math.max(0, p.y - ln.top), L.unit);
                });
                if (made) select((made as Box).id);
              },
            },
            ...(clipboard.length
              ? [{
                  label: clipboard.length === 1 ? 'Lim inn her' : `Lim inn ${clipboard.length} bokser her`,
                  icon: 'copy' as const,
                  kbd: 'Ctrl+V',
                  hint: 'Kopien har samme datoer og tekst, og følger ikke Project.',
                  onSelect: () => {
                    let made: Box[] = [];
                    commit((pl) => {
                      made = pasteBoxes(pl, clipboard, ln.id);
                      addSymbols(pl, made.map((b, i) => [clipboard[i].symbol, b]));
                      // Én boks havner der du høyreklikket
                      if (made.length === 1) made[0].top = lines(Math.max(0, p.y - ln.top), L.unit);
                    });
                    if (made.length === 1) select(made[0].id);
                  },
                }]
              : []),
          ],
        },
        {
          heading: hiddenBoxes.length ? 'Skjulte bokser' : undefined,
          items: hiddenBoxes.map((hb) => ({ label: plainText(hb.text) || '(uten tekst)', icon: 'show' as const, hint: 'Vis boksen igjen på samme plass.', onSelect: () => commit((pl) => delete findBox(pl, hb.id)!.hidden) })),
        },
        { items: [insertItem(p), insertNoteItem(p)] },
      ], 'Lane');
    }
  };
  return { open };
}
