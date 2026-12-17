import type { Box, BoxChange, Lane, PlanFile, StatusLine, TradeColor } from '../format/types';
import { boxMarks, markScaleOf, MARK_KEYS, MARK_OUT, MARK_KINDS, markName, markSize, marksHeight, marksInset, type BoxMarks, type MarkKind } from './marks';
import { parseBoxText, splitLines } from '../format/text';
import { hasTextColors, hasUnderlines, styleLines, type TextRun } from '../format/textcolor';
import { boxDateText, dateColor, dateMinWidth, dateRows, DATE_SCALE, datesShown, linesHeight, type DateSub } from './boxdates';
import { inCalendar } from '../format/validate';
import { placeImage, type PlacedImage } from './image';
import { laneSpanOf } from './imagelane';
import { placeArrows, type PlacedArrow, type Rect } from './arrow';
import { areaPolygon, edgeMm, edgeRange, MIN_AREA_H, type AreaEdges, type Pt } from './area';
import { sheetSize, type Orientation, type Paper } from '../sheet';
import { buildTimeAxis, type TimeAxis } from './calendar';
import { autoLaneWidth, groupBarWidth, laneColumnWidth, maxLaneWidth, minLaneWidth, type LaneColumn } from './lanewidth';
import { addDays, formatLong, formatShort, MONTHS_NB, parseIso, toIso, weekday } from './dates';
import { LINE_HEIGHT, PT_TO_MM, widest, wrapHyphenated, wrapLines, type Measure } from './text';
import { autoTextColor, derivedBorder } from './color';
import { autoInnerEdgeTrades, markInnerEdges } from './inneredge';
import { seenFill, transparencyOf } from './transparency';
import { boxHatch } from './hatch';
import { boxProgressFill, type ProgressFill } from './progressfill';
import { drawOrder } from './draworder';
import { placedRotated, placedText, posOf } from './textalign';
import { placeCallout } from './calloutplace';
import { criticalLine, type CriticalLine } from './critical';
import { CRITICAL_NUMBERS, inLine, styleOf } from '../criticallines';
import { laneTint, tintStrengthOf, type LaneTint } from './lanetint';
import { statusLabel, type StatusMoment } from './status';
import { deltaText, frontPath, frontPoints, workClock } from './progress';
import type { LookaheadExtras } from './lookahead';
import { boxTrade, tradeColors } from '../trades';
import { groupRuns } from '../lanegroup';
import { milestoneRotation } from './milestone';
import { holidaySpans, minHolidayDays } from './holidays';
import { calendarPt, calendarStandardPt, FRONT_LABEL_RATIO, STATUS_LABEL_RATIO } from './calendartext';
import { baselineColor, boxBaseline, type BaselineStyle, BASELINE_KEYS, BASELINE_LEGEND, slipKinds } from './baseline';

export interface LayoutOptions {
  orientation: Orientation;
  /** custom: som fill, men med topp- og bunnkant valgt i appen (plan.layout.planArea). */
  heightMode: 'fill' | 'compact' | 'custom';
  /** Skriftstørrelse i punkter på det ferdige A3-arket. */
  textSizePt: number;
  /** true: krymp teksten til planen får plass, men ikke under minTextPt. false: fast tekststørrelse. */
  fitToSheet: boolean;
  /** Nedre grense for krymping, i punkter. Standard 6. */
  minTextPt?: number;
  /** Arkstørrelse. Standard A3. */
  paper?: Paper;
  /** 'excel' etterligner den gamle utskriften, 'ny' er lesbarhetsforslaget. */
  style?: PlanStyle;
  /** Overskriftens størrelse i punkter. Følger ikke krympingen av resten av teksten. Standard 16. */
  titleSizePt?: number;
  /** Vis forklaringen. Standard: valget i planen. */
  showLegend?: boolean;
  /** Vis kalenderen også under planen. Standard: valget i planen. */
  showBottomCalendar?: boolean;
  /** Måneds- eller ukesvisning. Standard: valget i planen. Utkikken viser alltid uker. */
  calendarMode?: 'month' | 'week';
  /** Utkikk: hele planen i miniatyr under planen, og de neste milepælene. */
  lookahead?: LookaheadExtras;
  /** Statuslinjen, når den er slått på og har en dato. */
  status?: { moment: StatusMoment; style: StatusLine };
  /** Dagens dato (YYYY-MM-DD) når linjen for i dag er slått på. */
  today?: string;
}

/** Statuslinjen i mm. */
export interface StatusMark {
  x: number;
  y0: number;
  y1: number;
  width: number;
  color: string;
  /** «Status 6.11» i en lapp øverst ved streken. */
  tag: { x: number; y: number; w: number; h: number; text: TextBlock } | null;
  /** Fremdriftsfronten: punkter x0,y0,x1,y1,… og avviket ved knekkpunktene. */
  front: { points: number[]; labels: { x: number; y: number; w: number; h: number; text: TextBlock }[] } | null;
}

/** Hele planen i miniatyr med perioden i utkikken markert. */
export interface Overview {
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  bars: { x0: number; x1: number; y: number; h: number; fill: string }[];
  window: { x0: number; x1: number };
  months: number[];
  years: { x: number; label: TextBlock }[];
  label: TextBlock;
  upcoming: TextBlock | null;
}

export const DEFAULT_TITLE_PT = 16;
/** Største tekst i forklaringen og datoen nederst, i punkter. */
export const LEGEND_MAX_PT = 10;
/** Bredden på fargeruten i forklaringen, i forhold til tekststørrelsen. */
const SWATCH_W = 1.8;

export type PlanStyle = 'excel' | 'ny';

export interface TextBlock {
  x: number;
  y: number; // grunnlinje for første linje
  lines: string[];
  size: number; // mm
  color: string;
  anchor: 'start' | 'middle' | 'end';
  bold?: boolean;
  /** Fet skrift per linje (overstyrer bold). */
  boldLines?: boolean[];
  rotate?: 0 | 90 | -90;
  /** Datoraden: linjene fra og med `from` tegnes mindre og i dempet farge (valgfritt). */
  sub?: DateSub;
  /** Linjer med egen farge eller understreking på deler av teksten, linje for linje (valgfritt). Uten for en linje har hele linjen `color`. */
  runs?: (TextRun[] | undefined)[];
}

/** Hvor langt spissen på en boks som fortsetter utenfor kalenderen går inn i boksen, i mm. */
export const ARROW_MM = 1.6;

export interface BoxItem {
  kind: 'box';
  id: string;
  x0: number;
  x1: number;
  y: number;
  h: number;
  fill: string;
  border: string | null;
  text: TextBlock | null;
  /** leader: punkter x0,y0,x1,y1,… fra innsiden av boksen til streken foran teksten. */
  callout: { box: { x: number; y: number; w: number; h: number }; text: TextBlock; leader: number[] } | null;
  arrowLeft: boolean;
  arrowRight: boolean;
  /** Høyden teksten krever, før en høyde valgt i appen. */
  minH?: number;
  /** Overskriftsboks: tegnes bak de andre, og andre bokser kan ligge inne i den. */
  header?: boolean;
  /** Multi Lane-boks: går ned til bunnen av en lane lenger ned, uten å gjøre noen lane høyere. */
  span?: boolean;
  /** Teksten i en høyere boks: andelen av den ekstra høyden over teksten (0 oppe, 1 nede). Uten står den i midten. */
  textAt?: number;
  /**
   * Tekstfeltet: bredde og høyde på arket med luft rundt, og hvor mye ikonene tar av bredden til høyre.
   * Brukes når teksten dras i boksen.
   */
  tsize?: { w: number; h: number; inset: number };
  /** Multi Lane-boks: området i høyden teksten kan stå i (fra toppen av boksen), når den står i en bestemt lane. */
  textRange?: [number, number];
  /** «Tegn fremst»: ligger over alle andre bokser og treffes først ved klikk. */
  front?: boolean;
  /** Gjennomsiktig fyll (0–1) på overskrifts- og Multi Lane-bokser. Uten er fyllet helt. */
  fillOpacity?: number;
  /** Ikoner for høylytt arbeid og nattarbeid på høyre kant. */
  marks?: BoxMarks;
  /** Høyden på boksen med én tekstlinje, som ikonene stilles etter. */
  lineBoxH?: number;
  /** Fargen på den lyse innerkanten, når faget har den. */
  innerEdge?: string;
  /** Skravering: strekene som én sti (M og L), de svake strekene bak teksten, fargen og strekbredden. */
  hatch?: { d: string; under: string; color: string; width: number };
  /** Fremdrift som felt i boksen (plan.layout.progressStyle = 'fill'). */
  progressFill?: ProgressFill;
}

export interface MilestoneItem {
  kind: 'milestone';
  id: string;
  x: number;
  y: number; // senter
  size: number;
  symbol: 'diamond' | 'flag';
  color: string;
  label: TextBlock;
  labelBox: { x: number; y: number; w: number; h: number };
  verticalLine: boolean;
  /** Et bilde satt inn i appen er symbolet; flagget eller ruteren tegnes ikke. */
  imageSymbol?: boolean;
  /** Snudd flagg: stangen ligger vannrett øverst og går mot høyre (1) eller venstre (−1) fra datoen. */
  turned?: 1 | -1;
}

export type Item = BoxItem | MilestoneItem;

/** Boksen, eller symbolet til milepælen, som rektangel. Brukes der en pil fra en fritekst kan peke. */
export const itemRect = (it: Item): Rect =>
  it.kind === 'box' ? { x: it.x0, y: it.y, w: it.x1 - it.x0, h: it.h } : { x: it.x - it.size / 2, y: it.y - it.size / 2, w: it.size, h: it.size };

export interface CalendarRow {
  y: number;
  h: number;
  cells: { x0: number; x1: number; label: string; strong: boolean; fill: string }[];
  size: number;
  /** Månedsnavn skrives loddrett, slik Excel gjør. */
  rotate: boolean;
  /** Excel-lik ukesrad: prikket grå strek ved månedsskifte. */
  dotMonths?: boolean;
}

export interface LaneLayout {
  id: string;
  y0: number;
  y1: number;
  fill: string | null;
  title: TextBlock;
  /** Øverste plass for bokser (y0 + luft). */
  top: number;
  /** Laveste høyde lanen kan få uten at noe kuttes. */
  minH: number;
  /** Høyden er valgt i appen (og gjelder: Kompakt ser bort fra den). */
  manual: boolean;
  /** Venstre kant av navnefeltet. Lanes i en gruppe har baren til venstre for seg. */
  titleX0: number;
}

/** Baren til en gruppe av lanes: smal, med rotert tekst, til venstre for lane-navnene. */
export interface LaneGroupLayout {
  id: string;
  /** Bredden baren ville hatt automatisk (mm), og om bredden er valgt i appen. */
  autoW: number;
  chosen: boolean;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  fill: string;
  title: TextBlock;
}

/** Bakgrunnsstriper i planområdet: annenhver måned litt mørkere. */
export interface Band {
  x0: number;
  x1: number;
  fill: string;
  /** Bare innenfor en lane. Mangler de: hele planområdet. */
  y0?: number;
  y1?: number;
}

export interface LegendEntry {
  x: number;
  y: number;
  w: number;
  h: number;
  fill: string;
  border: string | null;
  textColor: string;
  /** Faget oppføringen viser (ikke for symboler). */
  trade?: string;
  label: TextBlock;
  /** Symbolforklaring i stedet for fagfarge (bare i ny stil). */
  symbol?: 'diamond' | 'flag' | 'holiday' | 'new' | 'moved' | 'progress' | 'baseLate' | 'baseEarly' | MarkKind;
  /** Nøkkelen i plan.layout.legendItems: fagnavnet, eller FERIE_KEY. */
  key: string;
}

/** Nøkler i plan.layout.legendItems for endringsvisningen. */
export const CHANGE_KEYS = { new: '(ny)', moved: '(ny dato)' } as const;
/** Nøkkelen for fremdrift som felt i plan.layout.legendItems. */
export const PROGRESS_KEY = '(ferdig)';
/** Fargen endringene markeres med. */
export const CHANGE_COLOR = '#E8590C';

/** Markering av en boks som er ny eller har fått nye datoer ved siste oppdatering fra Project. */
export interface ChangeMark {
  id: string;
  kind: 'new' | 'moved';
  /** Rammen rundt boksen eller milepælen slik den står nå. */
  x0: number;
  x1: number;
  y: number;
  h: number;
  /** Der den sto før (bare for nye datoer, og bare når de gamle datoene er i kalenderen). */
  ghost: { x0: number; x1: number } | null;
}

/** % ferdig som stripe nederst i boksen, og baseline som strek under den. */
export interface ProgressMark {
  id: string;
  x0: number;
  x1: number;
  y: number;
  h: number;
  /** Andel ferdig, 0–1. Null når fremdrift ikke vises eller boksen ikke har aktiviteter. */
  done: number | null;
  /** Der fremdriften står (mm), regnet i arbeidstid fra boksens start, som fremdriftsfronten. */
  xDone: number;
  /** Baseline fra første baseline-start til siste baseline-slutt, når det vises og finnes. */
  base: {
    x0: number;
    x1: number;
    start: string;
    finish: string;
    /** Streken i boksens farge (plan.layout.baselineStyle = 'color'). */
    color: string;
    /** Fra baseline-slutt til slutten nå, når de er ulike. late: boksen slutter senere enn baseline. */
    slip: { x0: number; x1: number; late: boolean } | null;
  } | null;
  /** Multi Lane-boks: stripen tegnes sammen med boksen, bak boksene som ligger oppå den. */
  behind?: boolean;
  /** Fremdriften vises også som felt i boksen (BoxItem.progressFill), i tillegg til stripen. */
  asFill?: boolean;
}

/** Nøkkelen for ferie i plan.layout.legendItems. Fagnavn kan ikke ha parentes rundt hele navnet utenom «(none)». */
export const FERIE_KEY = '(ferie)';

export interface Layout {
  width: number;
  height: number;
  margin: number;
  textScale: number;
  textSizePt: number;
  title: TextBlock;
  /** Tekst øverst til høyre, hvis noen. */
  headerRight?: TextBlock;
  /** Standardstørrelsene i punkter, før egne valg: teksten til høyre og forklaringen. */
  headerRightBasePt: number;
  legendBasePt: number;
  /** Standardstørrelsen på kalenderen, og størrelsen den har nå, i punkter. */
  calendarBasePt: number;
  calendarPt: number;
  /** Standardstørrelsen på datoen ved statuslinjen, og størrelsen den har nå, i punkter. */
  statusLabelBasePt: number;
  statusLabelPt: number;
  calendarBottomPt: number;
  /** Nedre kant av toppfeltet med overskrift, logo og tekst til høyre, i mm. */
  headerBottom: number;
  subtitle: TextBlock;
  plot: { x0: number; x1: number; y0: number; y1: number };
  laneTitleX: number;
  /** Lane-kolonnen: navnenes tekststørrelse og luft (mm), automatisk bredde og grensene for valgt bredde. */
  laneCol: LaneColumn;
  /** Kalendervisningen som faktisk er tegnet. */
  calendarMode: 'month' | 'week';
  calendarTop: CalendarRow[];
  calendarBottom: CalendarRow[];
  lanes: LaneLayout[];
  /** Barene til gruppene av lanes. */
  laneGroups: LaneGroupLayout[];
  grid: { x: number; strong: boolean; month: boolean }[];
  bands: Band[];
  holidays: { x0: number; x1: number }[];
  items: Item[];
  /** Fagene som har lys innerkant på boksene, automatisk eller valgt. */
  innerEdgeTrades: string[];
  /** Fagene som ville fått innerkant automatisk, uansett valg. */
  innerEdgeAuto: string[];
  legend: LegendEntry[];
  /** Planen er så lav som innholdet (Kompakt), ikke fylt ut til arket. */
  compact: boolean;
  /** Planen er høyere enn arket, selv etter krymping. */
  overflow: boolean;
  /** Teksten måtte krympes under valgt minimum for at alt skulle få plass. */
  belowMin: boolean;
  style: PlanStyle;
  /** Datoen (ÅÅÅÅ-MM-DD) som starter ved x, til nye bokser. */
  dateAt(x: number): string;
  /** Bilder satt inn i appen, i mm. Bilder festet til en dato utenfor kalenderen er ikke med. */
  images: PlacedImage[];
  /** Piler fra fritekst, i samme rekkefølge som bildene. */
  arrows: PlacedArrow[];
  changes: ChangeMark[];
  /** Fremdrift i boksene og baseline under dem, når det er slått på. */
  progress: ProgressMark[];
  /** Hvordan baseline tegnes (plan.layout.baselineStyle). */
  baselineStyle: BaselineStyle;
  /** Linjen for i dag (midt på dagen), når den er slått på og dagen er i kalenderen. */
  todayX: number | null;
  /** x for midten av en dag (YYYY-MM-DD), eller null når dagen ikke er med i kalenderen. */
  xOfDate(iso: string): number | null;
  /** Logo øverst til venstre, i mm. */
  logo: { x: number; y: number; w: number; h: number; href: string } | null;
  /** De kritiske linjene gjennom de merkede boksene, i nummerrekkefølge. Linjer uten bokser er ikke med. */
  criticals: CriticalLine[];
  /** Én tekstlinje i mm. Høyder og plasser valgt i appen lagres i tekstlinjer, så de følger tekststørrelsen. */
  unit: number;
  /** Utkikk: hele planen i miniatyr under planen. */
  overview: Overview | null;
  /** Egendefinert planområde: kantene og omrisset i mm. Lanene, rutenettet og feriene klippes til omrisset. */
  area: (AreaEdges & { polygon: Pt[] }) | null;
  /** Utkikk uten miniatyr: linjen med de neste milepælene står alene. */
  upcoming: TextBlock | null;
  /** Statuslinjen, eller null når den er av eller datoen er utenfor kalenderen. */
  status: StatusMark | null;
  /** Bildet til planens eget merke (data-URL), eller null. */
  customMark: string | null;
}

const MARGIN = 6;
/** Toppen er litt smalere enn sidene og bunnen, så logo og overskrift står nærmere arkets kant. Skrivere klarer 5 mm. */
const TOP_MARGIN = 5;
/** Bunnen er smalest: forklaringen og datoen tåler å stå nær kanten, og de fleste skrivere klarer 4 mm. */
const BOTTOM_MARGIN = 4;
export const PAD_X = 0.7;
export const PAD_Y = 0.25; // Excel har lite luft over og under teksten
const GAP = 0; // Excel stabler boksene kant i kant

export const MILESTONE_COLORS: Record<string, { fill: string; text: string }> = {
  red: { fill: '#FF0000', text: '#FFFFFF' },
  yellow: { fill: '#FCF600', text: '#000000' },
  green: { fill: '#008000', text: '#FFFFFF' },
  blue: { fill: '#0033CC', text: '#FFFFFF' },
  orange: { fill: '#FFA500', text: '#000000' },
  black: { fill: '#000000', text: '#FFFFFF' },
};

interface Variant {
  item: Item;
  fx0: number;
  fx1: number;
  h: number;
}

interface Piece extends Variant {
  sortX: number;
  sortW: number;
  /** Alternative plasseringer (callout til høyre/venstre, på én eller flere linjer). Den første er standard. */
  alts?: Variant[];
  /** Fast plass i lanen (mm fra toppen), valgt i appen. */
  lock?: number;
  /** Overskriftsboks: bare tekstfeltet øverst (mm) stenger for bokser med fast plass. */
  band?: number;
  /** Overskriftsboks med teksten nederst: tekstfeltet (mm) som må få plass under boksene inni. */
  foot?: number;
  /** Plassert i Kompakt: flyttes ikke når tomrom tas bort. */
  stay?: boolean;
}

/**
 * Som pack, men hver brikke kan ha flere varianter. Velger varianten som ender lavest i lanen,
 * og ved likt den med smalest fotavtrykk, så den sperrer minst for de neste brikkene.
 */
export function packVariants(
  /** bx: selve boksen i bredden, uten callout. Brukes til å se hvilke bokser som står inne i en overskriftsboks. */
  pieces: { alts: { fx0: number; fx1: number; h: number }[]; lock?: number; band?: number; foot?: number; bx?: [number, number] }[],
  gap = GAP,
  limit?: (fx0: number, fx1: number) => [number, number],
  /** Trapp: en løs brikke legges aldri over en løs brikke foran i rekken som den overlapper i tid. */
  stair = false,
): { y: number; k: number; bad?: boolean; h?: number }[] {
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  // Overskriftsbokser: for bokser med fast plass er det bare tekstfeltet øverst som er opptatt
  const inner: { x0: number; x1: number; y0: number; y1: number }[] = [];
  const lowest = (p: { fx0: number; fx1: number; h: number }, from = 0, locked = false) => {
    const overlapping = (locked ? inner : placed).filter((q) => p.fx0 < q.x1 - 1e-6 && q.x0 < p.fx1 - 1e-6);
    const candidates = [from, ...overlapping.map((q) => q.y1 + gap)].filter((c) => c >= from - 1e-6).sort((a, b) => a - b);
    return candidates.find((c) => overlapping.every((q) => c + p.h <= q.y0 + 1e-6 || c >= q.y1 + gap - 1e-6)) ?? from;
  };
  const out: { y: number; k: number; bad?: boolean; h?: number }[] = new Array(pieces.length);
  const rectOf = new Map<number, number>();
  // Brikker med fast plass legges først, så de andre pakkes rundt dem
  const order = pieces.map((_, i) => i);
  const lockAt = liftLocks(pieces, limit);
  // Overskriftsbokser først ved lik plass, så boksene inne i dem legges oppå
  const locked = order.filter((i) => pieces[i].lock !== undefined).sort((a, b) => lockAt[a]! - lockAt[b]! || (pieces[b].band !== undefined ? 1 : 0) - (pieces[a].band !== undefined ? 1 : 0));
  const free = order.filter((i) => pieces[i].lock === undefined);
  // Trapp: tidsrommet (selve boksen, uten callout) og bunnen til løse brikker som er lagt
  const laid: { x0: number; x1: number; y1: number }[] = [];
  for (const i of [...locked, ...free]) {
    // Overskriftsboksene blir høyere når boksene inni dem er skjøvet ned, før resten pakkes rundt dem
    if (i === free[0]) growHeaders();
    const p = pieces[i];
    const span = p.bx ?? [p.alts[0].fx0, p.alts[0].fx1];
    const below = stair && p.lock === undefined ? laid.filter((q) => span[0] < q.x1 - 1e-6 && q.x0 < span[1] - 1e-6).reduce((m, q) => Math.max(m, q.y1 + gap), 0) : 0;
    let best = { y: 0, k: 0, score: Infinity, w: Infinity, bad: false };
    p.alts.forEach((v, k) => {
      // Egendefinert planområde: brikken må ligge mellom kantene der den står
      const [lo, hi] = limit ? limit(v.fx0, v.fx1) : [0, Infinity];
      const y = lowest(v, Math.max(lockAt[i] ?? 0, lo, below), p.lock !== undefined);
      const bad = y + v.h > hi + 1e-6;
      // En variant som går utenfor kanten velges bare når ingen andre får plass
      const score = y + v.h + (bad ? 1e6 : 0);
      const w = v.fx1 - v.fx0;
      if (score < best.score - 1e-6 || (Math.abs(score - best.score) <= 1e-6 && w < best.w - 1e-6)) best = { y, k, score, w, bad };
    });
    const v = p.alts[best.k];
    rectOf.set(i, placed.length);
    placed.push({ x0: v.fx0, x1: v.fx1, y0: best.y, y1: best.y + v.h });
    inner.push({ x0: v.fx0, x1: v.fx1, y0: best.y, y1: best.y + (p.band ?? v.h) });
    if (stair && p.lock === undefined) laid.push({ x0: span[0], x1: span[1], y1: best.y + v.h });
    out[i] = best.bad ? { y: best.y, k: best.k, bad: true } : { y: best.y, k: best.k };
  }
  if (!free.length) growHeaders();
  return out;

  /**
   * En boks med fast plass inne i en overskriftsboks kan bli skjøvet ned, f.eks. av en callout over den.
   * Da blir overskriftsboksen høyere, så boksen fortsatt står inni den. Hører til gjør bokser som er
   * satt inne i den: startpunktet innenfor overskriftsboksen og hele bredden under den.
   */
  function growHeaders() {
    const heads = locked.filter((i) => pieces[i].band !== undefined).sort((a, b) => pieces[a].alts[out[a].k].h - pieces[b].alts[out[b].k].h);
    for (const i of heads) {
      const v = pieces[i].alts[out[i].k];
      const y0 = lockAt[i]!;
      const h0 = out[i].h ?? v.h;
      let bottom = -Infinity;
      for (const j of locked) {
        if (j === i) continue;
        const w = pieces[j].alts[out[j].k];
        // Boksen selv må stå innenfor; en callout kan gjerne stikke ut på siden
        const [k0, k1] = pieces[j].bx ?? [w.fx0, w.fx1];
        const [h0x, h1x] = pieces[i].bx ?? [v.fx0, v.fx1];
        if (k0 < h0x - 1e-6 || k1 > h1x + 1e-6 || lockAt[j]! < y0 - 1e-6 || lockAt[j]! >= y0 + h0 - 1e-6) continue;
        bottom = Math.max(bottom, out[j].y + (out[j].h ?? w.h));
      }
      const need = bottom + PAD_Y + (pieces[i].foot ?? 0) - out[i].y;
      if (need <= h0 + 1e-6) continue;
      out[i].h = need;
      placed[rectOf.get(i)!].y1 = out[i].y + need;
    }
  }
}

/** Boksen i bredden, uten callout (milepæler: hele brikken). */
const boxX = (p: Piece): [number, number] | undefined => (p.item.kind === 'box' ? [p.item.x0, p.item.x1] : undefined);

/**
 * Egendefinert planområde: en brikke med fast plass som går under bunnkanten, løftes så underkanten
 * står i flukt med kanten. En overskriftsboks tar med seg boksene med fast plass inne i den, så de
 * beholder avstanden. Brikken løftes aldri over toppkanten. Uten kanter er plassen som før.
 */
function liftLocks(
  pieces: { alts: { fx0: number; fx1: number; h: number }[]; lock?: number; band?: number }[],
  limit?: (fx0: number, fx1: number) => [number, number],
): (number | undefined)[] {
  const at = pieces.map((p) => p.lock);
  if (!limit) return at;
  const locked = pieces.map((_, i) => i).filter((i) => pieces[i].lock !== undefined);
  const done = new Set<number>();
  // Overskriftsboksene først, ovenfra, så boksene inne i dem følger med
  const heads = locked.filter((i) => pieces[i].band !== undefined).sort((a, b) => pieces[a].lock! - pieces[b].lock!);
  for (const i of [...heads, ...locked.filter((i) => pieces[i].band === undefined)]) {
    if (done.has(i)) continue;
    const p = pieces[i];
    const v = p.alts[0];
    const y0 = p.lock!;
    const group = [i];
    if (p.band !== undefined)
      for (const j of locked) {
        if (j === i || done.has(j)) continue;
        const w = pieces[j].alts[0];
        const y = pieces[j].lock!;
        if (w.fx0 >= v.fx0 - 1e-6 && w.fx1 <= v.fx1 + 1e-6 && y >= y0 - 1e-6 && y + w.h <= y0 + v.h + 1e-6) group.push(j);
      }
    // Hvor mye gruppen må opp for at alle står over bunnkanten, og hvor mye den kan før en treffer toppkanten
    let need = 0;
    let room = Infinity;
    for (const j of group) {
      const w = pieces[j].alts[0];
      const [lo, hi] = limit(w.fx0, w.fx1);
      need = Math.max(need, pieces[j].lock! + w.h - hi);
      room = Math.min(room, pieces[j].lock! - lo);
    }
    const lift = Math.max(0, Math.min(need, room));
    for (const j of group) {
      done.add(j);
      at[j] = pieces[j].lock! - lift;
    }
  }
  return at;
}

/**
 * Tar bort tomrom over brikkene uten å endre rekkefølgen. Ovenfra og ned flyttes hver brikke opp til
 * den treffer en brikke den lå under. Brikker som overlappet (bokser inne i en overskriftsboks),
 * beholder avstanden seg imellom. Ingen brikke flyttes nedover.
 */
export function closeGaps(pieces: { fx0: number; fx1: number; h: number }[], ys: number[], stay: boolean[] = [], gap = GAP): number[] {
  const order = ys.map((_, i) => i).sort((a, b) => ys[a] - ys[b] || a - b);
  const out = ys.slice();
  const done: number[] = [];
  for (const i of order) {
    const p = pieces[i];
    done.push(i);
    if (stay[i]) continue;
    let y = 0;
    for (const j of done.slice(0, -1)) {
      const q = pieces[j];
      if (!(p.fx0 < q.fx1 - 1e-6 && q.fx0 < p.fx1 - 1e-6)) continue;
      y = Math.max(y, ys[j] + q.h <= ys[i] + 1e-6 ? out[j] + q.h + gap : out[j] + (ys[i] - ys[j]));
    }
    out[i] = y;
  }
  return out;
}

/** Plasserer brikker i en lane: hver brikke legges så høyt som mulig uten å overlappe. */
export function pack(pieces: { fx0: number; fx1: number; h: number }[], gap = GAP): number[] {
  const placed: { x0: number; x1: number; y0: number; y1: number }[] = [];
  return pieces.map((p) => {
    const overlapping = placed.filter((q) => p.fx0 < q.x1 - 1e-6 && q.x0 < p.fx1 - 1e-6);
    const candidates = [0, ...overlapping.map((q) => q.y1 + gap)].sort((a, b) => a - b);
    const y = candidates.find((c) => overlapping.every((q) => c + p.h <= q.y0 + 1e-6 || c >= q.y1 + gap - 1e-6)) ?? 0;
    placed.push({ x0: p.fx0, x1: p.fx1, y0: y, y1: y + p.h });
    return y;
  });
}

/**
 * Linjene for rotert tekst. Linjene står side om side, så bredden på boksen bestemmer hvor mange
 * det er plass til. Teksten brytes så kort som mulig innenfor det, så boksen blir lavest mulig.
 * Er det ikke plass til flere linjer enn teksten har fra før, står hver tekstlinje hel, som før.
 */
export function rotatedLines(raw: string[], innerW: number, size: number, measure: Measure, room = 0, bold = false): string[] {
  const maxLines = Math.floor((innerW + 1e-6) / (size * LINE_HEIGHT));
  if (maxLines <= raw.length) return raw;
  // Linjene kan være så lange som høyden boksen har fått
  if (room > 0) {
    const fit = wrapLines(raw, room, size, measure, bold);
    const words = new Set(raw.join(' ').split(/\s+/));
    if (fit.length <= maxLines && fit.every((l) => l.split(/\s+/).every((wd) => !wd || words.has(wd)))) return fit;
  }
  const words = raw.flatMap((l) => l.split(/\s+/)).filter(Boolean);
  let lo = Math.max(0, ...words.map((wd) => measure(wd, size, bold)));
  let hi = widest(raw, size, measure, bold);
  if (hi <= lo) return raw;
  // Korteste linjelengde der teksten får plass i maxLines linjer
  for (let k = 0; k < 20; k++) {
    const mid = (lo + hi) / 2;
    if (wrapLines(raw, mid, size, measure, bold).length <= maxLines) hi = mid;
    else lo = mid;
  }
  return wrapLines(raw, hi, size, measure, bold);
}

export const DEFAULT_MIN_TEXT_PT = 6;
/** Topptekst, forklaring, logo og merker er aldri mer enn dobbelt så store, eller under halvparten av standarden. */
export const MAX_TEXT_SCALE = 2;
/**
 * Tekst i en boks eller lane-titlene kan bli tre ganger så stor som planens tekst. På en tett plan
 * krymper planens tekst mye, og da trengs mer rom for å løfte enkeltbokser og lane-navn.
 */
export const MAX_BOX_TEXT_SCALE = 3;
export const MIN_TEXT_SCALE = 0.5;
const clampScale = (s: number | undefined, max = MAX_TEXT_SCALE) => Math.min(max, Math.max(MIN_TEXT_SCALE, s ?? 1));
/** Lane-navnene er litt større enn teksten i boksene når ingen annen størrelse er valgt. */
export const LANE_TITLE_DEFAULT = 1.15;
/** Standardstørrelsen på lane-navnene i forhold til planens tekst, rundet til halve punkter. */
export function defaultLaneTitleScale(planPt: number): number {
  return planPt > 0 ? Math.round(planPt * LANE_TITLE_DEFAULT * 2) / 2 / planPt : 1;
}
/** Lane-navnenes størrelse i forhold til planens tekst: valgt størrelse, ellers standard. */
export function laneTitleScaleOf(layout: { laneTitleScale?: number }, planPt: number): number {
  return clampScale(layout.laneTitleScale ?? defaultLaneTitleScale(planPt), MAX_BOX_TEXT_SCALE);
}
/** Lenger ned krymper vi aldri, heller ikke for å få plass. */
export const ABS_MIN_TEXT_PT = 3;

/** Tegner planen med fast tekststørrelse: scale ganger opts.textSizePt, uten å krympe. */
export function layoutAtScale(file: PlanFile, opts: LayoutOptions, measure: Measure, scale: number): Layout {
  return layoutAt(file, opts, measure, scale);
}

/**
 * Tegner planen. Med fitToSheet finner den største tekststørrelsen (i trinn på 0,25 pt) mellom
 * minTextPt og valgt størrelse der planen får plass. Får den ikke plass ved minTextPt, krympes
 * teksten videre (ned til ABS_MIN_TEXT_PT) og merkes belowMin, så hele planen alltid er synlig
 * og appen kan foreslå annet ark. Bare om den ikke får plass selv da, merkes den overflow.
 */
export function computeLayout(file: PlanFile, opts: LayoutOptions, measure: Measure): Layout {
  const full = layoutAt(file, opts, measure, 1);
  if (!opts.fitToSheet || !full.overflow) return full;
  const STEP = 0.25;
  const minPt = Math.min(opts.textSizePt, opts.minTextPt ?? DEFAULT_MIN_TEXT_PT);
  const at = (pt: number) => layoutAt(file, opts, measure, pt / opts.textSizePt);
  let lo = Math.ceil(minPt / STEP);
  let hi = Math.floor(opts.textSizePt / STEP) - 1;
  const floor = at(lo * STEP);
  if (floor.overflow) {
    // Hellere liten tekst enn en plan som kuttes: krymp videre under minimum, og merk det
    let a = Math.ceil(ABS_MIN_TEXT_PT / STEP);
    let b = lo - 1;
    const bottom = at(a * STEP);
    if (bottom.overflow) return { ...bottom, belowMin: true };
    let best = bottom;
    while (a < b) {
      const mid = Math.ceil((a + b + 1) / 2);
      const L = at(mid * STEP);
      if (L.overflow) b = mid - 1;
      else {
        a = mid;
        best = L;
      }
    }
    return { ...best, belowMin: true };
  }
  let best = floor;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi + 1) / 2);
    const L = at(mid * STEP);
    if (L.overflow) hi = mid - 1;
    else {
      lo = mid;
      best = L;
    }
  }
  return best;
}

/** Hvor stor teksten blir med andre ark, til forslag når planen er trang. */
export function fitAlternatives(file: PlanFile, opts: LayoutOptions, measure: Measure): { paper: Paper; orientation: Orientation; textSizePt: number; fits: boolean }[] {
  const out: { paper: Paper; orientation: Orientation; textSizePt: number; fits: boolean }[] = [];
  for (const paper of ['A3', 'A2', 'A1'] as Paper[])
    for (const orientation of ['landscape', 'portrait'] as Orientation[]) {
      if (paper === (opts.paper ?? 'A3') && orientation === opts.orientation) continue;
      const L = computeLayout(file, { ...opts, paper, orientation, fitToSheet: true }, measure);
      out.push({ paper, orientation, textSizePt: L.textSizePt, fits: !L.overflow && !L.belowMin });
    }
  return out;
}

function layoutAt(file: PlanFile, opts: LayoutOptions, measure: Measure, scale: number, arrange?: ArrangeRequest): Layout {
  const { width: W, height: H } = sheetSize(opts.paper ?? 'A3', opts.orientation);
  const ny = opts.style === 'ny';
  const base = opts.textSizePt * PT_TO_MM * scale;
  const lh = base * LINE_HEIGHT;
  // Fagfarger fra appen går foran fargene fra Project
  const fileColors: TradeColor[] = tradeColors(file);
  const colors = new Map<string, TradeColor>(fileColors.map((c) => [c.name, c]));
  const noneColor = colors.get('(none)') ?? { name: '(none)', fill: '#FFFAC8', border: '#000000', text: '#000000' };

  // ---- Overskrift ----
  // Overskriften har fast størrelse, som i Excel uten «Skaler med dokument»
  const titleSize = (opts.titleSizePt ?? DEFAULT_TITLE_PT) * PT_TO_MM;
  const lg = file.plan.layout.logo;
  // Logoen har fast standardhøyde (som ved 16 pt overskrift), så større overskrift ikke gir større logo
  const logoH = lg ? Math.max(DEFAULT_TITLE_PT * PT_TO_MM * 1.2, 6) * clampScale(file.plan.layout.logoScale) : 0;
  // Toppteksten til høyre: litt mindre enn overskriften, midtstilt i høyden i toppfeltet
  const rightLines = splitLines(file.plan.layout.headerRight ?? '');
  while (rightLines.length && !rightLines[rightLines.length - 1]) rightLines.pop();
  const rightBase = titleSize * 0.6;
  const rightSize = rightBase * clampScale(file.plan.layout.headerRightScale);
  const rightH = rightLines.length * rightSize * LINE_HEIGHT;
  const headerH = Math.max(titleSize * 1.4, logoH + 1.5, rightH + 1.5);
  const title: TextBlock = { x: W / 2, y: TOP_MARGIN + headerH / 2 + titleSize * 0.35, lines: [(file.plan.layout.title ?? file.plan.title).replace(/\s*[\r\n]+\s*/g, ' ')], size: titleSize, color: '#000000', anchor: 'middle', bold: true };
  const headerRight: TextBlock | undefined = rightLines.length
    ? { x: W - MARGIN, y: TOP_MARGIN + (headerH - rightH) / 2 + rightSize * 0.9, lines: rightLines, size: rightSize, color: '#000000', anchor: 'end' }
    : undefined;
  const logo = lg ? { x: MARGIN, y: TOP_MARGIN + (headerH - 1.5 - logoH) / 2, w: Math.min(logoH * lg.aspect, W / 3), h: Math.min(logoH, W / 3 / lg.aspect), href: lg.data } : null;

  // ---- Lane-kolonnen: se lanewidth.ts ----
  const lanes = file.lanes.filter((l) => l.shown && !l.hidden);
  const titlePad = 2 * PAD_X + 2;
  // Lane-titlene har én felles størrelse, i forhold til teksten i boksene (litt større som standard)
  const laneSize = base * laneTitleScaleOf(file.plan.layout, opts.textSizePt * scale);
  const laneLh = laneSize * LINE_HEIGHT;
  // "|" i lane-navnet er linjeskift, som i boksteksten
  const laneRaw = lanes.map((l) => splitLines(l.name));
  const longestWord = Math.max(0, ...laneRaw.flat().flatMap((t) => t.split(/\s+/).map((w) => measure(w, laneSize, true))));
  const widestName = Math.max(0, ...laneRaw.flat().map((t) => measure(t, laneSize, true)));
  const colIn = { longestWord, widestName, pad: titlePad, size: laneSize, sheetW: W, chosen: file.plan.layout.laneTitleWidth };
  const LANE_TITLE_W = laneColumnWidth(colIn);
  const laneCol: LaneColumn = { size: laneSize, pad: titlePad, auto: autoLaneWidth(colIn), min: minLaneWidth(colIn), max: maxLaneWidth(colIn), chosen: !!colIn.chosen };
  // Grupper av lanes: baren tar plass fra navnene i gruppen, så kolonnen blir ikke bredere.
  // Like bred som linjene i teksten, eller valgt bredde (se groupBarWidth).
  const runs = groupRuns(file.plan.layout.laneGroups, lanes.map((l) => l.id)).map((r) => {
    const lines = splitLines(r.group.name);
    const autoW = groupBarWidth(undefined, Math.max(1, lines.length) * laneLh + 1.2, laneSize, LANE_TITLE_W);
    const w = groupBarWidth(r.group.barWidth, Math.max(1, lines.length) * laneLh + 1.2, laneSize, LANE_TITLE_W);
    const len = Math.max(0, ...lines.map((t) => measure(t, laneSize, true)));
    return { ...r, lines, w, autoW, len };
  });
  const barW = lanes.map(() => 0);
  // Lanes i en gruppe med loddrette navn
  const rotated = lanes.map(() => false);
  for (const r of runs)
    for (let i = r.start; i <= r.end; i++) {
      barW[i] = r.w;
      rotated[i] = !!r.group.rotateNames;
    }
  // Luft i lanene følger tekststørrelsen
  const LANE_PAD = Math.max(0.5, base * 0.3);

  // ---- Tidsakse ----
  const laneTitleX = MARGIN;
  const x0 = MARGIN + LANE_TITLE_W;
  const x1 = W - MARGIN;
  const calMode = opts.lookahead ? file.plan.calendar.mode : (opts.calendarMode ?? file.plan.calendar.mode);
  const builtAxis = buildTimeAxis({ ...file.plan.calendar, mode: calMode }, x0, x1);
  // Excel-lik ukesvisning fordeler ukene på månedene slik Excel gjorde
  const axis: TimeAxis =
    !ny && builtAxis.mode === 'week' ? { ...builtAxis, columns: builtAxis.columns.map((c) => ({ ...c, monthLabel: c.excelMonth, monthYear: c.excelMonthYear })) } : builtAxis;
  // Kalenderen følger planens tekst, men krymper ikke under minste tekststørrelse, og kan ha egen størrelse
  const calStdPt = calendarStandardPt(opts.textSizePt * scale, opts.textSizePt, opts.minTextPt ?? DEFAULT_MIN_TEXT_PT);
  // Kalenderen nederst kan ha egen størrelse; ellers samme som øverst
  const calTop = calendarGeometry(calendarPt(file.plan.layout.calendarTextSize, calStdPt) * PT_TO_MM, axis, ny, measure);
  const calBot = file.plan.layout.calendarBottomTextSize === undefined ? calTop : calendarGeometry(calendarPt(file.plan.layout.calendarBottomTextSize, calStdPt) * PT_TO_MM, axis, ny, measure);
  const calH = calTop.h;
  const bottomCal = opts.showBottomCalendar ?? file.plan.calendar.bottomCalendar;

  // ---- Bokser og milepæler per lane ----
  const compact = opts.heightMode === 'compact';
  const lanePieces = lanes.map((lane) => buildPieces(lane, file, axis, base, lh, measure, colors, noneColor, ny, compact));

  // ---- Lane-titler og innholdshøyde ----
  // Med valgt bredde kan ord deles ved bindestrek (og få bindestrek). Automatisk brytes som før.
  const wrapTitle = laneCol.chosen ? wrapHyphenated : wrapLines;
  const titleLines = laneRaw.map((raw, i) => (rotated[i] ? raw : wrapTitle(raw, LANE_TITLE_W - barW[i] - titlePad, laneSize, measure, true)));
  // Høyden navnet trenger: linjene under hverandre, eller den lengste linjen når navnet står loddrett
  const titleNeed = titleLines.map((tl) => tl.length * laneLh);
  /** Loddrett navn: linjene side om side i feltet, så korte som lanen tillater. Lanen blir høy nok. */
  const rotateTitle = (i: number, room: number) => {
    titleLines[i] = rotatedLines(laneRaw[i], LANE_TITLE_W - barW[i] - titlePad, laneSize, measure, room, true);
    titleNeed[i] = widest(titleLines[i], laneSize, measure, true) + 1.5;
  };
  // Plasseringen uten egendefinert planområde, så lanene som ikke berøres av kantene slipper ny pakking
  const basePlace: { k: number[]; ys: number[] }[] = [];
  const contentH = lanes.map((lane, i) => {
    if (arrange?.lanes.has(lane.id)) {
      // Boksene inne i en overskriftsboks som flyttes, følger den og pakkes ikke for seg
      const kidIds = new Set([...arrange.groups.values()].flat().map((k) => k.id));
      const kids = lanePieces[i].filter((p) => kidIds.has(p.item.id));
      let work = lanePieces[i].filter((p) => !kidIds.has(p.item.id));
      // Overskriftsboksen sperrer da i hele sin høyde, som en vanlig boks
      for (const p of work) if (arrange.groups.has(p.item.id)) delete p.band;
      const found = arrange.mode === 'tight' ? tightestOrder(work) : null;
      if (found) work = found;
      arrange.out.set(lane.id, found && found.map((p) => p.item.id));
      if (arrange.mode !== 'tight') {
        // Trapp: i datorekkefølge, eller samlet per fag (i rekkefølgen i forklaringen) og så etter dato.
        // Plassene lagres som fast plass, så trappen blir stående.
        const tradeRank = new Map(tradeColors(file).map((c, k) => [c.name, k]));
        const byId = new Map(lane.boxes.map((b) => [b.id, b]));
        const rankOf = (p: Piece) => {
          const b = byId.get(p.item.id);
          const t = b ? boxTrade(b) : undefined;
          return t === undefined ? Infinity : (tradeRank.get(t) ?? Infinity - 1);
        };
        work.sort((a, b) => (arrange.mode === 'trade' ? rankOf(a) - rankOf(b) : 0) || a.sortX - b.sortX || b.sortW - a.sortW);
        const placed = packVariants(work.map((p) => ({ alts: p.alts ?? [p], lock: p.lock, band: p.band, foot: p.foot, bx: boxX(p) })), GAP, undefined, true);
        work.forEach((p, j) => {
          if (p.lock !== undefined) return;
          const top = Math.round((placed[j].y / lh) * 100) / 100;
          arrange.pins.set(p.item.id, top);
          for (const k of arrange.groups.get(p.item.id) ?? []) arrange.pins.set(k.id, Math.round((top + k.dy) * 100) / 100);
        });
      } else if (work.some((p) => arrange.groups.has(p.item.id))) {
        // Overskriftsbokser har alltid fast plass: der den havnet, og boksene inni like langt ned som før
        const placed = packVariants(work.map((p) => ({ alts: p.alts ?? [p], lock: p.lock, band: p.band, foot: p.foot })));
        work.forEach((p, j) => {
          const group = arrange.groups.get(p.item.id);
          if (!group) return;
          const top = Math.round((placed[j].y / lh) * 100) / 100;
          arrange.pins.set(p.item.id, top);
          for (const k of group) arrange.pins.set(k.id, Math.round((top + k.dy) * 100) / 100);
        });
      }
      lanePieces[i] = [...work, ...kids];
    }
    const pieces = lanePieces[i];
    const placed = packVariants(pieces.map((p) => ({ alts: p.alts ?? [p], lock: p.lock, band: p.band, foot: p.foot, bx: boxX(p) })));
    pieces.forEach((p, j) => {
      const v = (p.alts ?? [p])[placed[j].k];
      Object.assign(p, { item: v.item, fx0: v.fx0, fx1: v.fx1, h: v.h });
      // Overskriftsboks som ble høyere for å romme boksene inni
      const h = placed[j].h;
      if (h !== undefined && p.item.kind === 'box') {
        grow(p.item, h);
        p.h = h;
      }
    });
    // Kompakt: festede bokser beholder rekkefølgen, men tomrommet over dem tas bort.
    // Bokser plassert i Kompakt står der de er satt.
    let ys = placed.map((q) => q.y);
    if (compact && pieces.some((p) => p.lock !== undefined)) ys = closeGaps(pieces, ys, pieces.map((p) => !!p.stay));
    pieces.forEach((p, j) => setY(p.item, ys[j]));
    basePlace[i] = { k: placed.map((q) => q.k), ys };
    const inner = pieces.reduce((m, p, j) => Math.max(m, ys[j] + p.h), 0);
    if (rotated[i]) rotateTitle(i, Math.max(inner, lh * 1.5 - 2 * LANE_PAD, lanes[i].height && !compact ? lanes[i].height! * lh - 2 * LANE_PAD : 0) - 1.5);
    return Math.max(inner + 2 * LANE_PAD, titleNeed[i] + 2 * LANE_PAD, lh * 1.5);
  });
  // Teksten i en gruppebar må få plass i høyden: det som mangler, legges på den nederste lanen i gruppen
  const floor = lanes.map(() => 0);
  for (const r of runs) {
    const need = r.len + 2 * LANE_PAD + 1.5;
    let have = 0;
    for (let i = r.start; i < r.end; i++) have += contentH[i];
    if (have + contentH[r.end] < need) {
      floor[r.end] = need - have;
      contentH[r.end] = floor[r.end];
    }
  }
  // Lane med høyde valgt i appen: aldri lavere enn innholdet krever. Kompakt ser bort fra den.
  const minH = contentH.slice();
  lanes.forEach((l, i) => {
    if (l.height && !compact) contentH[i] = Math.max(minH[i], l.height * lh);
  });

  // ---- Legend ----
  // Endringer fra siste oppdatering som vises på arket
  const changeOf = file.plan.layout.showChanges ? (file.plan.layout.changes ?? {}) : {};
  const changeKinds = new Set(lanes.flatMap((l) => l.boxes.filter((b) => b.shown && !b.hidden && changeOf[b.id]).map((b) => changeOf[b.id].kind)));
  const usedTrades = new Set<string>();
  lanePieces.flat().forEach((p) => p.item.kind === 'box' && usedTrades.add((p.item as BoxItem & { trade?: string }).trade ?? ''));
  // Høylytt arbeid og nattarbeid kommer i forklaringen når en boks på arket har merket
  const usedMarks = new Set(lanePieces.flat().flatMap((p) => (p.item.kind === 'box' ? (p.item.marks?.kinds ?? []) : [])));
  // Som overskriften krymper ikke bunnteksten (legend og dato) når planen skaleres ned
  // for å få plass, ellers blir den uleselig på store planer
  // men har et tak, så forklaringen ikke tar mer plass enn den trenger når planen forstørres
  // Egen størrelse (legendScale) gjelder hele forklaringen og datoen, også taket
  const legendBase = Math.min(opts.textSizePt * PT_TO_MM * Math.max(scale, 1) * (ny ? 1 : 0.85), LEGEND_MAX_PT * PT_TO_MM);
  const legendSize = legendBase * clampScale(file.plan.layout.legendScale);
  // Nede til høyre: revisjonen (når den er slått på) og datoen
  const footerText = footerLine(file);
  // Ferier: sammenhengende fridager, bare de som er lange nok
  const workDays = Math.min(7, Math.max(1, Math.round(file.plan.calendar.workingDaysPerWeek || 5)));
  const spans = holidaySpans(file.holidays, minHolidayDays(file.plan.layout.minHolidayDays), workDays);
  const legendEntries: LegendEntry[] = [];
  let legendH = 0;
  if (opts.showLegend ?? file.plan.options.legend) {
    // Plass til datoen nede til høyre
    const lxMax = x1 - measure(footerText, legendSize, true) - 6;
    // Fremdrift som felt forklares, siden båndene ellers kan leses som vanlig skravering
    const lay = file.plan.layout;
    const pct = new Map(file.tasks.map((t) => [t.uid, t.percentComplete]));
    const anyDone = !!lay.showProgress && lay.progressStyle === 'fill' && file.lanes.some((l) => l.shown && !l.hidden && l.boxes.some((b) => b.shown && !b.hidden && !b.resolved?.isMilestone && (b.taskIds ?? []).some((id) => (pct.get(id) ?? 0) > 0)));
    const slips = lay.showBaseline && lay.baselineStyle === 'deviation' ? slipKinds(file) : { late: false, early: false };
    const symbolEntries: { name: string; symbol: 'holiday' | 'new' | 'moved' | 'progress' | 'baseLate' | 'baseEarly' | MarkKind; key: string }[] = [
      ...(anyDone ? [{ name: 'Ferdig', symbol: 'progress' as const, key: PROGRESS_KEY }] : []),
      // Avvik mot baseline forklares når det vises, så rødt og grønt ikke må gjettes
      ...(['late', 'early'] as const).filter((k) => slips[k]).map((k) => ({ name: BASELINE_LEGEND[k], symbol: k === 'late' ? ('baseLate' as const) : ('baseEarly' as const), key: BASELINE_KEYS[k] })),
      ...MARK_KINDS.filter((k) => usedMarks.has(k)).map((k) => ({ name: markName(k, file.plan.layout.customMark?.name), symbol: k, key: MARK_KEYS[k] })),
      // Ruter og flagg betyr ulike ting fra plan til plan, så de navngis ikke i legenden
      ...(ny && spans.length ? [{ name: 'Ferie', symbol: 'holiday' as const, key: FERIE_KEY }] : []),
      ...(['new', 'moved'] as const)
        .filter((k) => changeKinds.has(k))
        .map((k) => ({ name: k === 'new' ? 'Ny fra Project' : 'Ny dato fra Project', symbol: k, key: CHANGE_KEYS[k] })),
    ];
    // Oppføringer kan skjules eller få egen tekst i appen
    const items = file.plan.layout.legendItems ?? {};
    const tradeEntries = fileColors.filter((c) => usedTrades.has(c.name) && !items[c.name]?.hidden);
    const entries = [
      ...tradeEntries.map((c) => ({ c, symbol: undefined, trade: c.name as string | undefined, key: c.name })),
      ...symbolEntries.filter((e) => !items[e.key]?.hidden).map((e) => ({ c: { name: e.name, fill: '#FFFFFF', border: null, text: '#000000' } as TradeColor, symbol: e.symbol, trade: undefined, key: e.key })),
    ];
    const names = entries.map(({ c, key }) => items[key]?.text?.trim() || (ny && c.name === '(none)' ? 'Uten fag' : c.name));
    // Forklaringen skal helst stå på én rad. Først tettes mellomrommet, så krympes den
    // ned mot minste tekststørrelse. Får den fortsatt ikke plass, brytes den til flere rader.
    const room = lxMax - MARGIN;
    const widthAt = (size: number, gap: number) =>
      names.reduce((sum, n) => sum + size * SWATCH_W + 1.5 + measure(n, size) + gap, 0) - gap;
    let gap = 4;
    let size = legendSize;
    if (widthAt(size, gap) > room) gap = 3;
    if (widthAt(size, gap) > room) {
      // Aldri mindre enn teksten i selve planen eller minste tekststørrelse
      // Egen størrelse krymper ikke: da går forklaringen heller over flere rader
      const floor = file.plan.layout.legendScale !== undefined ? legendSize : Math.min(legendSize, Math.max(opts.minTextPt ?? DEFAULT_MIN_TEXT_PT, opts.textSizePt * scale) * PT_TO_MM);
      // Bredden er proporsjonal med størrelsen, bortsett fra de faste mellomrommene
      const fixed = widthAt(0, gap);
      const perSize = (widthAt(legendSize, gap) - fixed) / legendSize;
      size = Math.max(floor, (room - fixed) / perSize);
    }
    const sw = size * SWATCH_W;
    const sh = size * 1.1;
    const rowStep = size * 2;
    // Krympet forklaring står på samme grunnlinje som datoen
    const dy = (legendSize - size) * 1.1 * 0.8;
    let lx = MARGIN;
    let row = 0;
    for (const [i, { c, symbol, trade, key }] of entries.entries()) {
      const name = names[i];
      const w = sw + 1.5 + measure(name, size) + gap;
      if (lx + w - gap > lxMax && lx > MARGIN) {
        lx = MARGIN;
        row++;
      }
      legendEntries.push({
        x: lx,
        y: row * rowStep + dy,
        w: sw,
        h: sh,
        fill: c.fill ?? '#FFFFFF',
        border: ny ? derivedBorder(c.fill ?? '#FFFFFF') : c.border,
        textColor: c.text ?? '#000000',
        symbol,
        trade,
        key,
        label: { x: lx + sw + 1.5, y: row * rowStep + dy + sh * 0.8, lines: [name], size, color: '#000000', anchor: 'start' },
      });
      lx += w;
    }
    // Raden er aldri lavere enn datoen ved siden av
    if (legendEntries.length) legendH = Math.max((row + 1) * rowStep + dy, legendSize * 2) + 2;
  }
  if (!legendH) legendH = legendSize * 2 + 2; // datoen nede til høyre

  // ---- Utkikk: hele planen i miniatyr og de neste milepælene ----
  const la = opts.lookahead;
  const ovLabelSize = legendSize * 0.8;
  const ovUpH = la?.upcoming.length ? legendSize * 1.7 : 0;
  const ovStripH = la?.overview ? Math.min(12, Math.max(6, la.overview.lanes * 0.3)) : 0;
  // Uten miniatyr står bare milepælslinjen igjen
  const ovH = !la ? 0 : la.overview ? 2 + ovUpH + ovStripH + ovLabelSize * 1.5 : ovUpH ? 1 + ovUpH : 0;

  // ---- Høydebudsjett ----
  // Statuslappen står i en egen stripe over kalenderen, så den ikke dekker måneder eller uker
  const statusIn = (() => {
    const st = opts.status;
    if (!st?.style.label) return false;
    const d = parseIso(st.moment.day);
    return d >= axis.start && d < axis.end;
  })();
  // Datoen ved streken følger kalenderen øverst, eller har egen størrelse i punkter
  const statusStdPt = (calTop.size / PT_TO_MM) * STATUS_LABEL_RATIO;
  const statusSize = calendarPt(opts.status?.style.labelSize, statusStdPt) * PT_TO_MM;
  const statusH = statusIn ? statusSize * 1.35 + 0.6 : 0;
  const fixedBottom = (bottomCal ? calBot.h : 0) + ovH + legendH + BOTTOM_MARGIN;
  const natTop = TOP_MARGIN + headerH + statusH + calH;
  const natBottom = H - fixedBottom;
  // Egendefinert: kantene dratt i appen. Kalenderen står over det høyeste punktet på toppkanten,
  // og forklaringen står der den står, så det blir ledig plass mellom den og bunnkanten.
  const custom = opts.heightMode === 'custom';
  let edges: AreaEdges | null = null;
  if (custom) {
    const pa = file.plan.layout.planArea;
    const left = MARGIN;
    const top = edgeMm(pa?.top, W, H, left, x1, natTop, natTop, natBottom - MIN_AREA_H);
    const topLow = Math.max(...top.map((q) => q[1]));
    const bottom = edgeMm(pa?.bottom, W, H, left, x1, natBottom, Math.min(natBottom, topLow + MIN_AREA_H), natBottom);
    edges = { top, bottom, minTop: natTop, maxBottom: natBottom, left, right: x1 };
  }
  const plotTop = edges ? Math.min(...edges.top.map((q) => q[1])) : natTop;
  const avail = (edges ? Math.max(...edges.bottom.map((q) => q[1])) : natBottom) - plotTop;
  const natural = contentH.reduce((a, b) => a + b, 0);
  let overflow = natural > avail + 1e-6;
  // Ledig plass fordeles på lanene med automatisk høyde
  const autoCount = lanes.filter((l) => !l.height || compact).length;
  const even = opts.heightMode !== 'compact' && !overflow && autoCount ? (avail - natural) / autoCount : 0;
  let extras = lanes.map((l) => (!l.height || compact ? even : 0));
  /** Ny plassering for lanene som berøres av kantene (egendefinert planområde). */
  const areaPlace = new Map<number, { k: number[]; ys: number[] }>();
  if (edges && !overflow) {
    const E = edges;
    const titleX1 = x0;
    // Plasserer bokser og titler lane for lane ovenfra, med tillegg i høyden per lane
    const run = (add: number[], keep = false) => {
      let y = plotTop;
      let ok = true;
      for (let i = 0; i < lanes.length; i++) {
        const y0 = y;
        const top = y0 + LANE_PAD;
        const limit = (a: number, b: number): [number, number] => [Math.max(0, edgeRange(E.top, a, b, 'max') - top), edgeRange(E.bottom, a, b, 'min') - LANE_PAD - top];
        const pieces = lanePieces[i];
        const base0 = basePlace[i];
        // Holder plasseringen uten kanter, brukes den
        const fits = pieces.every((p, j) => {
          const v = (p.alts ?? [p])[base0.k[j]];
          const [lo, hi] = limit(v.fx0, v.fx1);
          return base0.ys[j] >= lo - 1e-6 && base0.ys[j] + v.h <= hi + 1e-6;
        });
        let pl = base0;
        if (!fits) {
          const packAt = (order: number[]) => {
            const r = packVariants(order.map((j) => ({ alts: pieces[j].alts ?? [pieces[j]], lock: pieces[j].lock, band: pieces[j].band, foot: pieces[j].foot, bx: boxX(pieces[j]) })), GAP, limit);
            const out = { k: new Array<number>(pieces.length), ys: new Array<number>(pieces.length), bad: false };
            order.forEach((j, n) => {
              out.k[j] = r[n].k;
              out.ys[j] = r[n].y;
              if (r[n].bad) out.bad = true;
            });
            return out;
          };
          const idx = pieces.map((_, j) => j);
          let r = packAt(idx);
          if (r.bad) {
            // Bokser som kantene stenger for, får plass først, så de andre pakkes rundt dem
            const free = Math.max(...E.bottom.map((q) => q[1])) - LANE_PAD - top;
            const tight = (j: number) => {
              const v = pieces[j].alts?.[0] ?? pieces[j];
              const [lo, hi] = limit(v.fx0, v.fx1);
              return lo > 1e-6 || hi < free - 1e-6;
            };
            const r2 = packAt([...idx.filter(tight), ...idx.filter((j) => !tight(j))]);
            if (!r2.bad) r = r2;
          }
          if (r.bad) ok = false;
          pl = r;
          if (keep) areaPlace.set(i, r);
        }
        const inner = pieces.reduce((m, p, j) => Math.max(m, pl.ys[j] + (p.alts ?? [p])[pl.k[j]].h), 0);
        // Lane-tittelen står i det synlige av lanen i tittelkolonnen
        const tTop = Math.max(0, edgeRange(E.top, E.left, titleX1, 'max') - y0);
        const need = Math.max(inner + 2 * LANE_PAD, tTop + titleNeed[i] + 2 * LANE_PAD, lh * 1.5, floor[i]);
        const h = Math.max(need, lanes[i].height ? lanes[i].height! * lh : 0) + add[i];
        if (y0 + tTop + titleNeed[i] + 2 * LANE_PAD > edgeRange(E.bottom, E.left, titleX1, 'min') + 1e-6) ok = false;
        contentHAt[i] = need;
        heightAt[i] = h;
        y += h;
      }
      if (y - plotTop > avail + 1e-6) ok = false;
      return { ok, used: y - plotTop };
    };
    const contentHAt: number[] = new Array(lanes.length).fill(0);
    const heightAt: number[] = new Array(lanes.length).fill(0);
    const zero = lanes.map(() => 0);
    if (!run(zero).ok) overflow = true;
    else {
      // Ledig plass fylles så jevnt som mulig: alle lanene får like mye mer, til en lane til ikke tåler mer
      // (en boks ville havnet utenfor kanten). Da får bare lanene under den resten, osv.
      // Den nederste lanen tåler alltid mer, for den flytter ingen andre.
      const add = zero.slice();
      let cand = lanes.map((_, i) => i).filter((i) => !lanes[i].height);
      if (!cand.length) cand = [lanes.length - 1];
      for (let round = 0; round < lanes.length + 1 && cand.length; round++) {
        const rest = avail - run(add).used;
        if (rest < 0.05) break;
        const withD = (d: number) => add.map((a, i) => (cand.includes(i) ? a + d : a));
        let lo = 0;
        let hi = rest / cand.length;
        if (run(withD(hi)).ok) lo = hi;
        else
          for (let it = 0; it < 14; it++) {
            const mid = (lo + hi) / 2;
            if (run(withD(mid)).ok) lo = mid;
            else hi = mid;
          }
        for (const i of cand) add[i] += lo;
        if (avail - run(add).used < 0.05) break;
        // Lanen lengst ned som ikke tåler mer: lanene over den tåler heller ikke mer
        const eps = Math.max(0.05, (rest / cand.length) * 0.01);
        let block = -1;
        for (let n = cand.length - 1; n >= 0; n--) {
          const t = add.slice();
          t[cand[n]] += eps;
          if (!run(t).ok) {
            block = cand[n];
            break;
          }
        }
        if (block === -1) break;
        cand = cand.filter((i) => i > block);
      }
      // Det som er igjen, går til den nederste lanen med automatisk høyde. Den flytter ingen andre.
      const last = lanes.map((_, i) => i).filter((i) => !lanes[i].height).pop();
      const left = avail - run(add).used;
      if (last !== undefined && left > 1e-6) add[last] += left;
      run(add, true);
      // Lanene får høydene fra kjøringen: innhold med kantene, pluss tillegget
      for (let i = 0; i < lanes.length; i++) contentH[i] = contentHAt[i];
      extras = add;
      for (let i = 0; i < lanes.length; i++) minH[i] = contentHAt[i];
      lanes.forEach((l, i) => {
        if (l.height) contentH[i] = Math.max(contentHAt[i], l.height * lh);
      });
    }
  }

  const laneLayouts: LaneLayout[] = [];
  let y = plotTop;
  const items: Item[] = [];
  lanes.forEach((lane, i) => {
    const fixed = !!lane.height && !compact;
    const h = contentH[i] + extras[i];
    const y0 = y;
    const moved = areaPlace.get(i);
    if (moved)
      lanePieces[i].forEach((p, j) => {
        const v = (p.alts ?? [p])[moved.k[j]];
        Object.assign(p, { item: v.item, fx0: v.fx0, fx1: v.fx1, h: v.h });
        setY(p.item, moved.ys[j]);
      });
    lanePieces[i].forEach((p) => {
      offsetY(p.item, y0 + LANE_PAD);
      items.push(p.item);
    });
    const tl = titleLines[i];
    // Egendefinert: tittelen midt i den synlige delen av lanen i tittelkolonnen
    const tTop = edges ? Math.max(y0, edgeRange(edges.top, edges.left, x0, 'max')) : y0;
    const tBot = edges ? Math.max(tTop, Math.min(y0 + h, edgeRange(edges.bottom, edges.left, x0, 'min'))) : y0 + h;
    laneLayouts.push({
      id: lane.id,
      y0,
      y1: y0 + h,
      fill: lane.fill,
      top: y0 + LANE_PAD,
      minH: minH[i],
      manual: fixed,
      titleX0: laneTitleX + barW[i],
      title: {
        x: laneTitleX + barW[i] + (LANE_TITLE_W - barW[i]) / 2,
        y: rotated[i] ? (tTop + tBot) / 2 : (tTop + tBot) / 2 - ((tl.length - 1) * laneLh) / 2 + laneSize * 0.35,
        lines: tl,
        size: laneSize,
        color: lane.whiteText ? '#FFFFFF' : '#000000',
        anchor: 'middle',
        bold: true,
        ...(rotated[i] ? { rotate: -90 as const } : {}),
      },
    });
    y += h;
  });
  // Gruppebarene: rotert tekst midt i den synlige delen, lest nedenfra og opp
  const laneGroups: LaneGroupLayout[] = runs.map((r) => {
    const gy0 = laneLayouts[r.start].y0;
    const gy1 = laneLayouts[r.end].y1;
    const tTop = edges ? Math.max(gy0, edgeRange(edges.top, edges.left, laneTitleX + r.w, 'max')) : gy0;
    const tBot = edges ? Math.max(tTop, Math.min(gy1, edgeRange(edges.bottom, edges.left, laneTitleX + r.w, 'min'))) : gy1;
    return {
      id: r.group.id,
      autoW: r.autoW,
      chosen: !!r.group.barWidth,
      x0: laneTitleX,
      x1: laneTitleX + r.w,
      y0: gy0,
      y1: gy1,
      fill: r.group.fill,
      title: { x: laneTitleX + r.w / 2, y: (tTop + tBot) / 2, lines: r.lines, size: laneSize, color: autoTextColor(r.group.fill), anchor: 'middle', bold: true, rotate: -90 },
    };
  });
  // Multi Lane-bokser går ned til bunnen av lanen de er satt til. Er den lanen skjult eller ligger
  // over boksen, brukes den nærmeste synlige lanen før den (minst boksens egen).
  const fileIndex = new Map(file.lanes.map((l, k) => [l.id, k]));
  /**
   * Multi Lane-boks fra lane i til j: teksten flyttes ned etter plasseringen, i hele boksen eller
   * i lanen som er valgt for teksten. Er lanen for lav for teksten, går den så langt ned som trengs.
   */
  const placeSpanText = (it: BoxItem, box: Box, textH: number, i: number, j: number) => {
    let r0 = 0;
    let r1 = it.h;
    const k = box.textLane ? lanes.findIndex((l, n) => n >= i && n <= j && l.id === box.textLane) : -1;
    if (k >= 0) {
      r0 = Math.min(Math.max(0, laneLayouts[k].top - it.y), Math.max(0, it.h - textH));
      r1 = Math.min(it.h, Math.max(r0 + textH, laneLayouts[k].y1 - LANE_PAD - it.y));
      it.textRange = [r0, r1];
    }
    const d = r0 + Math.max(0, r1 - r0 - textH) * posOf(box).y;
    if (it.text) it.text.y += d;
    if (it.callout) placeCallout(it.callout, it.y, it.minH ?? textH, r0, r1, posOf(box).y);
  };
  lanes.forEach((lane, i) => {
    for (const p of lanePieces[i]) {
      if (p.item.kind !== 'box' || !p.item.span) continue;
      const box = lane.boxes.find((b) => b.id === p.item.id);
      const want = fileIndex.get(box?.spanTo ?? '') ?? -1;
      let j = i;
      while (j + 1 < lanes.length && (fileIndex.get(lanes[j + 1].id) ?? Infinity) <= want) j++;
      // Egen bunn inne i lanen gjelder bare når boksen faktisk går til den lanen, og aldri under lanens bunn
      // Kompakt har egen bunn, ellers samme som «Fyll hele arket». Lanen blir aldri høyere av den.
      const ownEnd = compact ? (box?.compactSpanEnd ?? box?.spanEnd) : box?.spanEnd;
      const end = lanes[j].id === box?.spanTo && ownEnd !== undefined ? laneLayouts[j].top + ownEnd * lh : Infinity;
      // Egendefinert planområde: aldri lenger ned enn bunnkantens laveste punkt under boksen. Skrå kanter klippes ved tegning.
      const edgeBottom = edges ? edgeRange(edges.bottom, p.item.x0, p.item.x1, 'max') - LANE_PAD : Infinity;
      const bottom = Math.min(end, laneLayouts[j].y1 - LANE_PAD, edgeBottom);
      const textH = p.item.h;
      p.item.h = Math.max(p.item.h, bottom - p.item.y);
      if (box && (p.item.text || p.item.callout)) placeSpanText(p.item, box, Math.max(textH, p.item.callout?.box.h ?? 0), i, j);
    }
  });
  // Bakgrunnsbokser først, den største bakerst, og «Tegn fremst» over alt
  const front = new Set(lanes.flatMap((l) => l.boxes.filter((b) => b.front).map((b) => b.id)));
  for (const it of items) if (it.kind === 'box' && front.has(it.id)) it.front = true;
  items.splice(0, items.length, ...drawOrder(items));
  const plotBottom = y;

  // ---- Kalenderrader ----
  const calendarTop = calendarRows(axis, plotTop - calH, calTop.rowH, calTop.monthRowH, calTop.size, measure, false, calTop.rotateMonths, ny, calTop.weekFit);
  const calendarBottom = bottomCal ? calendarRows(axis, plotBottom, calBot.rowH, calBot.monthRowH, calBot.size, measure, true, calBot.rotateMonths, ny, calBot.weekFit) : [];
  // Egendefinert: forklaringen står fast nederst, så det blir ledig plass når bunnkanten dras opp
  const ovTop = (edges ? Math.max(plotBottom, natBottom) : plotBottom) + (bottomCal ? calBot.h : 0) + 2;
  let overview: Overview | null = null;
  const upcoming: TextBlock | null = la?.upcoming.length ? { x: x0, y: ovTop + legendSize, lines: [`Neste milepæler: ${la.upcoming.join('  ·  ')}`], size: legendSize, color: '#000000', anchor: 'start' } : null;
  if (la?.overview) {
    const o = la.overview;
    const span = Math.max(1, o.end - o.start);
    const xOf = (t: number) => x0 + ((Math.min(Math.max(t, o.start), o.end) - o.start) / span) * (x1 - x0);
    const sy0 = ovTop + ovUpH;
    const slot = ovStripH / Math.max(1, o.lanes);
    const months: number[] = [];
    const years: Overview['years'] = [];
    for (let y = new Date(o.start).getUTCFullYear(), m = new Date(o.start).getUTCMonth() + 1; ; m++) {
      if (m === 12) (m = 0), y++;
      const t = Date.UTC(y, m, 1);
      if (t >= o.end) break;
      months.push(xOf(t));
      if (m === 0) years.push({ x: xOf(t), label: { x: xOf(t) + 0.6, y: sy0 + ovStripH + ovLabelSize * 1.1, lines: [String(y)], size: ovLabelSize, color: '#595959', anchor: 'start' } });
    }
    const firstYear = String(new Date(o.start).getUTCFullYear());
    years.unshift({ x: x0, label: { x: x0 + 0.6, y: sy0 + ovStripH + ovLabelSize * 1.1, lines: [firstYear], size: ovLabelSize, color: '#595959', anchor: 'start' } });
    overview = {
      x0,
      x1,
      y0: sy0,
      y1: sy0 + ovStripH,
      bars: o.bars.map((b) => {
        const c = colors.get(b.trade) ?? noneColor;
        const bx0 = xOf(b.start);
        return { x0: bx0, x1: Math.max(bx0 + 0.25, xOf(b.end)), y: sy0 + b.lane * slot + slot * 0.1, h: Math.max(0.12, slot * 0.8), fill: b.fill ?? c.fill ?? '#BFBFBF' };
      }),
      window: { x0: xOf(o.winStart), x1: Math.max(xOf(o.winStart) + 0.6, xOf(o.winEnd)) },
      months,
      years,
      label: { x: laneTitleX + LANE_TITLE_W / 2, y: sy0 + ovStripH / 2 + ovLabelSize * 0.35, lines: ['Hele planen'], size: ovLabelSize, color: '#595959', anchor: 'middle' },
      upcoming,
    };
  }
  // Forklaringen står rett under miniatyren
  const legendTop = ovTop + (ovH ? ovH - 1 : 0);
  const legend = legendEntries.map((e) => ({
    ...e,
    y: e.y + legendTop,
    label: { ...e.label, y: e.label.y + legendTop },
  }));
  const legendSizeMm = legendSize;
  const subtitle: TextBlock = {
    x: x1,
    y: legendTop + legendSizeMm * 1.1 * 0.8,
    lines: [footerText],
    size: legendSizeMm,
    color: '#000000',
    anchor: 'end',
    bold: true,
  };

  // ---- Rutenett og ferier ----
  const grid = axis.columns.slice(1).map((c, i) => ({
    x: c.x0,
    // Kraftig strek ved årsskifte. I ukesvisning får månedsskiftene en tynn strek.
    strong: ny ? c.year !== axis.columns[i].year : c.monthYear !== axis.columns[i].monthYear,
    month: axis.mode === 'week' && c.monthLabel !== axis.columns[i].monthLabel,
  }));
  const bands: Band[] = monthBands(axis, ny, laneLayouts.map((ln, i) => ({ ...ln, tint: lanes[i].tintBackground ? laneTint(ln.fill, ny, tintStrengthOf(lanes[i])) : null })));
  const holidays = spans
    .filter((h) => h.e >= axis.start && h.s < axis.end)
    .map((h) => {
      let s = Math.max(h.s, axis.start);
      // I ukesvisning har helgen ingen bredde: start på første arbeidsdag, ellers begynner skraveringen fredag
      if (axis.mode === 'week') while (s < h.e && weekday(s) >= workDays) s = addDays(s, 1);
      return { x0: axis.xStart(s), x1: axis.xEnd(Math.min(h.e, addDays(axis.end, -1))) };
    });

  // Milepæler med bilde som symbol: symbolet tegnes ikke, bildet står der i stedet
  const symbolImages = new Set((file.plan.layout.images ?? []).flatMap((im) => (im.milestone ? [im.milestone.id] : [])));
  for (const it of items) if (it.kind === 'milestone' && symbolImages.has(it.id)) it.imageSymbol = true;
  const milestoneAt = (id: string) => {
    const it = items.find((i) => i.id === id);
    return it?.kind === 'milestone' ? { x: it.x, y: it.y } : null;
  };
  const xOfDate = (iso: string) => {
    const t = parseIso(iso);
    if (!(t >= axis.start && t < axis.end)) return null;
    return (axis.xStart(t) + axis.xEnd(t)) / 2;
  };
  // Linje 1 velger høydene først; de neste legger seg ved siden av der de deler bokser
  const taken = new Map<string, number[]>();
  const criticals = CRITICAL_NUMBERS.map((n) => criticalLine(items, new Set(lanes.flatMap((l) => l.boxes.filter((b) => inLine(b, n)).map((b) => b.id))), styleOf(file.plan.layout, n), n, taken)).filter((c): c is CriticalLine => !!c);
  const linePts = (n: number) => criticals.find((c) => c.n === n)?.points ?? null;
  // Lys innerkant bare i ny stil; Excel-utskriften hadde den ikke
  const boxItems = items.filter((i): i is BoxItem & { trade?: string } => i.kind === 'box');
  const innerEdgeAuto = ny ? [...autoInnerEdgeTrades(boxItems)] : [];
  const innerEdgeTrades = ny ? [...markInnerEdges(boxItems, file.plan.layout.innerEdge)] : [];
  const images = (file.plan.layout.images ?? []).map((im) => placeImage(im, W, H, { xOfDate, milestoneAt, laneSpan: (id) => laneSpanOf(id, laneLayouts, file.lanes) })).filter((p): p is PlacedImage => !!p);
  // Skravering til slutt, når boksene og teksten står der de skal
  const boxById = new Map(file.lanes.flatMap((l) => l.boxes.map((b) => [b.id, b] as const)));
  for (const it of boxItems) {
    const b = boxById.get(it.id);
    const h = b && boxHatch(b, it, ny, measure);
    if (h) it.hatch = h;
  }
  // Fremdrift som felt i boksen, i tillegg til stripen nederst
  const progress = progressMarks(items, file, axis);
  if (file.plan.layout.progressStyle === 'fill') {
    const byId = new Map(boxItems.map((i) => [i.id, i]));
    for (const m of progress) {
      const it = byId.get(m.id);
      const pf = it && m.done !== null && boxProgressFill(it, m.done, m.xDone, ny, measure);
      if (pf) it.progressFill = pf;
      if (m.done !== null) m.asFill = true;
    }
  }
  return {
    width: W,
    height: H,
    margin: MARGIN,
    textScale: scale,
    textSizePt: opts.textSizePt * scale,
    title,
    headerRight,
    headerRightBasePt: rightBase / PT_TO_MM,
    legendBasePt: legendBase / PT_TO_MM,
    calendarBasePt: calStdPt,
    calendarPt: calTop.size / PT_TO_MM,
    statusLabelBasePt: statusStdPt,
    statusLabelPt: statusSize / PT_TO_MM,
    calendarBottomPt: calBot.size / PT_TO_MM,
    headerBottom: TOP_MARGIN + headerH,
    subtitle,
    plot: { x0, x1, y0: plotTop, y1: plotBottom },
    area: edges ? { ...edges, polygon: areaPolygon(edges) } : null,
    laneTitleX,
    laneCol,
    calendarMode: axis.mode,
    calendarTop,
    calendarBottom,
    lanes: laneLayouts,
    laneGroups,
    grid,
    bands,
    holidays,
    items,
    innerEdgeTrades,
    innerEdgeAuto,
    legend,
    overflow,
    belowMin: false,
    compact,
    style: ny ? 'ny' : 'excel',
    logo,
    changes: changeMarks(items, changeOf, axis),
    todayX: opts.today ? xOfDate(opts.today) : null,
    progress,
    baselineStyle: file.plan.layout.baselineStyle ?? 'thin',
    images,
    arrows: placeArrows(file.plan.layout.images ?? [], images, W, H, (id) => {
      const it = items.find((i) => i.id === id);
      return it ? itemRect(it) : null;
    }, linePts),
    xOfDate,
    criticals,
    unit: lh,
    overview,
    upcoming: overview ? null : upcoming,
    status: statusMark(file, items, opts.status, axis, plotTop - calH, plotTop, plotBottom, statusSize, calStdPt * FRONT_LABEL_RATIO * PT_TO_MM, measure),
    customMark: file.plan.layout.customMark?.image ?? null,
    dateAt(x: number) {
      let best = axis.start;
      for (let t = axis.start; t < axis.end; t = addDays(t, 1)) {
        if (axis.xStart(t) <= x + 1e-9) best = t;
        else break;
      }
      return toIso(best);
    },
  };
}

function setY(item: Item, y: number) {
  if (item.kind === 'box') {
    const dy = y - item.y;
    item.y = y;
    if (item.text) item.text.y += dy;
    if (item.callout) {
      item.callout.box.y += dy;
      item.callout.text.y += dy;
      for (let k = 1; k < item.callout.leader.length; k += 2) item.callout.leader[k] += dy;
    }
  } else {
    const top = Math.min(item.y - item.size / 2, item.labelBox.y);
    const dy = y - top;
    item.y += dy;
    item.labelBox.y += dy;
    item.label.y += dy;
  }
}

/** Gjør boksen høyere, med teksten midt i. Callouten midtstilles mot boksen når den får plass
    innenfor boksens høyde, ellers flukter den med toppen, så den stikker minst mulig ut under. */
function grow(it: BoxItem, target: number) {
  const d = it.textAt !== undefined ? (target - it.h) * it.textAt : it.header ? 0 : (target - it.h) / 2;
  const scale = target / it.h;
  it.h = target;
  if (it.text) it.text.y += d;
  // Callouten står etter plasseringen (midt i uten valg), og streken går ut i samme forhold til boksens høyde som før
  if (it.callout) placeCallout(it.callout, it.y, target / scale, 0, target, it.textAt ?? 0.5, scale);
}

/** Deler linjene i biter med egen farge eller understreking der teksten har det. Datoene i boksen og ved milepælen får ingen. */
function paintText(item: Item, box: Box) {
  const paint = (t: TextBlock | null | undefined, from: number, to?: number) => {
    if (!t) return;
    const runs = styleLines(box.text, box.textColors, box.underlines, t.lines.slice(from, to));
    if (runs) t.runs = [...new Array<undefined>(from).fill(undefined), ...runs];
  };
  if (item.kind === 'box') {
    paint(item.text, 0, item.text?.sub?.from);
    paint(item.callout?.text, 0, item.callout?.text.sub?.from);
  } else {
    const showDate = { ...(box.milestone ?? { showDate: true }), ...box.milestoneStyle }.showDate;
    paint(item.label, showDate ? 1 : 0, undefined);
  }
}

const offsetY = (item: Item, dy: number) => setY(item, (item.kind === 'box' ? item.y : Math.min(item.y - item.size / 2, item.labelBox.y)) + dy);

function buildPieces(
  lane: Lane,
  file: PlanFile,
  axis: TimeAxis,
  base: number,
  lh: number,
  measure: Measure,
  colors: Map<string, TradeColor>,
  noneColor: TradeColor,
  ny = false,
  compact = false,
): Piece[] {
  const pieces: Piece[] = [];
  // Bredden er i cm på arket
  const calloutMax = Math.max(10, file.plan.layout.calloutMaxWidthCm * 10);

  for (const box of lane.boxes) {
    if (!box.shown || box.hidden || !box.resolved || !inCalendar(box.resolved, file)) continue;
    const r = box.resolved;
    const { lines: rawLines, forcedCallout } = parseBoxText(box.text);
    const s = parseIso(r.start);
    const f = parseIso(r.finish);

    if (r.isMilestone) {
      pieces.push(milestonePiece(box, rawLines, r.finish, axis.xEnd(f), base, lh, measure, calloutMax, axis.x1, axis.x0));
      continue;
    }

    // Tekststørrelse valgt for boksen, i forhold til planens tekst. Høyder og plass i lanen
    // regnes fortsatt i planens tekstlinjer (lh), så de ikke endres når teksten i boksen gjør det.
    const bs = base * clampScale(box.textScale, MAX_BOX_TEXT_SCALE);
    const blh = bs * LINE_HEIGHT;
    const trade = boxTrade(box) ?? r.trade;
    const c = colors.get(trade) ?? noneColor;
    // Farge valgt i appen går foran fagets farge
    const fill = box.fill ?? c.fill ?? '#FFFFFF';
    // Gjennomsiktig boks bak de andre: teksten og datoen velges etter fargen slik den ser ut på arket
    const see = transparencyOf(box);
    const bg = seenFill(fill, see);
    // Ny stil, egen farge eller gjennomsiktig: svart eller hvit tekst etter kontrast. Kant i mørkere utgave av fyllet.
    const textColor = box.textColor ?? (ny || box.fill || see ? autoTextColor(bg) : (c.text ?? '#000000'));
    // Datoraden under teksten: litt mindre og dempet. En boks uten tekst viser bare datoen.
    const dt = boxDateText(box, file);
    const ds = bs * DATE_SCALE;
    const nameLines = dt && rawLines.every((l) => !l.trim()) ? [] : rawLines;
    const sub = (from: number, color: string, bg: string): { sub?: DateSub } => (dt ? { sub: { from, size: ds, color: dateColor(color, bg) } } : {});
    /** Grunnlinjen til første rad: datoraden er mindre når den står alene. */
    const firstBase = (nameN: number) => PAD_Y + (nameN ? bs : ds) * 0.85;
    const bx0 = axis.xStart(Math.max(s, axis.start));
    const bx1 = Math.max(bx0 + 0.6, axis.xEnd(Math.min(f, addDays(axis.end, -1))));
    const w = bx1 - bx0;
    const item: BoxItem & { trade: string } = {
      kind: 'box',
      id: box.id,
      trade,
      x0: bx0,
      x1: bx1,
      y: 0,
      h: 0,
      fill,
      border: ny || box.fill ? derivedBorder(fill) : c.border,
      text: null,
      callout: null,
      arrowLeft: s < axis.start,
      arrowRight: f >= axis.end,
      ...(see ? { fillOpacity: 1 - see / 100 } : {}),
    };

    // Brukerens valg går foran forslaget. "*" først i teksten (fra Excel) betyr callout.
    const choice = box.callout ?? 'auto';
    // Overskriftsboks: teksten står alltid øverst i boksen, aldri i callout.
    // Multi Lane-boks: callout bare når den er valgt (På), så eldre planer tegnes som før.
    const span = box.spanTo !== undefined;
    let useCallout = !box.header && (choice === 'on' || (choice === 'auto' && forcedCallout && !span));
    const neverCallout = choice === 'off' || !!box.header || (span && choice !== 'on');
    let lines: string[] = [];
    // Høylytt arbeid og nattarbeid: ikonene står på høyre kant, så teksten får litt mindre bredde,
    // og boksen blir aldri lavere enn ikonene. Ikonene står under hverandre, eller på rad når det sparer høyde.
    const kinds = boxMarks(box, !!file.plan.layout.customMark);
    const oneLine = Math.max(blh, lh) + 2 * PAD_Y;
    // Ikonene følger planens tekst (ikke boksens egen størrelse), så de er like store i hele planen
    const mk: BoxMarks | null = kinds.length ? { kinds, size: markSize(lh) * markScaleOf(file.plan.layout.markScale), row: false } : null;
    const rowMk: BoxMarks | null = mk && kinds.length > 1 ? { ...mk, row: true } : null;
    if (mk) Object.assign(item, { marks: mk, lineBoxH: oneLine });
    const inset = () => (item.marks ? marksInset(item.marks) : 0);
    const marksH = () => (item.marks ? marksHeight(item.marks, oneLine) : 0);
    if (!useCallout && box.rotation !== 0) {
      // Rotert tekst brytes i så mange linjer som får plass i bredden, så boksen ikke blir høyere enn nødvendig
      // Høyde valgt i appen gir plass til lengre linjer: dra boksen høyere for færre linjer, til slutt én
      const tw = w - inset();
      // Datoraden står ved siden av teksten, så teksten får litt mindre plass i bredden
      lines = rotatedLines(nameLines, tw - 2 * PAD_X - (dt ? ds * LINE_HEIGHT : 0), bs, measure, box.height ? box.height * lh - 2 * PAD_Y - 1 : 0);
      item.h = Math.max(Math.max(widest(lines, bs, measure), dt ? measure(dt, ds) : 0) + 2 * PAD_Y + 1, marksH());
      // Linjene står side om side, så tekstblokken er like bred som linjene er høye til sammen
      const pos = posOf(box);
      const bw = linesHeight(lines.length + (dt ? 1 : 0), bs, dt ? 1 : 0, ds);
      item.textAt = pos.y;
      item.tsize = { w: bw + 2 * PAD_X, h: item.h, inset: inset() };
      item.text = { x: placedRotated(pos.x, bx0, tw, PAD_X, bw), y: item.h / 2, lines: dt ? [...lines, dt] : lines, size: bs, color: textColor, anchor: 'middle', rotate: box.rotation, ...sub(lines.length, textColor, bg) };
      pieces.push({ item, fx0: bx0, fx1: bx1, h: item.h, sortX: bx0, sortW: w });
      continue;
    }
    // Fet skrift kan velges for overskrifts- og Multi Lane-bokser
    const bold = !!box.bold && (!!box.header || box.spanTo !== undefined);
    if (!useCallout) {
      // Callout bare når teksten faktisk ikke får plass, ikke ut fra en fast bredde,
      // så like bokser med samme tekst behandles likt
      const longestWord = Math.max(...nameLines.flatMap((l) => l.split(/\s+/)).map((wd) => measure(wd, bs)), dt ? dateMinWidth(dt, ds, measure) : 0);
      const words = new Set(nameLines.join(' ').split(/\s+/));
      /** Teksten brutt for bredden som er igjen ved siden av ikonene, eller null når den ikke får plass. */
      const fit = (m: BoxMarks | null) => {
        const inner = Math.max(w - 2 * PAD_X - (m ? marksInset(m) : 0), 0.5);
        if (inner < longestWord) return null;
        const ls = wrapLines(nameLines, inner, bs, measure, bold);
        const dr = dt ? dateRows(dt, inner, ds, measure) : [];
        const textH = linesHeight(ls.length + dr.length, bs, dr.length, ds) + 2 * PAD_Y;
        // Et ord som må deles for å få plass, gir callout
        const broke = ls.some((l) => l.split(/\s+/).some((wd) => wd && !words.has(wd)));
        return { ls, dr, textH, h: Math.max(textH, m ? marksHeight(m, oneLine) : 0), broke, m };
      };
      let best = fit(mk);
      // To ikoner på rad når boksen da blir lavere og teksten fortsatt får plass
      const asRow = rowMk && best && best.h > best.textH + 1e-6 ? fit(rowMk) : null;
      if (asRow && !asRow.broke && asRow.h < best!.h - 1e-6) best = asRow;
      if (!best && !neverCallout) useCallout = true;
      else {
        if (!best) {
          const inner = Math.max(w - 2 * PAD_X - inset(), 0.5);
          best = { ls: wrapLines(nameLines, inner, bs, measure, bold), dr: dt ? dateRows(dt, inner, ds, measure) : [], textH: 0, h: 0, broke: true, m: mk };
        }
        lines = [...best.ls, ...best.dr];
        const h = linesHeight(lines.length, bs, best.dr.length, ds) + 2 * PAD_Y;
        // Callout når boksen er smal i forhold til teksten, eller et ord må deles for å få plass
        if ((w / h < 0.25 || best.broke) && !neverCallout) useCallout = true;
        else {
          if (best.m) item.marks = best.m;
          item.h = Math.max(h, marksH());
          const tw = w - inset();
          const pos = posOf(box);
          const bw = Math.max(widest(best.ls, bs, measure, bold), widest(best.dr, ds, measure));
          item.textAt = pos.y;
          item.tsize = { w: bw + 2 * PAD_X, h, inset: inset() };
          item.text = { ...placedText(pos.x, bx0, tw, PAD_X, bw), y: firstBase(best.ls.length), lines, size: bs, color: textColor, ...(bold ? { bold } : {}), ...sub(best.ls.length, textColor, bg) };
        }
      }
    }

    if (useCallout) {
      // Teksten står utenfor, så ikonene står på rad når boksen er bred nok til det
      if (rowMk && marksInset(rowMk) + 2 * PAD_X <= w) item.marks = rowMk;
      else if (mk) item.marks = mk;
      item.h = Math.max(blh + 2 * PAD_Y, marksH());
      // Høyden langs boksen der callouten og streken fra boksen står, som teksten inne i boksen
      item.textAt = posOf(box).y;
      const make = (side: 'right' | 'left', maxW: number): Variant => {
        const cl = wrapLines(nameLines, maxW, bs, measure);
        const cd = dt ? dateRows(dt, maxW, ds, measure) : [];
        const cw = Math.max(widest(cl, bs, measure), widest(cd, ds, measure)) + 2 * PAD_X;
        const ch = linesHeight(cl.length + cd.length, bs, cd.length, ds) + 2 * PAD_Y;
        // Ikonene stikker ut på høyre side, så callouten der står litt lenger ut
        const out = item.marks ? item.marks.size * MARK_OUT : 0;
        const cx = side === 'right' ? bx1 + 2 + out : bx0 - 2 - cw;
        const it: BoxItem & { trade: string } = { ...item, callout: null };
        it.callout = {
          box: { x: cx, y: 0, w: cw, h: ch },
          text: { x: cx + PAD_X, y: firstBase(cl.length), lines: [...cl, ...cd], size: bs, color: '#000000', anchor: 'start', ...sub(cl.length, '#000000', '#FFFFFF') },
          leader: ny
            ? side === 'right'
              ? [bx1 + out, item.h / 2, cx, item.h / 2]
              : [bx0, item.h / 2, cx + cw, item.h / 2]
            : calloutLeader(bx0, bx1, item.h, side === 'right' ? cx : cx + cw, side),
        };
        return { item: it, fx0: Math.min(bx0, cx), fx1: Math.max(bx1, cx + cw), h: Math.max(item.h, ch) };
      };
      // Varianter: høyre eller venstre, vanlig bredde eller på én linje (inntil dobbel bredde).
      // Har boksen egen bredde, brukes bare den.
      const ownMax = box.calloutWidthCm ? Math.max(10, box.calloutWidthCm * 10) : null;
      const maxBase = ownMax ?? calloutMax;
      const alts: Variant[] = [];
      const sides = box.calloutSide === 'left' ? (['left'] as const) : box.calloutSide === 'right' ? (['right'] as const) : (['right', 'left'] as const);
      for (const side of sides)
        for (const maxW of ownMax ? [ownMax] : [calloutMax, calloutMax * 2]) {
          const v = make(side, maxW);
          if (v.fx0 < axis.x0 - 1e-6 || v.fx1 > axis.x1 + 1e-6) continue;
          if (maxW > maxBase && alts.some((a) => a.h <= v.h + 1e-6 && a.fx1 - a.fx0 <= v.fx1 - v.fx0 + 1e-6)) continue;
          alts.push(v);
        }
      if (!alts.length) alts.push(make(sides.length === 1 ? sides[0] : bx1 + 2 + maxBase <= axis.x1 ? 'right' : 'left', maxBase));
      pieces.push({ ...alts[0], alts, sortX: bx0, sortW: w });
    } else {
      pieces.push({ item, fx0: bx0, fx1: bx1, h: item.h, sortX: bx0, sortW: w });
    }
  }

  // Høyde og plass valgt i appen
  const byId = new Map(lane.boxes.map((b) => [b.id, b]));
  // Egen farge og understreking på deler av teksten, når linjene er brutt for hver variant
  for (const p of pieces) {
    const box = byId.get(p.item.id);
    if (box && (hasTextColors(box.textColors) || hasUnderlines(box.underlines))) for (const v of p.alts ?? [p]) paintText(v.item, box);
  }
  for (const p of pieces) {
    const box = byId.get(p.item.id);
    if (!box) continue;
    const top = compact ? (box.compactTop ?? box.top) : box.top;
    if (top !== undefined) p.lock = top * lh;
    if (compact && box.compactTop !== undefined) p.stay = true;
    if (p.item.kind !== 'box') continue;
    if (box.spanTo !== undefined) {
      // Multi Lane-boks: bare tekstfeltet (eller callouten) øverst tar plass i lanen. Høyden settes når lanene er lagt ut.
      const low = posOf(box).y > 0 || !!box.textLane;
      for (const v of p.alts ?? [p]) {
        const it = v.item as BoxItem;
        Object.assign(it, { header: true, span: true, minH: it.h });
        // Teksten lenger ned: da holdes bare kanten øverst av, og teksten flyttes når høyden er kjent
        if (low) Object.assign(v, { h: PAD_Y * 2, fx0: it.x0, fx1: it.x1 });
      }
      if (p.alts) Object.assign(p, { item: p.alts[0].item, h: p.alts[0].h, fx0: p.alts[0].fx0, fx1: p.alts[0].fx1 });
      continue;
    }
    if (box.header) {
      (p.item as BoxItem).header = true;
      // Uten tekst stenger bare kanten øverst. Teksten nederst: boksen blir så mye høyere enn innholdet.
      const hasText = !!box.text.trim() || datesShown(box, file);
      const foot = hasText && posOf(box).y > 0;
      p.band = hasText && !foot ? p.item.h : PAD_Y * 2;
      if (foot) p.foot = p.item.h;
    }
    const target = (box.height ?? 0) * lh;
    for (const v of p.alts ?? [p]) {
      const it = v.item as BoxItem;
      it.minH = it.h;
      if (target > it.h) {
        grow(it, target);
        v.h = Math.max(v.h, it.h, it.callout ? it.callout.box.y + it.callout.box.h : 0);
      }
    }
    if (p.alts) Object.assign(p, { item: p.alts[0].item, h: p.alts[0].h });
  }

  // Tidligst først, lengst først ved lik start
  pieces.sort((a, b) => a.sortX - b.sortX || b.sortW - a.sortW);
  return lane.order ? applyOrder(pieces, lane.order) : pieces;
}

/**
 * Rekkefølgen valgt med «Omplasser» gjelder for boksene den kjenner. Bokser som er kommet til
 * siden, settes inn etter startdato: foran den første kjente boksen som starter senere.
 */
export function applyOrder<T extends { item: { id: string }; sortX: number }>(pieces: T[], order: string[]): T[] {
  const pos = new Map(order.map((id, i) => [id, i]));
  const out = pieces.filter((p) => pos.has(p.item.id)).sort((a, b) => pos.get(a.item.id)! - pos.get(b.item.id)!);
  for (const p of pieces) {
    if (pos.has(p.item.id)) continue;
    const at = out.findIndex((q) => pos.has(q.item.id) && q.sortX > p.sortX + 1e-9);
    out.splice(at < 0 ? out.length : at, 0, p);
  }
  return out;
}

/** tight: lavest mulig lane. stair: trapp i datorekkefølge. trade: trapp samlet per fag. */
export type ArrangeMode = 'tight' | 'stair' | 'trade';

export interface ArrangeOptions {
  mode: ArrangeMode;
  /** Overskriftsbokser som skal flyttes, med boksene inni og hvor langt ned i den de står (tekstlinjer). */
  groups?: Map<string, { id: string; dy: number }[]>;
}

export interface ArrangeResult {
  /** Ny rekkefølge per lane, eller null når den vanlige (tidligst først) er like tett. */
  orders: Map<string, string[] | null>;
  /** Ny fast plass (tekstlinjer): overskriftsboksene som ble flyttet og boksene inni dem, og i trapp alle boksene som ble lagt. */
  pins: Map<string, number>;
}

interface ArrangeRequest {
  lanes: Set<string>;
  mode: ArrangeMode;
  groups: Map<string, { id: string; dy: number }[]>;
  out: Map<string, string[] | null>;
  pins: Map<string, number>;
}

/**
 * Finner rekkefølgen som gir lavest lane når brikkene pakkes en etter en. Starter med vanlig
 * rekkefølge og noen andre gode gjetninger, og prøver så å flytte én brikke om gangen.
 * Ved lik høyde foretrekkes rekkefølgen som ligger nærmest tidligst først, så planen er lett å lese.
 * Gir null når ingen rekkefølge er lavere enn den vanlige. Brikker med fast plass står der de står.
 */
export function tightestOrder<P extends { alts?: { fx0: number; fx1: number; h: number }[]; fx0: number; fx1: number; h: number; lock?: number; band?: number; foot?: number }>(pieces: P[], gap = GAP): P[] | null {
  const free = pieces.map((_, i) => i).filter((i) => pieces[i].lock === undefined);
  if (free.length < 2) return null;
  const fixed = pieces.map((_, i) => i).filter((i) => pieces[i].lock !== undefined);
  const height = (seq: number[]) => {
    const order = [...fixed, ...seq];
    const placed = packVariants(order.map((i) => ({ alts: pieces[i].alts ?? [pieces[i]], lock: pieces[i].lock, band: pieces[i].band, foot: pieces[i].foot })), gap);
    return placed.reduce((m, r, j) => Math.max(m, r.y + (pieces[order[j]].alts ?? [pieces[order[j]]])[r.k].h), 0);
  };
  const rank = new Map(free.map((i, k) => [i, k]));
  const drift = (seq: number[]) => seq.reduce((s, i, k) => s + Math.abs(k - rank.get(i)!), 0);
  const EPS = 1e-6;
  const better = (a: { h: number; d: number }, b: { h: number; d: number }) => a.h < b.h - EPS || (a.h <= b.h + EPS && a.d < b.d);
  const footprint = (i: number) => pieces[i].fx1 - pieces[i].fx0;
  const starts = [
    free,
    [...free].sort((a, b) => pieces[b].h - pieces[a].h || rank.get(a)! - rank.get(b)!),
    [...free].sort((a, b) => footprint(b) * pieces[b].h - footprint(a) * pieces[a].h || rank.get(a)! - rank.get(b)!),
  ];
  const base = { seq: free, h: height(free), d: 0 };
  let best = base;
  for (const seq of starts.slice(1)) {
    const c = { seq, h: height(seq), d: drift(seq) };
    if (better(c, best)) best = c;
  }
  // Fast frø, så samme plan alltid gir samme forslag
  let seed = 12345 + free.length;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let cur = best;
  const tries = Math.min(3000, 150 * free.length);
  for (let t = 0; t < tries; t++) {
    const seq = cur.seq.slice();
    const [moved] = seq.splice(Math.floor(rnd() * seq.length), 1);
    seq.splice(Math.floor(rnd() * (seq.length + 1)), 0, moved);
    const c = { seq, h: height(seq), d: drift(seq) };
    // Godta like høye forslag av og til, så søket ikke står fast
    if (better(c, cur) || (Math.abs(c.h - cur.h) <= EPS && rnd() < 0.1)) cur = c;
    if (better(cur, best)) best = cur;
  }
  if (best.h >= base.h - EPS) return null;
  return [...fixed, ...best.seq].map((i) => pieces[i]);
}

/**
 * Omplasserer lanene: finner for hver lane rekkefølgen som gir lavest lane, ved tekststørrelsen
 * planen har nå. Gir null for en lane når vanlig rekkefølge er like tett.
 */
export function arrangeLanes(file: PlanFile, opts: LayoutOptions, measure: Measure, laneIds: string[], how: ArrangeOptions = { mode: 'tight' }): ArrangeResult {
  const scale = computeLayout(file, opts, measure).textScale;
  const out = new Map<string, string[] | null>();
  const pins = new Map<string, number>();
  layoutAt(file, opts, measure, scale, { lanes: new Set(laneIds), mode: how.mode, groups: how.groups ?? new Map(), out, pins });
  return { orders: out, pins };
}

function milestonePiece(
  box: Box,
  rawLines: string[],
  finishIso: string,
  x: number,
  base: number,
  lh: number,
  measure: Measure,
  calloutMax: number,
  rightLimit: number,
  leftLimit: number,
): Piece {
  const style = { ...(box.milestone ?? { symbol: 'diamond', color: 'blue', showDate: true, verticalLine: false }), ...box.milestoneStyle };
  const color = MILESTONE_COLORS[style.color] ?? MILESTONE_COLORS.blue;
  // Symbolet følger planens tekst. Teksten kan ha egen størrelse (box.textScale), som bokser.
  const size = base * 1.6;
  base *= clampScale(box.textScale, MAX_BOX_TEXT_SCALE);
  lh = base * LINE_HEIGHT;
  const flag = style.symbol === 'flag';
  // Teksten brytes ved callout-bredden: milepælens egen, ellers planens
  const maxW = box.calloutWidthCm ? Math.max(10, box.calloutWidthCm * 10) : calloutMax;
  // Excel: datoen i vanlig skrift, teksten fet for rutermilepæler
  const textLines = wrapLines(rawLines, maxW, base, measure, !flag);
  const lines = [...(style.showDate ? [formatShort(finishIso)] : []), ...textLines];
  const boldLines = [...(style.showDate ? [false] : []), ...textLines.map(() => !flag)];
  const textW = Math.max(widest(lines.filter((_, i) => !boldLines[i]), base, measure), widest(lines.filter((_, i) => boldLines[i]), base, measure, true));
  const rot = milestoneRotation(box);
  if (rot !== 0) return rotatedMilestonePiece(box, style, color.fill, rot, lines, boldLines, textW, x, base, lh, size, rightLimit, leftLimit);
  const lw = textW + 2 * PAD_X;
  const lhTot = lines.length * lh + 2 * PAD_Y;
  // Flagg: stangen står på datoen og teksten rett til høyre. Ruter: teksten litt til høyre for symbolet.
  // Teksten kan også stå til venstre når det gir lavere plassering i lanen.
  const right = flag ? x + 0.4 : x + size / 2 + 1.5;
  // Til venstre for et flagg må teksten gå klar av duken, som vaier mot venstre
  const left = flag ? x - size * 1.25 - 0.4 - lw : x - size / 2 - 1.5 - lw;
  const h = Math.max(size, lhTot);
  const sx0 = flag ? x - size * 1.25 : x - size / 2;
  const make = (lx: number): Variant => {
    const item: MilestoneItem = {
    kind: 'milestone',
    id: box.id,
    x,
    y: size / 2,
    size,
    symbol: style.symbol === 'flag' ? 'flag' : 'diamond',
    color: color.fill,
    label: { x: lx + PAD_X, y: PAD_Y + base * 0.85, lines, boldLines, size: base, color: '#000000', anchor: 'start' },
    labelBox: { x: lx, y: 0, w: lw, h: lhTot },
    verticalLine: !!style.verticalLine,
    };
    return { item, fx0: Math.min(sx0, lx), fx1: Math.max(x + size / 2, lx + lw), h };
  };
  const alts = [right, left].filter((lx) => lx >= leftLimit - 1e-6 && lx + lw <= rightLimit + 1e-6).map(make);
  if (!alts.length) alts.push(make(right + lw <= rightLimit ? right : left));
  return { ...alts[0], alts, sortX: sx0, sortW: 0 };
}

/**
 * Milepæl med rotert tekst. Linjene står side om side og henger ned fra toppen, nærmest symbolet.
 * Flagg: teksten står ved stangen, til høyre eller til venstre for duken, som uten rotasjon.
 * Snudd flagg: stangen ligger øverst, flagget henger ned fra den, og teksten står under flagget.
 * Ruter: alt er dreid en kvart omgang, så teksten står under ruteren (eller over, når ruteren er
 * valgt under teksten). Streken går fra ruteren til en vannrett strek langs teksten.
 */
function rotatedMilestonePiece(
  box: Box,
  style: { symbol: string; verticalLine?: boolean; flagTurned?: boolean; diamondBelow?: boolean },
  fill: string,
  rot: 90 | -90,
  lines: string[],
  boldLines: boolean[],
  textW: number,
  x: number,
  base: number,
  lh: number,
  size: number,
  rightLimit: number,
  leftLimit: number,
): Piece {
  const flag = style.symbol === 'flag';
  const lw = lines.length * lh + 2 * PAD_Y;
  const lhTot = textW + 2 * PAD_X;
  const s = size / 2;
  const fits = (lx: number) => lx >= leftLimit - 1e-6 && lx + lw <= rightLimit + 1e-6;
  // up: teksten henger ned fra toppen (mot symbolet over). Ellers står den mot symbolet under.
  const make = (lx: number, ly: number, cy: number, ext: { x0: number; x1: number }, turned?: 1 | -1, up = true): Variant => {
    const anchor: TextBlock['anchor'] = (rot === 90) === up ? 'start' : 'end';
    const item: MilestoneItem = {
      kind: 'milestone',
      id: box.id,
      x,
      y: cy,
      size,
      symbol: flag ? 'flag' : 'diamond',
      color: fill,
      label: { x: lx + lw / 2, y: up ? ly + PAD_X : ly + lhTot - PAD_X, lines, boldLines, size: base, color: '#000000', anchor, rotate: rot },
      labelBox: { x: lx, y: ly, w: lw, h: lhTot },
      verticalLine: !!style.verticalLine,
      ...(turned ? { turned } : {}),
    };
    return { item, fx0: Math.min(ext.x0, lx), fx1: Math.max(ext.x1, lx + lw), h: Math.max(cy + s, ly + lhTot) };
  };
  const pick = (alts: Variant[], fallback: Variant, sortX: number): Piece => {
    if (!alts.length) alts.push(fallback);
    return { ...alts[0], alts, sortX, sortW: 0 };
  };
  const lxOf = (v: Variant) => (v.item.kind === 'milestone' ? v.item.labelBox.x : 0);
  if (flag && style.flagTurned) {
    // Stangen ligger langs toppen og går mot venstre, med toppen av stangen på datoen. Flagget henger
    // ned fra toppen av stangen, og teksten står under flagget. Bare helt i venstre kant av kalenderen,
    // der det ikke er plass, går stangen mot høyre.
    const ly = FLAG_WAVE * s + 0.4;
    const v = x - lw >= leftLimit - 1e-6
      ? make(x - lw, ly, s, { x0: x - FLAG_HOIST * s, x1: x + 0.3 }, -1)
      : make(x, ly, s, { x0: x - 0.3, x1: x + FLAG_HOIST * s }, 1);
    return { ...v, alts: [v], sortX: x - s, sortW: 0 };
  }
  if (flag) {
    const ext = { x0: x - size * 1.25, x1: x + s };
    const right = make(x + 0.4, 0, s, ext);
    const left = make(x - size * 1.25 - 0.4 - lw, 0, s, ext);
    return pick([right, left].filter((v) => fits(lxOf(v))), x + 0.4 + lw <= rightLimit ? right : left, x - size * 1.25);
  }
  const below = !!style.diamondBelow;
  // Ruteren over: teksten under den. Ruteren under: teksten øverst, ruteren under den.
  const ly = below ? 0 : size + 1.5;
  const cy = below ? lhTot + 1.5 + s : s;
  const ext = { x0: x - s, x1: x + s };
  if (style.verticalLine) {
    // Den loddrette linjen går gjennom ruteren: teksten står ved siden av den, ikke over den
    const alts = [x + 0.4, x - 0.4 - lw].map((lx) => make(lx, ly, cy, ext, undefined, !below));
    return pick(alts.filter((v) => fits(lxOf(v))), x + 0.4 + lw <= rightLimit ? alts[0] : alts[1], x - s);
  }
  // Midt under (eller over) ruteren, men innenfor kalenderen. Streken fra ruteren må treffe teksten.
  const lx = Math.min(Math.max(x - lw / 2, leftLimit, x - lw + 0.3), rightLimit - lw, x - 0.3);
  const v = make(lx, ly, cy, ext, undefined, !below);
  return { ...v, alts: [v], sortX: x - s, sortW: 0 };
}

/** Flagget: hvor langt duken vaier ut fra stangen, og hvor langt langs stangen den er festet, i halve symbolstørrelser. */
export const FLAG_WAVE = 2.4;
export const FLAG_HOIST = 1.1;

const MONTH_DARK = '#B4B4B4';
const MONTH_LIGHT = '#F7F7F7';
const BAND_DARK = '#EBEBEB';
const BAND_LIGHT = '#F7F7F7';
/** Mørkt felt i annenhver lane, som i Excel. */
const BAND_DARK_ALT = '#F2F2F2';
const monthIndex = (label: string) => Math.max(0, MONTHS_NB.indexOf(label));

/** Annenhver måned mørk (jan, mar, mai …) i planområdet, i ukesvisning annenhver uke (oddetallsukene).
    Som i Excel er de mørke feltene lysere i annenhver lane, så lanene skiller seg fra hverandre.
    En lane med lanefargen som bakgrunn får de samme feltene i to nyanser av fargen. */
function monthBands(axis: TimeAxis, ny: boolean, lanes: { y0: number; y1: number; tint: LaneTint | null }[]): Band[] {
  const dark = ny ? '#F3F3F3' : BAND_DARK;
  const light = ny ? '#FFFFFF' : BAND_LIGHT;
  const darkAlt = ny ? '#F9F9F9' : BAND_DARK_ALT;
  const bands: Band[] = [];
  const darkCols: Band[] = [];
  for (const c of axis.columns) {
    const shadeOn = axis.mode === 'week' ? Number(c.label) % 2 === 1 : monthIndex(c.monthLabel) % 2 === 0;
    const fill = shadeOn ? dark : light;
    const last = bands[bands.length - 1];
    if (last && last.fill === fill && Math.abs(last.x1 - c.x0) < 1e-6) last.x1 = c.x1;
    else bands.push({ x0: c.x0, x1: c.x1, fill });
  }
  for (const b of bands) if (b.fill === dark) darkCols.push(b);
  const full = bands.slice();
  lanes.forEach((ln, i) => {
    const t = ln.tint;
    if (t) for (const b of full) bands.push({ x0: b.x0, x1: b.x1, fill: b.fill === dark ? (i % 2 === 1 ? t.darkAlt : t.dark) : t.light, y0: ln.y0, y1: ln.y1 });
    else if (i % 2 === 1) for (const b of darkCols) bands.push({ x0: b.x0, x1: b.x1, fill: darkAlt, y0: ln.y0, y1: ln.y1 });
  });
  return bands;
}

/** Strek fra innsiden av boksen, ut til siden og bort til streken foran callout-teksten. */
function calloutLeader(bx0: number, bx1: number, h: number, tx: number, side: 'right' | 'left'): number[] {
  const w = bx1 - bx0;
  const reach = Math.min(w * 0.7, 6);
  if (side === 'right') {
    const inX = Math.max(bx0 + 0.3, bx1 - reach);
    return [inX, h * 0.62, bx1 + 0.8, h * 0.4, tx, h * 0.5];
  }
  const inX = Math.min(bx1 - 0.3, bx0 + reach);
  return [inX, h * 0.62, bx0 - 0.8, h * 0.4, tx, h * 0.5];
}

/** Hvor mye et loddrett tall tar i bredden, i forhold til skriftstørrelsen (sifferhøyde og litt luft). */
const DIGIT_H = 0.8;

interface WeekFit {
  size: number;
  /** 1 = hver uke, 2 = annenhver, 4 = hver fjerde. 0 = ingen. */
  step: number;
  rotate: boolean;
  h: number;
}

/** Ukenummer deles aldri. Får de ikke plass liggende, står de loddrett (og krymper litt om nødvendig).
    Er kolonnene for smale også til det, står de fortsatt loddrett, men bare for annenhver eller hver
    fjerde uke (uke 1 er alltid med). Loddrett gir flere numre enn liggende, siden et loddrett tall
    bare tar sifferhøyden i bredden. */
/** Radhøyder og plassering av teksten i kalenderen for en tekststørrelse (i mm). */
function calendarGeometry(size: number, axis: TimeAxis, ny: boolean, measure: Measure) {
  const rowH = size * 1.8;
  // Månedsvisning: loddrette månedsnavn, raden må være høy nok til "Mai"/"Des"
  const colW = axis.columns.length ? (axis.x1 - axis.x0) / axis.columns.length : 0;
  // Ny stil: vannrette månedsnavn når de får plass
  const rotateMonths = axis.mode === 'month' && !(ny && measure('Aug', size, true) + 1.5 <= colW);
  const monthRowH = rotateMonths ? Math.max(rowH, measure('Aug', size, true) + 2.5) : rowH;
  const weekFit = axis.mode === 'week' ? fitWeekLabels(colW, size, rowH, measure) : undefined;
  // Excel-lik ukesvisning har to rader: «Okt 28» og ukenummer
  const h = axis.mode === 'month' ? rowH + monthRowH : (ny ? rowH * 2 : rowH) + weekFit!.h;
  return { size, rowH, monthRowH, rotateMonths, weekFit, h };
}

function fitWeekLabels(colW: number, size: number, rowH: number, measure: Measure): WeekFit {
  const cw = colW - 0.4;
  if (measure('53', size) <= cw) return { size, step: 1, rotate: false, h: rowH };
  const up = Math.max(size * 0.7, Math.min(size, cw / DIGIT_H));
  const step = [1, 2, 4, 13].find((k) => up * DIGIT_H <= cw * k - (k > 1 ? 0.4 : 0) + 1e-9) ?? 0;
  return { size: up, step, rotate: true, h: Math.max(rowH, measure('53', up) + 1.6) };
}

function calendarRows(
  axis: TimeAxis,
  top: number,
  rowH: number,
  monthRowH: number,
  size: number,
  measure: Measure,
  bottom: boolean,
  rotateMonths = true,
  ny = false,
  weekFit?: WeekFit,
): CalendarRow[] {
  // Ny stil: lysere veksling, men fortsatt annenhvert år, annenhver måned og annenhver uke
  const DARK = ny ? '#E4E4E4' : MONTH_DARK;
  const LIGHT = ny ? '#FFFFFF' : MONTH_LIGHT;
  const YEAR_A = ny ? '#D9D9D9' : MONTH_DARK;
  const YEAR_B = ny ? '#F0F0F0' : MONTH_DARK;
  const group = (key: (c: (typeof axis.columns)[number]) => string) => {
    const cells: CalendarRow['cells'] = [];
    for (const c of axis.columns) {
      const k = key(c);
      const last = cells[cells.length - 1];
      if (last && last.label === k && last.x1 === c.x0) last.x1 = c.x1;
      else cells.push({ x0: c.x0, x1: c.x1, label: k, strong: true, fill: DARK });
    }
    return cells;
  };
  const fitLabel = (cells: CalendarRow['cells'], rotated = false) =>
    cells.map((c) => {
      const w = rotated ? monthRowH - 1.5 : c.x1 - c.x0 - 0.6;
      if (rotated && c.x1 - c.x0 < size * 1.1) return { ...c, label: '' };
      if (measure(c.label, size) <= w) return c;
      if (measure(c.label.slice(0, 1), size) <= w) return { ...c, label: c.label.slice(0, 1) };
      return { ...c, label: '' };
    });
  const weekRow = (cells: CalendarRow['cells']) => {
    const { size: sz, step, rotate, h } = weekFit ?? { size, step: 1, rotate: false, h: rowH };
    const across = (l: string) => (rotate ? sz * DIGIT_H : measure(l, sz));
    return {
      size: sz,
      rotate,
      h,
      cells: cells.map((c, i) => {
        const keep = step && (Number(c.label) - 1) % step === 0;
        // Ytterst kan et nummer som er bredere enn kolonnen, ikke låne plass fra naboen
        const edge = (i === 0 || i === cells.length - 1) && across(c.label) > c.x1 - c.x0 - 0.2;
        return keep && !edge ? c : { ...c, label: '' };
      }),
    };
  };

  const years = fitLabel(group((c) => String(c.year)).map((c, i) => ({ ...c, fill: i % 2 === 0 ? YEAR_A : YEAR_B })));
  const shade = (label: string) => (monthIndex(label) % 2 === 0 ? DARK : LIGHT);
  const rows: { cells: CalendarRow['cells']; h: number; rotate: boolean; size: number; dotMonths?: boolean }[] =
    axis.mode === 'month'
      ? [
          { cells: years, h: rowH, rotate: false, size: size * 1.15 },
          {
            cells: fitLabel(axis.columns.map((c) => ({ x0: c.x0, x1: c.x1, label: c.label, strong: true, fill: shade(c.label) })), rotateMonths),
            h: monthRowH,
            rotate: rotateMonths,
            size,
          },
        ]
      : !ny
        ? [
            {
              // Som i Excel: «Okt 28» over ukene, annenhver måned grå
              cells: (() => {
                const cells = group((c) => `${c.monthLabel}|${c.monthYear}`);
                const fits = (l: string, c: (typeof cells)[number]) => measure(l, size) <= c.x1 - c.x0 - 0.6;
                const full = (c: (typeof cells)[number]) => c.label.replace('|', ' ').replace(/ \d\d(\d\d)$/, ' $1');
                // Året står på alle månedene når det får plass, ellers bare på januar og den første
                const allYears = cells.every((c) => fits(full(c), c));
                return cells.map((c, i) => {
                  const m = c.label.split('|')[0];
                  const tries = allYears || i === 0 || m === 'Jan' ? [full(c), m, m.slice(0, 1)] : [m, m.slice(0, 1)];
                  return { ...c, label: tries.find((l) => fits(l, c)) ?? '', fill: shade(m) };
                });
              })(),
              h: rowH,
              rotate: false,
              size,
            },
            {
              // Oddetallsukene grå
              ...weekRow(axis.columns.map((c) => ({ x0: c.x0, x1: c.x1, label: c.label, strong: true, fill: Number(c.label) % 2 === 1 ? MONTH_DARK : MONTH_LIGHT }))),
              dotMonths: true,
            },
          ]
        : [
          { cells: years, h: rowH, rotate: false, size: size * 1.15 },
          {
            cells: fitLabel(group((c) => `${c.monthLabel}|${c.monthYear}`).map((c) => ({ ...c, label: c.label.split('|')[0], fill: shade(c.label.split('|')[0]) }))),
            h: rowH,
            rotate: false,
            size,
          },
          {
            // Ny stil: annenhver uke
            ...weekRow(axis.columns.map((c) => ({ x0: c.x0, x1: c.x1, label: c.label, strong: false, fill: Number(c.label) % 2 === 1 ? '#F0F0F0' : '#FFFFFF' }))),
          },
        ];
  const ordered = bottom ? [...rows].reverse() : rows;
  let y = top;
  return ordered.map((r) => {
    const row: CalendarRow = { y, h: r.h, cells: r.cells, size: r.size, rotate: r.rotate, dotMonths: r.dotMonths };
    y += r.h;
    return row;
  });
}

/** dd.mm.åååå */
function statusMark(
  file: PlanFile,
  items: Item[],
  st: LayoutOptions['status'],
  axis: TimeAxis,
  calTop: number,
  y0: number,
  y1: number,
  labelSize: number,
  frontSize: number,
  measure: Measure,
): StatusMark | null {
  if (!st) return null;
  const { moment: m, style } = st;
  const d = parseIso(m.day);
  if (d < axis.start || d >= axis.end) return null;
  const x = m.endOfDay ? axis.xEnd(d) : axis.xStart(d);
  let tag: StatusMark['tag'] = null;
  if (style.label) {
    const size = labelSize;
    const label = statusLabel(m);
    const w = measure(label, size, true) + 1.2;
    const h = size * 1.35;
    // Lappen går i flukt med streken: venstre kant på strekens venstre kant,
    // eller høyre kant på strekens høyre kant når den ellers går utenfor planen.
    const half = style.width / 2;
    const tx = x - half + w > axis.x1 ? x + half - w : x - half;
    // Som et flagg over kalenderen: streken går opp gjennom kalenderen til lappen
    const ty = calTop - h - 0.3;
    tag = { x: tx, y: ty, w, h, text: { x: tx + w / 2, y: ty + h * 0.74, lines: [label], size, color: '#FFFFFF', anchor: 'middle', bold: true } };
  }
  let front: StatusMark['front'] = null;
  if (style.front?.on) {
    const pts = frontPoints(file, m, { late: style.front.late, against: style.front.against });
    const path = frontPath(pts, items, axis, x, y0, y1);
    const size = frontSize;
    // Avviket i en lapp i linjens farge ytterst ved punktet, innenfor planen
    const labels: NonNullable<StatusMark['front']>['labels'] = style.front.deviation
      ? path.labels.map((l) => {
          const t = deltaText(l.delta);
          const w = measure(t, size, true) + 1;
          const h = size * 1.3;
          const left = l.side === 'left' ? l.x - 0.6 - w >= axis.x0 : l.x + 0.6 + w > axis.x1;
          const x = left ? l.x - 0.6 - w : l.x + 0.6;
          const y = l.y - h / 2;
          return { x, y, w, h, text: { x: x + w / 2, y: y + h * 0.74, lines: [t], size, color: '#FFFFFF', anchor: 'middle', bold: true } };
        })
      : [];
    front = { points: path.points, labels };
  }
  return { x, y0: tag ? tag.y : y0, y1, width: style.width, color: style.color, tag, front };
}

/** Datoen nederst til høyre: den nyeste av eksporten fra Project og siste endring i appen. */
export function planDate(file: PlanFile): string {
  const exported = file.exportedAt.slice(0, 10);
  const edited = file.plan.layout.editedAt;
  return edited && edited > exported ? edited : exported;
}

/** Teksten nede til høyre: «Rev. B – tekst · dato», «tekst · dato» uten nummer, eller bare datoen. */
export function footerLine(file: PlanFile): string {
  const rev = file.plan.layout.revision;
  const date = formatLong(planDate(file));
  if (!rev?.on) return date;
  const num = rev.number.trim();
  const text = rev.text?.trim() ?? '';
  const parts = [num ? `Rev. ${num}` : '', text].filter(Boolean);
  if (!parts.length) return date;
  return `${parts.join(' – ')}  ·  ${date}`;
}

/** Rammer rundt bokser og milepæler som er nye eller har nye datoer, og hvor de sto før. */
function changeMarks(items: Item[], changes: Record<string, BoxChange>, axis: TimeAxis): ChangeMark[] {
  const marks: ChangeMark[] = [];
  const inCal = (t: number) => t >= axis.start && t < axis.end;
  for (const it of items) {
    const c = changes[it.id];
    if (!c) continue;
    const s = c.start ? parseIso(c.start) : NaN;
    const f = c.finish ? parseIso(c.finish) : NaN;
    if (it.kind === 'box') {
      const ghost = c.kind === 'moved' && (inCal(s) || inCal(f)) && f >= s
        ? { x0: axis.xStart(Math.max(s, axis.start)), x1: axis.xEnd(Math.min(f, addDays(axis.end, -1))) }
        : null;
      marks.push({ id: it.id, kind: c.kind, x0: it.x0, x1: it.x1, y: it.y, h: it.h, ghost });
    } else {
      const half = it.size / 2;
      const gx = c.kind === 'moved' && inCal(f) ? axis.xEnd(f) : null;
      marks.push({ id: it.id, kind: c.kind, x0: it.x - half, x1: it.x + half, y: it.y - half, h: it.size, ghost: gx === null ? null : { x0: gx - half, x1: gx + half } });
    }
  }
  return marks;
}

/**
 * Fremdrift og baseline for bokser fra Project. Multi Lane-bokser får fremdrift, men ikke baseline,
 * som ellers ville havnet inne i lanen under. Overskriftsbokser får ingen av dem.
 */
function progressMarks(items: Item[], file: PlanFile, axis: TimeAxis): ProgressMark[] {
  const showDone = !!file.plan.layout.showProgress;
  const showBase = !!file.plan.layout.showBaseline;
  if (!showDone && !showBase) return [];
  const tasks = new Map(file.tasks.map((t) => [t.uid, t]));
  const boxes = new Map(file.lanes.flatMap((l) => l.boxes.map((b) => [b.id, b] as const)));
  const last = addDays(axis.end, -1);
  const marks: ProgressMark[] = [];
  // Fremdriften måles i arbeidstid, som fremdriftsfronten: 20 % av 15 arbeidsdager er 3 arbeidsdager
  const dated = items.flatMap((it) => {
    const r = it.kind === 'box' ? boxes.get(it.id)?.resolved : undefined;
    const s = r ? parseIso(r.start) : NaN;
    const f = r ? parseIso(r.finish) : NaN;
    return Number.isNaN(s) || Number.isNaN(f) ? [] : [s, f];
  });
  const clock = showDone && dated.length ? workClock(file, Math.min(...dated), Math.max(...dated)) : null;
  const doneX = (it: BoxItem, done: number): number => {
    if (done >= 1) return it.x1;
    const r = boxes.get(it.id)?.resolved;
    const s = r ? parseIso(r.start) : NaN;
    const f = r ? parseIso(r.finish) : NaN;
    if (!clock || Number.isNaN(s) || Number.isNaN(f) || f < s) return it.x0 + (it.x1 - it.x0) * done;
    const ws = clock.at(s);
    const wf = clock.at(addDays(f, 1));
    // Uten arbeidsdager i boksen (bare helg): andel av bredden
    if (wf <= ws) return it.x0 + (it.x1 - it.x0) * done;
    const at = clock.day(ws + (wf - ws) * done);
    const x = axis.xStart(at.t) + at.frac * (axis.xEnd(at.t) - axis.xStart(at.t));
    return Math.min(it.x1, Math.max(it.x0, x));
  };
  for (const it of items) {
    if (it.kind !== 'box' || (it.header && !it.span)) continue;
    const span = !!it.span;
    const ts = (boxes.get(it.id)?.taskIds ?? []).map((id) => tasks.get(id)).filter((t) => !!t);
    if (!ts.length) continue;
    const done = showDone ? Math.min(1, Math.max(0, ts.reduce((s, t) => s + t.percentComplete, 0) / ts.length / 100)) : null;
    let base: ProgressMark['base'] = null;
    const bl = showBase && !span ? boxBaseline(ts) : null;
    if (bl) {
      const s = parseIso(bl.start);
      const f = parseIso(bl.finish);
      if (f >= axis.start && s < axis.end) {
        const x1 = axis.xEnd(Math.min(f, last));
        // Avviket går fra baseline-slutt til der boksen slutter nå
        const now = parseIso(boxes.get(it.id)?.resolved?.finish ?? '');
        const xNow = Number.isNaN(now) ? x1 : axis.xEnd(Math.min(Math.max(now, axis.start), last));
        const slip = Number.isNaN(now) || now === f || Math.abs(xNow - x1) < 0.05 ? null : { x0: Math.min(x1, xNow), x1: Math.max(x1, xNow), late: now > f };
        base = { x0: axis.xStart(Math.max(s, axis.start)), x1, start: bl.start, finish: bl.finish, color: baselineColor(it.fill, it.border), slip };
      }
    }
    if (done !== null || base) marks.push({ id: it.id, x0: it.x0, x1: it.x1, y: it.y, h: it.h, done, xDone: done ? doneX(it, done) : it.x0, base, ...(span ? { behind: true } : {}) });
  }
  return marks;
}
