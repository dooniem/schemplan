import type { Lane, LaneGroup, PlanFile } from './format/types';
import { DEFAULT_TITLE_PT, defaultLaneTitleScale, MAX_BOX_TEXT_SCALE, MIN_TEXT_SCALE } from './layout/layout';
import { PT_TO_MM } from './layout/text';
import { mergedInto, mergeTargets, SPLIT_HINT } from './lanemerge';
import { laneName } from './lanepick';
import { groupOfLane, groupTargets } from './lanegroup';
import { tintStrengthRow, type TintStrengthKit } from './lanetintui';
import type { LaneWidthEdit } from './lanewidthui';
import { isLaneEdited, keepLaneOriginal, LANE_PALETTE, lines, resetLane } from './editmodel';
import type { BoxPanelHost } from './boxpanel';

type Opts = { typing?: boolean; rebuild?: boolean };

/** Det lanepanelet og topptekstpanelet trenger fra editoren. */
export interface LanePanelHost extends Pick<BoxPanelHost,
  'host' | 'panel' | 'layout' | 'el' | 'panelHead' | 'section' | 'segmented' | 'switchRow' | 'btn' | 'swatches' | 'colorRow' | 'lockedRow'
  | 'sizeStepper' | 'snapshot' | 'syncTools' | 'textField' | 'trial' | 'commit' | 'buildPanel'> {
  /** Angresteg før en endring; når du skriver, ett steg for hele økten. */
  stepFor: (typing?: boolean) => void;
  /** Tegn på nytt etter en endring; når du skriver, litt forsinket. */
  redrawFor: (typing?: boolean) => void;
  changeLane: (fn: (l: Lane) => void, opts?: Opts) => void;
  changeLaneGroup: (id: string, fn: (g: LaneGroup) => void, opts?: Opts) => void;
  stepLane: (id: string, dir: -1 | 1) => void;
  addLane: (afterId: string | null) => void;
  removeLaneById: (id: string) => void;
  startLaneMerge: (id: string) => void;
  splitLaneOut: (id: string) => void;
  startLaneGroup: (id: string) => void;
  selectLaneGroup: (id: string) => void;
  laneWidth: Pick<LaneWidthEdit, 'panelRows'>;
  tintStrengthKit: TintStrengthKit;
}

/** Panelene for topptekst og lane. */
export function createLanePanel(ed: LanePanelHost) {
  const { host, panel, el, panelHead, section, segmented, switchRow, btn, swatches, colorRow, lockedRow, sizeStepper, snapshot, syncTools, textField, trial, commit, buildPanel,
    stepFor, redrawFor, changeLane, changeLaneGroup, stepLane, addLane, removeLaneById, startLaneMerge, splitLaneOut, startLaneGroup, selectLaneGroup, tintStrengthKit } = ed;

  /** Overskrift og tekst øverst til høyre. Lagres i planen og beholdes ved oppdatering fra Project. */
  const changeHeader = (fn: (lay: PlanFile['plan']['layout']) => void, typing: boolean) => {
    const plan = host.getPlan();
    if (!plan) return;
    stepFor(typing);
    fn(plan.plan.layout);
    redrawFor(typing);
    if (!typing) {
      buildPanel();
    }
    syncTools();
  };

  const buildHeaderPanel = (plan: PlanFile) => {
    const layoutNow = ed.layout();
    panelHead('Topptekst', 'Beholdes når du oppdaterer fra Project');
    const lay = plan.plan.layout;
    const s1 = section('Overskrift');
    s1.append(textField('header-title', 'Overskrift', lay.title ?? plan.plan.title, '2', (v) => changeHeader((l) => (l.title = v), true)));
    s1.append(el('p', { class: 'hint' }, 'Midt øverst på arket.'));
    if (layoutNow) {
      // Overskriften har fast størrelse i punkter, som i Innstillinger
      const titlePt = layoutNow.title.size / PT_TO_MM;
      s1.append(
        ...sizeStepper(Math.abs(titlePt - DEFAULT_TITLE_PT) < 1e-3 ? undefined : titlePt / DEFAULT_TITLE_PT, DEFAULT_TITLE_PT, (s) => {
          snapshot();
          host.setTitleSize(s === undefined ? DEFAULT_TITLE_PT : Math.round(DEFAULT_TITLE_PT * s * 2) / 2);
          buildPanel();
        }, { std: `standard er ${DEFAULT_TITLE_PT} pt`, resetLabel: 'Standard', resetTitle: `Standardstørrelsen, ${DEFAULT_TITLE_PT} pt` }),
      );
    }
    if (lay.title !== undefined && lay.title !== plan.plan.title)
      s1.append(btn('Bruk navnet fra Project', null, () => changeHeader((l) => delete l.title, false), undefined, 'linkish'));
    const s2 = section('Tekst til høyre');
    s2.append(
      textField('header-right', 'Tekst til høyre', lay.headerRight ?? '', '3', (v) =>
        changeHeader((l) => {
          if (v.trim()) l.headerRight = v;
          else delete l.headerRight;
        }, true), true,
      ),
    );
    s2.append(el('p', { class: 'hint' }, 'Høyrejustert øverst til høyre, for eksempel prosjektnummer eller revisjon. Enter eller | gir linjeskift.'));
    if (layoutNow && lay.headerRight?.trim()) {
      s2.append(
        ...sizeStepper(lay.headerRightScale, layoutNow.headerRightBasePt, (s) =>
          changeHeader((l) => {
            if (s === undefined) delete l.headerRightScale;
            else l.headerRightScale = s;
          }, false), { std: `standard er ${layoutNow.headerRightBasePt.toLocaleString('nb-NO', { maximumFractionDigits: 2 })} pt, 0,6 × overskriften`, resetLabel: 'Standard', resetTitle: 'Standardstørrelsen, i forhold til overskriften' }),
      );
    }
    if (lay.logo) {
      // Logoen har egen størrelse, uavhengig av overskriften
      const s3 = section('Logo');
      s3.append(
        ...sizeStepper(lay.logoScale, 100, (v) =>
          changeHeader((l) => {
            if (v === undefined) delete l.logoScale;
            else l.logoScale = v;
          }, false), { unit: '%', step: 10, what: 'logo', note: 'Egen størrelse', std: 'standard er 100 %', resetLabel: 'Standard', resetTitle: 'Standardstørrelsen på logoen' }),
        el('p', { class: 'hint' }, 'Øverst til venstre. Bytt eller fjern logoen i Innstillinger.'),
      );
    }
  };

  const buildLanePanel = (plan: PlanFile, l: Lane) => {
    const layoutNow = ed.layout();
    panelHead('Lane', l.manual ? 'Laget i appen, følger ikke Project' : undefined);

    const sn = section('Navn');
    sn.append(
      textField('lane-name', 'Navn', l.name, '2', (v) =>
        changeLane((x) => {
          keepLaneOriginal(x);
          x.name = v;
        }, { typing: true, rebuild: false }), true,
      ),
      el('p', { class: 'hint' }, 'Enter eller | gir linjeskift.'),
      segmented('Tekstfarge', l.whiteText ? 'white' : 'black', [['black', 'Svart'], ['white', 'Hvit']], (v) =>
        changeLane((x) => {
          if (v === 'white') x.whiteText = true;
          else delete x.whiteText;
        }),
      ),
    );
    // Lane-titlene har én felles størrelse, så korte navn ikke blir større enn lange
    if (layoutNow) {
      const planPtNow = layoutNow.textSizePt;
      sn.append(
        ...sizeStepper(plan.plan.layout.laneTitleScale, layoutNow.textSizePt, (s) =>
          commit((pl) => {
            if (s === undefined) {
              delete pl.plan.layout.laneTitleScale;
              return;
            }
            // Størrelsen lagres i forhold til planens tekst. Når navnene blir mindre, kan planens tekst
            // vokse (og omvendt), så forholdet justeres til navnene får størrelsen som ble valgt.
            const target = s * planPtNow;
            let pt = planPtNow;
            for (let i = 0; i < 6; i++) {
              pl.plan.layout.laneTitleScale = Math.round(Math.min(MAX_BOX_TEXT_SCALE, Math.max(MIN_TEXT_SCALE, target / pt)) * 10000) / 10000;
              const next = host.layoutOf(pl).textSizePt;
              if (Math.abs(next - pt) < 1e-6) break;
              pt = next;
            }
          }), {
          note: 'Egen størrelse for alle lanes',
          def: defaultLaneTitleScale(layoutNow.textSizePt),
          resetLabel: 'Standard',
          resetTitle: 'Litt større enn teksten i boksene',
          max: MAX_BOX_TEXT_SCALE,
        }),
        el('p', { class: 'hint' }, 'Størrelsen gjelder navnene på alle lanes, så de er like store. Som standard er de litt større enn teksten i boksene.'),
        ...ed.laneWidth.panelRows({ el, lockedRow }),
      );
    }
    // I en gruppe: loddrette navn gjelder alle lanene i gruppen, som i gruppepanelet
    const inGroup = groupOfLane(plan, l.id);
    if (inGroup) {
      sn.append(
        switchRow('Loddrette navn i gruppen', !!inGroup.rotateNames, (v) => changeLaneGroup(inGroup.id, (x) => {
          if (v) x.rotateNames = true;
          else delete x.rotateNames;
        }), 'Navnene på alle lanene i gruppen står loddrett, som teksten i baren. Lanene blir høye nok til navnene.'),
      );
    }

    const sc = section('Farge');
    const now = (l.fill ?? '#FFFFFF').toUpperCase();
    const setFill = (f: string) =>
      changeLane((x) => {
        keepLaneOriginal(x);
        x.fill = f;
      });
    const tl = trial(`lane:${l.id}`, now, setFill);
    sc.append(
      swatches(now, [
        ...LANE_PALETTE,
        ...plan.lanes.filter((x) => x.fill).map((x): [string, string] => [x.fill!, 'Brukt i planen']),
      ], tl),
    );
    sc.append(
      colorRow(now, tl, l.original
        ? {
            text: 'Fargen fra Project',
            disabled: (l.original.fill ?? '').toUpperCase() === (l.fill ?? '').toUpperCase(),
            onClick: () => changeLane((x) => (x.fill = x.original ? x.original.fill : x.fill)),
          }
        : undefined),
    );
    const bg = switchRow('Også bak boksene', !!l.tintBackground, (v) =>
      changeLane((x) => {
        if (v) x.tintBackground = true;
        else delete x.tintBackground;
      }), 'Lanefargen vises dempet bak boksene, i en lys og en mørk nyanse for annenhver måned eller uke');
    const noTint = !l.fill || l.fill.toUpperCase() === '#FFFFFF';
    bg.querySelector('input')!.disabled = noTint;
    sc.append(bg);
    if (l.tintBackground && !noTint) sc.append(tintStrengthRow(tintStrengthKit, l));
    if (noTint && l.tintBackground) sc.append(el('p', { class: 'hint' }, 'Hvit lane har ingen farge å vise bak boksene.'));

    const sp = section('Plass');
    if (layoutNow?.compact) sp.append(el('p', { class: 'hint' }, 'Kompakt: lanen er så lav som innholdet. Fast høyde gjelder i «Fyll hele arket».'));
    else sp.append(
      segmented('Høyde', l.height ? 'fixed' : 'auto', [['auto', 'Automatisk'], ['fixed', 'Fast']], (v) => {
        const ln = layoutNow?.lanes.find((x) => x.id === l.id);
        const unit = layoutNow?.unit;
        changeLane((x) => {
          if (v === 'auto') delete x.height;
          else if (ln && unit) x.height = lines(ln.y1 - ln.y0, unit);
        });
      }),
    );
    const vis = plan.lanes.filter((x) => x.shown && !x.hidden);
    const pos = vis.findIndex((x) => x.id === l.id);
    const ow = el('div', { class: 'prop prop-inline' });
    ow.append(el('span', { class: 'prop-label' }, 'Rekkefølge'));
    const og = el('div', { class: 'group', role: 'group', 'aria-label': 'Rekkefølge' });
    const up = btn('Opp', 'up', () => stepLane(l.id, -1), 'Flytt lanen ett hakk opp', '');
    up.disabled = pos <= 0;
    const down = btn('Ned', 'down', () => stepLane(l.id, 1), 'Flytt lanen ett hakk ned', '');
    down.disabled = pos < 0 || pos >= vis.length - 1;
    og.append(up, down);
    ow.append(og);
    const mw = el('div', { class: 'prop prop-inline' });
    const merge = btn('Med en annen lane …', null, () => startLaneMerge(l.id), 'Bokser og milepæler flyttes til lanen du velger, og denne lanen blir borte. Angre med Ctrl+Z.');
    merge.disabled = !mergeTargets(plan, l.id).length;
    mw.append(el('span', { class: 'prop-label' }, 'Slå sammen'), merge);
    // Lanes som er slått sammen hit, kan skilles ut igjen
    const split = mergedInto(plan, l.id).map((m) => {
      const w = el('div', { class: 'prop prop-inline' });
      w.append(el('span', { class: 'prop-label' }, 'Skill ut'), btn(laneName(m.name), null, () => splitLaneOut(m.id), `Skill ut igjen. ${SPLIT_HINT}`));
      return w;
    });
    // Gruppe: grupper med en annen lane, eller endre gruppen lanen er i
    const gw = el('div', { class: 'prop prop-inline' });
    const own = groupOfLane(plan, l.id);
    const gb = own
      ? btn('Endre gruppen', null, () => selectLaneGroup(own.id), 'Tekst, farge og lanene i gruppen')
      : btn('Med en annen lane …', null, () => startLaneGroup(l.id), 'Klikk lanen den skal grupperes med. Lanene imellom blir også med.');
    gb.disabled = !own && !groupTargets(plan, l.id).length;
    gw.append(el('span', { class: 'prop-label' }, 'Grupper'), gb);
    sp.append(ow, mw, ...split, gw, el('p', { class: 'hint' }, layoutNow?.compact ? 'Du kan også dra lane-navnet opp eller ned.' : 'Du kan også dra lane-navnet opp eller ned, eller dra i nederste kant av lanen for å endre høyden.'));

    const foot = el('div', { class: 'panel-foot' });
    const del = btn(l.manual ? 'Slett' : 'Skjul', l.manual ? 'trash' : 'hide', () => removeLaneById(l.id),
      l.manual ? 'Slett lanen. Egne bokser i den slettes, bokser fra Project flyttes tilbake. (Delete)' : 'Skjul lanen. Høyreklikk et lane-navn for å vise den igjen. (Delete)');
    del.disabled = vis.length <= 1 && pos >= 0;
    const reset = btn('Tilbakestill', 'undo', () => changeLane((x) => resetLane(x)), 'Navn og farge fra Project, svart tekst og automatisk høyde', 'button push');
    reset.disabled = l.manual || !isLaneEdited(l);
    foot.append(btn('Ny lane', 'laneAdd', () => addLane(l.id), 'Ny lane rett under denne'), del, reset);
    panel.append(foot);
  };

  return { buildHeaderPanel, buildLanePanel };
}
