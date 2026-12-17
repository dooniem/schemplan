// Panelet til høyre for valgt boks eller milepæl, for flere valgte bokser, og startpanelet når ingenting er valgt.
// Byggeklossene til panelet og det som endrer planen kommer fra editor.ts.
import type { Box, PlanFile, Rotation } from './format/types';
import { MAX_BOX_TEXT_SCALE, MILESTONE_COLORS, type Layout } from './layout/layout';
import { baseMilestoneRotation, milestoneRotation } from './layout/milestone';
import { fieldMarks, textColorRows } from './textcolorui';
import { carryTextStyles } from './format/textcolor';
import { followersOf, setFollow, type Edge } from './links';
import { canTakeHeight } from './heightcopy';
import { transparencyRow, type TransparencyKit } from './transparencyui';
import { hatchSection, type HatchKit } from './hatchui';
import { commentSection, type CommentKit } from './commentui';
import { canBeTransparent } from './layout/transparency';
import { setPos } from './layout/textalign';
import { placementRows } from './textplaceui';
import { setCalloutPlace } from './layout/calloutplace';
import { allFront, FRONT_HINT, setFront } from './frontui';
import { datesRows } from './boxdatesui';
import { dateSourceSection } from './milestonedateui';
import { setBoxDates } from './layout/boxdates';
import type { Fold } from './panelfold';
import { calloutFold, formFold, lineFold, placeFold } from './panelsummary';
import { marksSection, pickMarkImage, setMarks, type CustomActions } from './marksui';
import { MARK_KEYS, MARK_NAMES } from './layout/marks';
import { BOX_PALETTE, findBox, isEdited, keepOriginal, pinned, resetBoxInPlan, unpinBox, type Swatch } from './editmodel';
import { plainText } from './format/text';
import { formatLong } from './layout/dates';
import { boxTrade, currentFill, isAppTrade, NO_TRADE, projectFill, setBoxTrade, setProjectColor, tradeColors } from './trades';
import type { IconName } from './ctxmenu';
import type { ImageEdit } from './imageedit';
import type { createCriticalUi } from './criticalui';
import type { Back, EditorHost, SizeStepperOpts, Trial } from './editor';

export const PLACE_HINT = 'Dra boksen opp eller ned for å gi den fast plass, og dra i den blå streken nederst for å endre høyden. Kantene snapper til andre bokser; hold Alt for å dra fritt. Hold Ctrl mens du drar for å skyve boksene under ned.';

type El = <K extends keyof HTMLElementTagNameMap>(tag: K, attrs?: Record<string, string>, text?: string) => HTMLElementTagNameMap[K];
type TextColorChoice = 'auto' | 'black' | 'white';

export interface BoxPanelHost {
  host: EditorHost;
  panel: HTMLElement;
  // Det som endrer seg mens du redigerer
  group(): string[];
  selected(): string | null;
  layout(): Layout | null;
  followPick(): { id: string; edge: Edge } | null;
  // Byggeklosser til panelet
  el: El;
  panelHead: (title: string, sub?: string, onClose?: () => void, closeLabel?: string) => void;
  section: (title: string, fold?: Fold) => HTMLElement;
  segmented: <T extends string | number>(label: string, value: T, options: ([T, string] | [T, string, IconName])[], onPick: (v: T) => void) => HTMLElement;
  switchRow: (label: string, on: boolean, onChange: (v: boolean) => void, title?: string) => HTMLElement;
  btn: (text: string, ico: IconName | null, onClick: () => void, title?: string, cls?: string) => HTMLButtonElement;
  swatches: (current: string | null, list: Swatch[], t: Trial | ((fill: string) => void)) => HTMLElement;
  colorRow: (value: string, t: Trial, back?: Back | Back[]) => DocumentFragment;
  lockedRow: (text: string, button: string, title: string, onClick: () => void) => HTMLElement;
  sizeStepper: (scaleNow: number | undefined, planPt: number, set: (s: number | undefined) => void, o?: SizeStepperOpts) => HTMLElement[];
  snapshot: () => void;
  syncTools: () => void;
  textField: (id: string, label: string, value: string, rows: string, onInput: (v: string) => void, breaks?: boolean, marksOf?: () => ReturnType<typeof fieldMarks>) => HTMLElement;
  tradeName: (t: string) => string;
  textColorKey: (c?: string) => TextColorChoice;
  TEXT_COLORS: [TextColorChoice, string][];
  trial: (key: string, now: string, set: (fill: string) => void) => Trial;
  calRange: (plan: PlanFile) => { start: string; end: string };
  markKit: Parameters<typeof marksSection>[0];
  // Endringer i planen
  commit: (fn: (plan: PlanFile) => void, nudgeKey?: string) => void;
  change: (fn: (b: Box) => void, opts?: { typing?: boolean; rebuild?: boolean }) => void;
  setSpan: (id: string, on: boolean | string, end?: number) => void;
  setHeader: (id: string, on: boolean) => void;
  lanesFrom: (pl: PlanFile, id: string) => PlanFile['lanes'];
  setMarkScale: (v: number | undefined) => void;
  createTrade: (ids: string[]) => void;
  setLegendItem: (key: string, change: { hidden?: boolean }) => void;
  legendName: (key: string) => string;
  removeSelected: () => void;
  removeGroup: () => void;
  copySelected: () => void;
  // Valg og moduser
  select: (id: string | null) => void;
  selectTrade: (t: string) => void;
  buildPanel: () => void;
  pickImage: (at: null) => void;
  boxName: (b: Box | null | undefined) => string;
  edgeWord: (edge: Edge) => string;
  startFollowPick: (id: string, edge: Edge) => void;
  endFollowPick: () => void;
  stopFollowing: (id: string) => void;
  startTextMove: (id: string) => void;
  startHeightCopy: (id: string) => void;
  canCopyHeight: boolean;
  critical: Pick<ReturnType<typeof createCriticalUi>, 'boxLineRow'>;
  images: Pick<ImageEdit, 'symbolImageOf' | 'milestoneSymbolRows'>;
}

export function createBoxPanel(h: BoxPanelHost) {
  const { host, panel, el, panelHead, section, segmented, switchRow, btn, swatches, colorRow, lockedRow, textField, sizeStepper, snapshot, syncTools, tradeName, textColorKey, TEXT_COLORS, trial, calRange, markKit } = h;
  const { commit, change, setSpan, setHeader, lanesFrom, setMarkScale, createTrade, setLegendItem, legendName, removeSelected, removeGroup, copySelected } = h;
  const { select, selectTrade, buildPanel, pickImage, boxName, edgeWord, startFollowPick, endFollowPick, stopFollowing, startTextMove, startHeightCopy, critical, images } = h;

  /**
   * Tekststørrelse for boksen, i halve punkter. Lagres i forhold til planens tekst, så boksen
   * følger med når planen krymper eller vokser. Aldri under halvparten eller over det tredobbelte.
   */
  const textSizeRow = (b: Box, planPt: number) =>
    sizeStepper(b.textScale, planPt, (s) =>
      change((x) => {
        if (s === undefined) delete x.textScale;
        else x.textScale = s;
      }),
      { max: MAX_BOX_TEXT_SCALE },
    );
  /**
   * Største bredde på callouten, − / + i halve cm. Planens bredde er standard og et stopp på veien.
   * Har de valgte boksene ulik bredde, står det «Ulike», og stegene går fra planens bredde.
   */
  const calloutWidthRows = (sel: Box[], planCm: number, set: (cm: number | undefined) => void): HTMLElement[] => {
    const LO = 1;
    const HI = 15;
    const STEP = 0.5;
    const fmt = (v: number) => `${v.toLocaleString('nb-NO', { maximumFractionDigits: 1 })} cm`;
    const own = sel.map((x) => x.calloutWidthCm);
    const mixed = own.some((v) => v !== own[0]);
    const cur = mixed ? planCm : (own[0] ?? planCm);
    const setCm = (cm: number) => {
      const v = Math.min(HI, Math.max(LO, Math.round(cm / STEP) * STEP));
      set(Math.abs(v - planCm) < 1e-3 ? undefined : v);
    };
    const wrap = el('div', { class: 'prop prop-inline' });
    wrap.title = 'Hvor bred callouten kan bli på arket før teksten brytes';
    wrap.append(el('span', { class: 'prop-label' }, 'Bredde'));
    const g = el('div', { class: 'group stepper', role: 'group', 'aria-label': 'Bredde på callout' });
    const down = el('button', { type: 'button', 'aria-label': 'Smalere callout', title: 'Smalere callout' }, '−') as HTMLButtonElement;
    const up = el('button', { type: 'button', 'aria-label': 'Bredere callout', title: 'Bredere callout' }, '+') as HTMLButtonElement;
    const val = el('output', { class: 'step-val', 'aria-live': 'polite' }, mixed ? 'Ulike' : fmt(cur));
    const downTo = Math.max(LO, Math.ceil(cur / STEP - 1e-3) * STEP - STEP);
    const upTo = Math.min(HI, Math.floor(cur / STEP + 1e-3) * STEP + STEP);
    down.disabled = !mixed && cur <= LO + 1e-3;
    up.disabled = !mixed && cur >= HI - 1e-3;
    // Planens bredde er et stopp, så boksen kan settes tilbake til den med knappene
    down.addEventListener('click', () => setCm(mixed ? planCm - STEP : planCm < cur - 1e-3 && planCm > downTo + 1e-3 ? planCm : downTo));
    up.addEventListener('click', () => setCm(mixed ? planCm + STEP : planCm > cur + 1e-3 && planCm < upTo - 1e-3 ? planCm : upTo));
    g.append(down, val, up);
    wrap.append(g);
    const out: HTMLElement[] = [wrap];
    if (own.some((v) => v !== undefined))
      out.push(lockedRow(`${sel.length > 1 ? 'Noen har egen' : 'Egen'} bredde, planen har ${fmt(planCm)}`, 'Som planen', 'Samme callout-bredde som resten av planen', () => set(undefined)));
    return out;
  };
  const NEW_TRADE = '\u0000nytt';
  /**
   * Nedtrekksliste med alle fag, «Uten fag» og «Nytt fag …» nederst.
   * current null: boksene har ulike fag.
   */
  const tradeSelect = (plan: PlanFile, current: string | null, onPick: (name: string) => void, onNew: () => void) => {
    // Seksjonen heter «Fag», så listen står alene uten eget navn foran
    const wrap = el('div', { class: 'prop' });
    const sel = el('select', { id: 'box-trade', 'aria-label': 'Fag' }) as HTMLSelectElement;
    const opt = (value: string, text: string) => {
      const o = el('option', { value }, text) as HTMLOptionElement;
      sel.append(o);
      return o;
    };
    if (current === null) opt('', 'Ulike fag').disabled = true;
    // Fagene fra Project og fagene laget i appen i hver sin gruppe, så det er tydelig hvilke som følger Project
    const groupOf = (label: string, names: string[]) => {
      if (!names.length) return;
      const og = el('optgroup', { label }) as HTMLOptGroupElement;
      for (const n of names) og.append(el('option', { value: n }, n));
      sel.append(og);
    };
    const list = tradeColors(plan).map((c) => c.name).filter((n) => n !== NO_TRADE);
    groupOf('Fra Project', list.filter((n) => !isAppTrade(plan, n)));
    groupOf('Laget i appen', list.filter((n) => isAppTrade(plan, n)));
    opt(NO_TRADE, 'Uten fag');
    opt(NEW_TRADE, 'Nytt fag …');
    sel.value = current ?? '';
    sel.addEventListener('change', () => {
      if (sel.value === NEW_TRADE) onNew();
      else onPick(sel.value);
    });
    wrap.append(sel);
    return wrap;
  };
  /**
   * Fargeruter for bokser: de faste boksfargene, så fagfargene i planen som ikke er blant dem.
   * De faste fargene står der selv om planen ikke bruker dem.
   */
  const planSwatches = (plan: PlanFile): Swatch[] => [
    ...BOX_PALETTE,
    ...tradeColors(plan).filter((c) => c.fill).map((c): [string, string] => [c.fill!, tradeName(c.name)]),
  ];
  /** Bytter mellom start og slutt på samme boks. */
  const setFollowEdge = (id: string, edge: Edge) => {
    const b = findBox(host.getPlan()!, id);
    const target = b?.follows?.box;
    if (!target) return startFollowPick(id, edge);
    commit((pl) => setFollow(pl, id, target, edge));
  };
  const hatchKit: HatchKit = { el, section, segmented, swatches, colorRow, trial };
  const commentKit: CommentKit = {
    el,
    section,
    textField: (id, label, value, rows, onInput) => textField(id, label, value, rows, onInput),
    btn,
    typing: (fn) => change(fn, { typing: true, rebuild: false }),
    apply: (id, fn) =>
      commit((pl) => {
        const x = findBox(pl, id);
        if (x) fn(x);
      }),
  };
  const transparencyKit: TransparencyKit = {
    el,
    snapshot,
    box: () => {
      const pl = host.getPlan();
      return pl && h.selected() ? findBox(pl, h.selected()!) : null;
    },
    redraw: () => host.redraw(),
    syncTools,
  };
  /** Eget merke fra panelet: last opp bildet og gi merket til boksene, eller åpne panelet for merket. */
  const customActions = (ids: string[]): CustomActions => ({
    add: async () => {
      const image = await pickMarkImage((m) => host.notify(m));
      if (!image) return;
      commit((pl) => {
        pl.plan.layout.customMark = { name: MARK_NAMES.custom, image };
        setMarks(pl, ids, 'custom', true);
      });
    },
    edit: () => selectTrade(MARK_KEYS.custom),
  });

  const buildGroupPanel = (plan: PlanFile) => {
    const group = h.group();
    const boxes = group.map((id) => findBox(plan, id)).filter((x): x is Box => !!x);
    const plain = boxes.filter((x) => !x.resolved?.isMilestone);
    const ms = boxes.length - plain.length;
    panelHead(`${boxes.length} valgt`, ms ? `${plain.length} bokser og ${ms} milepæler` : 'Endringene gjelder alle');
    if (ms) panel.append(el('p', { class: 'panel-note' }, plain.length ? 'Farger og callout gjelder bare boksene, men callout-bredden også milepælene.' : 'Callout-bredden gjelder teksten ved milepælene.'));
    const all = (fn: (x: Box) => void, onlyBoxes = true) =>
      commit((pl) => group.forEach((id) => {
        const x = findBox(pl, id);
        if (x && !(onlyBoxes && x.resolved?.isMilestone)) fn(x);
      }));
    const same = <T,>(get: (x: Box) => T) => (plain.length && plain.every((x) => get(x) === get(plain[0])) ? get(plain[0]) : null);

    const ownSize = boxes.some((x) => x.textScale);
    if (plain.length || ownSize) {
      const st = section('Tekst');
      if (plain.length) st.append(...datesRows(markKit, plan, plain, (v) => commit((pl) => setBoxDates(pl, plain.map((x) => x.id), v))));
      // Egen tekststørrelse gjelder både bokser og milepæler
      if (ownSize) st.append(lockedRow('Noen har egen tekststørrelse', 'Som planen', 'Samme tekststørrelse som resten av planen', () => all((x) => delete x.textScale, false)));
    }

    if (plain.length) {
      const sf = section('Fag');
      const ids = plain.map((x) => x.id);
      sf.append(
        tradeSelect(plan, same((x) => boxTrade(x) ?? NO_TRADE), (t) => commit((pl) => setBoxTrade(pl, ids, t)), () => createTrade(ids)),
      );
      if (plain.some((x) => x.trade !== undefined && !x.manual))
        sf.append(lockedRow('Noen har fag valgt i appen', 'Fag fra Project', 'Gir boksene faget de har i Project', () => all((x) => { if (!x.manual) delete x.trade; })));
    }

    const sc = section('Farge');
    const cur = same((x) => (x.fill ?? '').toUpperCase());
    const fromProject = plain.filter((x) => !x.manual);
    const tg = trial(`group:${group.join(',')}`, cur ?? '', (f) => all((x) => (x.fill = f)));
    sc.append(
      swatches(cur, planSwatches(plan), tg),
      colorRow(cur || '#FFFFFF', tg, [
        { text: 'Fagets farge', title: 'Fjerner egen farge, så boksene får fargen til faget de har nå', disabled: !plain.some((x) => x.fill), onClick: () => all((x) => delete x.fill) },
        ...(fromProject.length
          ? [{
              text: 'Fargen fra Project',
              title: 'Fargen boksene har i Project, uansett fag og fagfarger valgt i appen',
              disabled: fromProject.every((x) => currentFill(plan, x) === projectFill(plan, x)),
              onClick: () => all((x) => setProjectColor(plan, x)),
            }]
          : []),
      ]),
      segmented('Tekstfarge', same((x) => textColorKey(x.textColor)) ?? '', TEXT_COLORS, (v) =>
        all((x) => {
          if (v === 'auto') delete x.textColor;
          else x.textColor = v === 'black' ? '#000000' : '#FFFFFF';
        })),
    );

    if (plain.length) hatchSection(hatchKit, plain, `group:${group.join(',')}`, same((x) => currentFill(plan, x)), all);

    const so = section('Callout', calloutFold(plain.length ? plain : boxes));
    if (plain.length) so.append(
      segmented('Vis', same((x) => x.callout ?? 'auto') ?? '', [['auto', 'Auto'], ['on', 'På'], ['off', 'Av']], (v) =>
        all((x) => {
          if (v === 'auto') delete x.callout;
          else x.callout = v as 'on' | 'off';
        })),
      segmented('Side', same((x) => x.calloutSide ?? 'auto') ?? '', [['auto', 'Auto'], ['left', 'Venstre'], ['right', 'Høyre']], (v) =>
        all((x) => {
          if (v === 'auto') delete x.calloutSide;
          else x.calloutSide = v as 'left' | 'right';
        })),
    );
    // Bredden gjelder også milepælene, der den bestemmer hvor teksten ved symbolet brytes
    so.append(
      ...calloutWidthRows(boxes, plan.plan.layout.calloutMaxWidthCm, (cm) =>
        all((x) => {
          if (cm === undefined) delete x.calloutWidthCm;
          else x.calloutWidthCm = cm;
        }, false)),
    );

    if (plain.length) marksSection(markKit, plan, plain, (k, v) => commit((pl) => setMarks(pl, plain.map((x) => x.id), k, v)), setMarkScale, customActions(plain.map((x) => x.id)));

    section('Kritisk linje', lineFold(boxes)).append(critical.boxLineRow(plan, boxes));

    const sp = section('Høyde og plass', placeFold(boxes));
    if (plain.some((x) => x.height)) sp.append(lockedRow('Noen har fast høyde', 'Standard høyde', 'Så høye som teksten krever', () => all((x) => delete x.height)));
    if (boxes.some(pinned)) sp.append(lockedRow('Noen har fast plass', 'Løsne', 'La appen velge plassen i lanen igjen', () => all(unpinBox, false)));
    if (plain.length) sp.append(switchRow('Tegn fremst', allFront(plain), (v) => commit((pl) => setFront(pl, plain.map((x) => x.id), v)), FRONT_HINT));
    sp.append(el('p', { class: 'hint' }, PLACE_HINT));

    const foot = el('div', { class: 'panel-foot' });
    const reset = btn('Tilbakestill', 'undo', () => commit((pl) => group.forEach((id) => resetBoxInPlan(pl, id))), 'Fjerner det du har endret på de valgte', 'button push');
    reset.disabled = !boxes.some(isEdited);
    foot.append(btn('Skjul/slett', 'hide', () => removeGroup(), 'Skjuler bokser fra Project og sletter bokser laget i appen (Delete)'), reset);
    panel.append(foot);
  };

  /** Når ingenting er valgt: tips, skjulte oppføringer i forklaringen og hurtigtaster. */
  const buildStartPanel = (plan: PlanFile) => {
      panel.append(el('h2', { class: 'panel-empty-title' }, 'Rediger'));
      panel.append(el('p', { class: 'panel-note' }, 'Klikk noe på arket for å endre det.'));
      const groups: [string, string[]][] = [
        ['Bokser', [
          'Klikk en boks for å velge den. Dobbeltklikk for å skrive.',
          'Dra en boks opp eller ned for å gi den fast plass i lanen, eller til en annen lane for å flytte den dit. Hold Ctrl mens du drar for å skyve boksene under ned, så de beholder formen.',
          'Dra i den blå streken under valgt boks for å endre høyden. Bunnen snapper til kanten av andre bokser, så de kan stilles på linje (hold Alt for å dra fritt).',
          'Høyreklikk en boks og velg «Gi andre bokser samme høyde …», og klikk boksene som skal bli like høye. Med flere bokser valgt: «Gi de valgte samme høyde». Får ikke teksten plass, havner den i callout.',
          'Shift-klikk for å velge flere bokser, eller hold Shift og dra et rektangel.',
          'Omplasser i verktøylinjen pakker lanene på nytt, f.eks. etter at du har endret høyder. Angre om du ikke liker forslaget.',
        ]],
        ['Lanes', [
          'Klikk et lane-navn for å endre navn og farge. Dra navnet opp eller ned for ny rekkefølge.',
          'Dra i nederste kant av en lane for å gi den fast høyde.',
          'Høyreklikk et lane-navn for ny lane, skjulte lanes og for å slå lanen sammen med en annen. Høyreklikk tomt sted i en lane for ny boks og skjulte bokser.',
          'Høyreklikk et lane-navn og velg «Grupper med …» for å samle lanes under en smal bar med tekst. Klikk baren for å endre tekst og farge, ta med flere lanes eller ta dem ut.',
          'Lanes: Egendefinert i Innstillinger gir en stiplet topp- og bunnkant du kan dra, f.eks. for å gi plass til et kart. Dra et hvitt punkt for å lage et knekkpunkt.',
        ]],
        ['Arket', [
          'Klikk et fag i forklaringen nederst for å endre fargen på alle boksene i faget, eller teksten i forklaringen. Høyreklikk for nytt fag, eller for å gi valgte bokser faget.',
          'Klikk overskriften for å endre den eller skrive en tekst øverst til høyre.',
          'Klikk kalenderen øverst eller nederst for å gjøre teksten i den større eller mindre.',
        ]],
        ['Bilder', [
          'Høyreklikk hvor som helst på arket og velg «Sett inn bilde». Ctrl+V setter inn et bilde fra utklippstavlen, og du kan dra bildefiler inn på arket.',
          'Dra i hjørnene for å endre størrelsen og i den runde knotten for å rotere. Dobbeltklikk for å beskjære.',
          'Høyreklikk en milepæl for å bruke et bilde som symbol. Bildet følger milepælen, og drar du i bildet, flyttes milepælen. Hold Alt for å flytte bare bildet.',
        ]],
      ];
      for (const [title, tips] of groups) {
        const s = section(title);
        const ul = el('ul', { class: 'tips' });
        tips.forEach((t) => ul.append(el('li', {}, t)));
        s.append(ul);
        if (title === 'Arket') s.append(btn('Nytt fag', 'plus', () => createTrade([]), 'Lager et nytt fag. Navn og farge velger du i panelet.', 'button small'));
        if (title === 'Bilder') s.append(btn('Sett inn bilde …', 'image', () => pickImage(null), 'Velg en bildefil. Den settes inn midt i det du ser av arket.', 'button small'));
      }
      // Skjulte oppføringer står ikke i forklaringen, så de vises igjen herfra
      const hiddenLeg = Object.entries(plan.plan.layout.legendItems ?? {}).filter(([, v]) => v.hidden);
      if (hiddenLeg.length) {
        const sh = section('Skjult i forklaringen');
        for (const [key, v] of hiddenLeg) sh.append(lockedRow(v.text?.trim() || legendName(key), 'Vis', 'Vis oppføringen i forklaringen igjen', () => setLegendItem(key, { hidden: false })));
      }
      const keys = section('Hurtigtaster');
      const dl = el('dl', { class: 'keys' });
      for (const [k, t] of [['Ctrl+Z', 'Angre'], ['Ctrl+Y', 'Gjør om'], ['Ctrl+D', 'Dupliser boks'], ['Ctrl+C', 'Kopier boks'], ['Ctrl+V', 'Lim inn boks eller bilde'], ['Delete', 'Skjul boks'], ['Esc', 'Fjern valget']]) {
        const kbd = el('kbd', {}, k);
        const dt = el('dt', {});
        dt.append(kbd);
        dl.append(dt, el('dd', {}, t));
      }
      keys.append(dl);
      return;
  };

  /** Panelet for én boks eller milepæl. */
  const buildBoxPanel = (plan: PlanFile, b: Box) => {
    const layoutNow = h.layout();
    const followPick = h.followPick();
    const ms = !!b.resolved?.isMilestone;
    const r = b.resolved;
    const when = r ? (ms || r.start === r.finish ? formatLong(r.start) : `${formatLong(r.start)} – ${formatLong(r.finish)}`) : '';
    const sub = b.manual ? (b.follows ? `Laget i appen, følger ${boxName(findBox(plan, b.follows.box))}` : 'Laget i appen, følger ikke Project') : when;
    panelHead(ms ? 'Milepæl' : 'Boks', sub || undefined);
    if (b.manual && r) {
      // Boks laget i appen: datoene velges her. En milepæl har én dato.
      const sd = section(ms ? 'Dato' : 'Datoer');
      const row = el('div', { class: 'row dates' });
      const mk = (key: 'start' | 'finish', label: string) => {
        const lab = el('label', {}, label);
        const inp = el('input', { type: 'date', value: r[key], min: calRange(plan).start, max: calRange(plan).end }) as HTMLInputElement;
        inp.addEventListener('change', () => {
          const v = inp.value;
          if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
          change((x) => {
            if (!x.resolved) return;
            if (ms) {
              x.resolved.start = v;
              x.resolved.finish = v;
              return;
            }
            x.resolved[key] = v;
            if (x.resolved.start > x.resolved.finish) x.resolved[key === 'start' ? 'finish' : 'start'] = v;
          });
        });
        lab.append(inp);
        row.append(lab);
      };
      if (ms) mk('start', 'Dato');
      else {
        mk('start', 'Fra');
        mk('finish', 'Til');
      }
      sd.append(row);
      // Følg en annen boks: velg start eller slutt, og klikk så boksen
      const f = b.follows;
      const picking = followPick?.id === b.id ? followPick.edge : null;
      sd.append(
        segmented<'none' | Edge>('Følger', picking ?? f?.edge ?? 'none', [['none', 'Ingen'], ['start', 'Start'], ['finish', 'Slutt']], (v) => {
          if (v === 'none') {
            endFollowPick();
            if (f) stopFollowing(b.id);
            else buildPanel();
          } else if (f) setFollowEdge(b.id, v);
          else startFollowPick(b.id, v);
        }),
      );
      if (picking) sd.append(el('p', { class: 'hint' }, `Klikk boksen den skal følge ${edgeWord(picking)} til. Esc avbryter.`));
      else if (f) {
        const t = findBox(plan, f.box);
        sd.append(el('p', { class: 'hint' }, `Flyttes like mange dager som ${edgeWord(f.edge)} til ${boxName(t)} flytter seg, også ved oppdatering fra Project.`));
        const acts = el('div', { class: 'row follow-acts' });
        acts.append(btn('Vis boksen', null, () => select(f.box), undefined, 'linkish'), btn('Velg en annen boks', null, () => startFollowPick(b.id, f.edge), undefined, 'linkish'));
        sd.append(acts);
      } else sd.append(el('p', { class: 'hint' }, 'Velg Start eller Slutt, og klikk så boksen den skal følge.'));
    } else if (r) {
      if (ms) dateSourceSection({ el, section, segmented, lockedRow, commit }, plan, b);
      // Egne bokser som følger denne boksen
      const fs = followersOf(plan, b.id);
      if (fs.length) {
        const sf = section('Følges av');
        for (const x of fs) sf.append(lockedRow(`${boxName(x)}, ${edgeWord(x.follows!.edge)}`, 'Vis', 'Velg boksen', () => select(x.id)));
      }
    }

    const st = section('Tekst');
    const liveBox = () => {
      const pl = host.getPlan();
      return pl ? findBox(pl, b.id) : null;
    };
    const tf = textField('box-text', 'Tekst', b.text, '3', (v) =>
      change((x) => {
        keepOriginal(x);
        // Farget og understreket tekst følger med når teksten endres
        carryTextStyles(x, v);
        x.text = v;
      }, { typing: true, rebuild: false }), true, () => fieldMarks(liveBox()),
    );
    st.append(
      tf,
      el('p', { class: 'hint', title: 'Enter eller | gir linjeskift (vist med ↵), og /| gir en loddrett strek.' }, 'Enter gir linjeskift, /| en loddrett strek.'),
      ...textColorRows({ el, swatches, box: liveBox, change: (fn) => change(fn, { rebuild: false }) }, tf.querySelector('textarea')!),
    );
    if (!ms) st.append(...datesRows(markKit, plan, [b], (v) => commit((pl) => setBoxDates(pl, [b.id], v))));
    if (layoutNow) st.append(...textSizeRow(b, layoutNow.textSizePt));
    if (!ms) {
      const it = layoutNow?.items.find((i) => i.id === b.id);
      const vis = plan.lanes.filter((l) => l.shown && !l.hidden);
      const from = vis.findIndex((l) => l.boxes.some((x) => x.id === b.id));
      const to = vis.findIndex((l) => l.id === b.spanTo);
      const through = b.spanTo !== undefined && from >= 0 && to >= from ? vis.slice(from, to + 1) : [];
      st.append(
        ...placementRows({ el, btn }, b, it?.kind === 'box' ? it : undefined, through, {
          pos: (p) => change((x) => setPos(x, p)),
          callout: (p) => change((x) => setCalloutPlace(x, p)),
          lane: (id) =>
            change((x) => {
              if (id) x.textLane = id;
              else delete x.textLane;
            }),
          move: () => startTextMove(b.id),
        }),
      );
    }
    commentSection(commentKit, b);
    if (ms) {
      // Utseende fra appen går foran det som er valgt i Project
      const base = b.milestone ?? { symbol: 'diamond', color: 'blue', showDate: true, verticalLine: false };
      const stl = { ...base, ...b.milestoneStyle };
      type MsKey = 'symbol' | 'color' | 'verticalLine' | 'showDate' | 'rotation' | 'flagTurned' | 'diamondBelow';
      const fromProject: Record<string, unknown> = { ...base, rotation: baseMilestoneRotation(b), flagTurned: false, diamondBelow: false };
      const setMs = (k: MsKey, v: unknown) =>
        change((x) => {
          const m: Record<string, unknown> = { ...x.milestoneStyle };
          if (fromProject[k] === v) delete m[k];
          else m[k] = v;
          if (Object.keys(m).length) x.milestoneStyle = m as Box['milestoneStyle'];
          else delete x.milestoneStyle;
        });
      const su = section('Utseende');
      const names: Record<string, string> = { red: 'Rød', yellow: 'Gul', green: 'Grønn', blue: 'Blå', orange: 'Oransje', black: 'Svart' };
      const entries = Object.entries(MILESTONE_COLORS);
      const cw = el('div', { class: 'prop prop-inline' });
      cw.append(
        el('span', { class: 'prop-label' }, 'Farge'),
        swatches(MILESTONE_COLORS[stl.color as keyof typeof MILESTONE_COLORS]?.fill.toUpperCase() ?? null, entries.map(([k, c]): [string, string] => [c.fill, names[k]]), (f) => {
          const k = entries.find(([, c]) => c.fill.toUpperCase() === f)?.[0];
          if (k) setMs('color', k);
        }),
      );
      // Med bilde som symbol gjelder ikke valget av flagg, ruter og farge
      const img = images.symbolImageOf(plan, b.id);
      if (img) su.append(...images.milestoneSymbolRows(plan, b.id));
      else
        su.append(
          segmented('Symbol', stl.symbol, [['diamond', 'Ruter', 'diamond'], ['flag', 'Flagg', 'flag']], (v) => setMs('symbol', v)),
          cw,
          ...images.milestoneSymbolRows(plan, b.id),
        );
      su.append(
        switchRow('Vis dato', stl.showDate, (v) => setMs('showDate', v)),
        switchRow('Loddrett linje', stl.verticalLine, (v) => setMs('verticalLine', v), 'Strek fra milepælen ned gjennom planen'),
        segmented<Rotation>('Rotasjon', milestoneRotation(b), [[0, 'Ingen'], [90, '90°'], [-90, '−90°']], (v) => setMs('rotation', v)),
      );
      // Symbolet kan bare snus når teksten er rotert
      if (!img && milestoneRotation(b) !== 0)
        su.append(
          stl.symbol === 'flag'
            ? switchRow('Roter flagget', !!b.milestoneStyle?.flagTurned, (v) => setMs('flagTurned', v), 'Stangen øverst og flagget hengende ned, teksten under')
            : switchRow('Ruteren under teksten', !!b.milestoneStyle?.diamondBelow, (v) => setMs('diamondBelow', v), 'Teksten står over ruteren i stedet for under'),
        );
      if (b.milestoneStyle) su.append(btn('Bruk utseendet fra Project', null, () => change((x) => delete x.milestoneStyle), undefined, 'linkish'));

      // Teksten ved milepælen er callouten. Bredden bestemmer hvor den brytes.
      section('Callout', calloutFold([b])).append(
        ...calloutWidthRows([b], plan.plan.layout.calloutMaxWidthCm, (cm) =>
          change((x) => {
            if (cm === undefined) delete x.calloutWidthCm;
            else x.calloutWidthCm = cm;
          }),
        ),
      );
    } else {
      // Fag: valgt i appen går foran faget fra Project
      const trade = boxTrade(b) ?? NO_TRADE;
      const sg = section('Fag');
      sg.append(tradeSelect(plan, trade, (t) => commit((pl) => setBoxTrade(pl, [b.id], t)), () => createTrade([b.id])));
      if (b.trade !== undefined && !b.manual && r)
        sg.append(lockedRow(`Project har «${tradeName(r.trade)}»`, 'Fag fra Project', 'Gir boksen faget den har i Project', () => change((x) => delete x.trade)));
      if (tradeColors(plan).some((c) => c.name === trade))
        sg.append(btn(`Endre faget «${tradeName(trade)}»`, null, () => selectTrade(trade), 'Farge og navn for hele faget, og teksten i forklaringen', 'linkish'));

      // Bakgrunnsfarge: de faste boksfargene og fagfargene i planen, pluss egen farge.
      const sc = section('Farge');
      const pf = projectFill(plan, b);
      const nowFill = currentFill(plan, b);
      const tb = trial(`box:${b.id}`, nowFill, (f) => change((x) => (x.fill = f)));
      sc.append(
        swatches((b.fill ?? '').toUpperCase(), planSwatches(plan), tb),
        colorRow(nowFill, tb, [
          { text: 'Fagets farge', title: `Fjerner egen farge, så boksen får fargen til «${tradeName(trade)}»`, disabled: !b.fill, onClick: () => change((x) => delete x.fill) },
          ...(pf ? [{ text: 'Fargen fra Project', title: 'Fargen boksen har i Project, uansett fag og fagfarger valgt i appen', disabled: nowFill === pf, onClick: () => change((x) => setProjectColor(plan, x)) }] : []),
        ]),
        segmented('Tekstfarge', textColorKey(b.textColor), TEXT_COLORS, (v) =>
          change((x) => {
            if (v === 'auto') delete x.textColor;
            else x.textColor = v === 'black' ? '#000000' : '#FFFFFF';
          }),
        ),
      );
      // Bokser som ligger bak de andre kan gjøres gjennomsiktige, så linjene bak synes
      if (canBeTransparent(b)) sc.lastElementChild!.before(transparencyRow(transparencyKit, b));
      hatchSection(hatchKit, [b], `box:${b.id}`, nowFill, change);

      const so = section('Callout', calloutFold([b]));
      so.append(
        segmented('Vis', b.callout ?? 'auto', [['auto', 'Auto'], ['on', 'På'], ['off', 'Av']], (v) =>
          change((x) => {
            if (v === 'auto') delete x.callout;
            else x.callout = v;
          }),
        ),
        segmented('Side', b.calloutSide ?? 'auto', [['auto', 'Auto'], ['left', 'Venstre'], ['right', 'Høyre']], (v) =>
          change((x) => {
            if (v === 'auto') delete x.calloutSide;
            else x.calloutSide = v;
          }),
        ),
        ...calloutWidthRows([b], plan.plan.layout.calloutMaxWidthCm, (cm) =>
          change((x) => {
            if (cm === undefined) delete x.calloutWidthCm;
            else x.calloutWidthCm = cm;
          }),
        ),
      );
      if (b.rotation !== 0) so.append(el('p', { class: 'hint' }, 'Rotert tekst får callout bare når Vis er På. Callouten står vannrett.'));

      const sf = section('Form', formFold(b));
      sf.append(
        segmented('Type', b.spanTo !== undefined ? 'span' : b.header ? 'header' : 'normal', [['normal', 'Vanlig'], ['header', 'Overskrift'], ['span', 'Multi Lane']], (v) => {
          if (v === 'span') return setSpan(b.id, true);
          if (b.spanTo !== undefined) setSpan(b.id, false);
          if (v === 'header' || b.header) setHeader(b.id, v === 'header');
        }),
      );
      // Tre valg trenger hele bredden, så navnet står over knappene
      sf.lastElementChild!.classList.replace('prop-inline', 'prop');
      if (b.header || b.spanTo !== undefined)
        sf.append(
          switchRow('Fet skrift', !!b.bold, (v) =>
            change((x) => {
              if (v) x.bold = true;
              else delete x.bold;
            }),
          ),
        );
      if (b.header) sf.append(el('p', { class: 'hint' }, 'Dra andre bokser inn i den; de flyttes med når du flytter overskriftsboksen. Teksten plasseres under Tekst.'));
      if (b.spanTo !== undefined && plan) {
        const wrap = el('label', { class: 'prop prop-inline' });
        wrap.append(el('span', { class: 'prop-label' }, 'Ned til'));
        const sel = el('select', { id: 'span-to', 'aria-label': 'Boksen går ned til bunnen av denne lanen' }) as HTMLSelectElement;
        for (const l of lanesFrom(plan, b.id)) {
          const o = el('option', { value: l.id }, plainText(l.name) || 'Uten navn') as HTMLOptionElement;
          o.selected = l.id === b.spanTo;
          sel.append(o);
        }
        sel.addEventListener('change', () => setSpan(b.id, sel.value));
        wrap.append(sel);
        sf.append(wrap);
        if (b.spanEnd !== undefined) sf.append(lockedRow('Egen høyde, slutter inne i lanen', 'Fyll lanen', 'La boksen gå helt ned til bunnen av lanen', () => setSpan(b.id, b.spanTo!)));
        sf.append(el('p', { class: 'hint' }, 'Boksen går ned i lanene under uten å gjøre noen lane høyere. Den ligger bak de andre boksene, så de kan stå inni. Dra i den blå streken nederst for å endre høyden; den snapper til bunnen av hver lane.'));
      }
      sf.append(
        segmented<Rotation>('Rotasjon', b.rotation, [[0, 'Ingen'], [90, '90°'], [-90, '−90°']], (v) =>
          change((x) => {
            keepOriginal(x);
            x.rotation = v;
          }),
        ),
      );
    }

    if (!ms) marksSection(markKit, plan, [b], (k, v) => commit((pl) => setMarks(pl, [b.id], k, v)), setMarkScale, customActions([b.id]));

    // Milepælpanelet er kort nok til at delene kan stå åpne
    section('Kritisk linje', ms ? undefined : lineFold([b])).append(critical.boxLineRow(plan, [b]));
    const sp = section(ms ? 'Plass' : 'Høyde og plass', ms ? undefined : placeFold([b]));
    if (!ms && b.height) sp.append(lockedRow('Fast høyde', 'Standard høyde', 'Så høy som teksten krever', () => change((x) => delete x.height)));
    if (pinned(b)) sp.append(lockedRow('Fast plass i lanen', 'Løsne', 'La appen velge plassen i lanen igjen', () => change(unpinBox)));
    if (!ms) sp.append(switchRow('Tegn fremst', !!b.front, (v) => commit((pl) => setFront(pl, [b.id], v)), FRONT_HINT));
    // Samme som i høyreklikkmenyen: klikk boksene som skal bli like høye som denne
    if (!ms && h.canCopyHeight && canTakeHeight(b))
      sp.append(btn('Gi andre bokser samme høyde …', null, () => startHeightCopy(b.id), 'Klikk boksene som skal bli like høye som denne. Får ikke teksten plass, havner den i callout. Esc avslutter.', 'linkish'));
    sp.append(el('p', { class: 'hint' }, ms ? 'Dra milepælen opp eller ned for å gi den fast plass.' : PLACE_HINT));

    const foot = el('div', { class: 'panel-foot' });
    const reset = btn('Tilbakestill', 'undo', () => commit((pl) => resetBoxInPlan(pl, b.id)), 'Fjerner det du har endret, så appens forslag gjelder igjen', 'button push');
    reset.disabled = !isEdited(b);
    foot.append(
      btn('Dupliser', 'copy', () => copySelected(), 'Lag en kopi rett under (Ctrl+D). Ctrl+C og Ctrl+V kopierer til en annen lane.'),
      btn(b.manual ? 'Slett' : 'Skjul', b.manual ? 'trash' : 'hide', () => removeSelected(), b.manual ? 'Slett boksen (Delete)' : 'Skjul boksen. Høyreklikk lanen for å vise den igjen. (Delete)'),
      reset,
    );
    panel.append(foot);
  };

  return { buildGroupPanel, buildStartPanel, buildBoxPanel };
}
