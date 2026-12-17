import { FORMAT_NAME, FORMAT_VERSION, type PlanFile } from './types';
import { migrate } from './migrate';
import { COMMENT_MAX_IMAGES, validComment } from '../comment';
import { readLookahead } from '../layout/lookahead';
import { readCalendarRange } from '../layout/range';
import { readStatusLine } from '../layout/status';
import { transparencyOk } from '../layout/transparency';
import { tintStrengthOk, TINT_MAX, TINT_MIN } from '../layout/lanetint';
import { isHatchDensity, isHatchPattern } from '../layout/hatch';
import { barWidthOk, laneWidthOk, MAX_WIDTH_EM, MIN_WIDTH_EM } from '../layout/lanewidth';
import { calendarSizeOk, CALENDAR_MAX_PT, CALENDAR_MIN_PT } from '../layout/calendartext';

export interface ValidationResult {
  /** Satt når filen kan brukes. Advarsler kan likevel finnes. */
  plan: PlanFile | null;
  errors: string[];
  warnings: string[];
}

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
/** Størrelse i forhold til standarden: fra halvparten til det dobbelte (bokser og lane-navn: tredobbelte). */
const textScaleOk = (v: unknown, max = 2) => typeof v === 'number' && Number.isFinite(v) && v >= 0.5 && v <= max;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const HEX = /^#[0-9A-Fa-f]{6}$/;

function isIsoDate(v: unknown): v is string {
  if (typeof v !== 'string' || !ISO_DATE.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/** Leser og sjekker en planfil. Tar imot rå tekst (fra fil) eller et allerede parset objekt. */
export function validatePlan(input: string | unknown): ValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];
  let data: unknown = input;

  if (typeof input === 'string') {
    try {
      data = JSON.parse(input.replace(/^﻿/, ''));
    } catch (e) {
      return { plan: null, errors: [`Filen er ikke gyldig JSON: ${(e as Error).message}`], warnings };
    }
  }

  // Eldre formatversjoner løftes til gjeldende før sjekken
  if (isObj(data) && data.format === FORMAT_NAME) data = migrate(data);
  if (!isObj(data)) return { plan: null, errors: ['Filen inneholder ikke et planobjekt.'], warnings };
  if (data.format !== FORMAT_NAME) {
    return { plan: null, errors: ['Filen er ikke en skjematisk plan (feltet "format" mangler eller er feil).'], warnings };
  }
  if (typeof data.version !== 'number') errors.push('Feltet "version" mangler.');
  else if (data.version < FORMAT_VERSION) errors.push(`Filen har planformat v${data.version}, som appen ikke kan lese lenger.`);
  else if (data.version > FORMAT_VERSION) {
    errors.push(`Filen er laget med planformat v${data.version}, men appen kjenner bare til v${FORMAT_VERSION}. Last siden på nytt.`);
  }

  const err = (path: string, msg: string) => errors.push(`${path}: ${msg}`);
  const needStr = (o: Obj, k: string, path: string) => {
    if (typeof o[k] !== 'string') err(`${path}.${k}`, 'må være tekst');
  };
  const needBool = (o: Obj, k: string, path: string) => {
    if (typeof o[k] !== 'boolean') err(`${path}.${k}`, 'må være true eller false');
  };
  const optPos = (o: Obj, k: string, path: string) => {
    if (o[k] !== undefined && !(typeof o[k] === 'number' && Number.isFinite(o[k]) && (o[k] as number) > 0)) err(`${path}.${k}`, 'må være et tall større enn 0');
  };
  const needNum = (o: Obj, k: string, path: string) => {
    if (typeof o[k] !== 'number' || !Number.isFinite(o[k])) err(`${path}.${k}`, 'må være et tall');
  };
  const needDate = (o: Obj, k: string, path: string, nullable = false) => {
    if (nullable && o[k] === null) return;
    if (!isIsoDate(o[k])) err(`${path}.${k}`, 'må være en dato på formen ÅÅÅÅ-MM-DD');
  };
  const needColor = (o: Obj, k: string, path: string) => {
    if (o[k] !== null && !(typeof o[k] === 'string' && HEX.test(o[k] as string))) err(`${path}.${k}`, 'må være en farge (#RRGGBB) eller null');
  };
  const needEnum = (o: Obj, k: string, path: string, values: readonly unknown[]) => {
    if (!values.includes(o[k])) err(`${path}.${k}`, `må være en av ${values.map((v) => JSON.stringify(v)).join(', ')}`);
  };

  // ---- plan ----
  const plan = data.plan;
  if (!isObj(plan)) err('plan', 'mangler');
  else {
    needStr(plan, 'title', 'plan');
    if (plan.baseline !== undefined && plan.baseline !== null) {
      const bl = plan.baseline;
      if (!isObj(bl) || typeof bl.number !== 'number' || typeof bl.name !== 'string') err('plan.baseline', 'må ha number og name');
      else needDate(bl, 'saved', 'plan.baseline', true);
    }
    needNum(plan, 'schemNumber', 'plan');
    const cal = plan.calendar;
    if (!isObj(cal)) err('plan.calendar', 'mangler');
    else {
      needEnum(cal, 'mode', 'plan.calendar', ['month', 'week']);
      needDate(cal, 'start', 'plan.calendar');
      needDate(cal, 'end', 'plan.calendar');
      needNum(cal, 'workingDaysPerWeek', 'plan.calendar');
      needBool(cal, 'bottomCalendar', 'plan.calendar');
      if (isIsoDate(cal.start) && isIsoDate(cal.end) && cal.start > cal.end) err('plan.calendar', 'start er etter slutt');
    }
    const lay = plan.layout;
    if (!isObj(lay)) err('plan.layout', 'mangler');
    else {
      needEnum(lay, 'orientation', 'plan.layout', ['landscape', 'portrait']);
      needEnum(lay, 'heightMode', 'plan.layout', ['fill', 'compact', 'custom']);
      if (lay.planArea !== undefined) {
        const pa = lay.planArea;
        const edgeOk = (e: unknown) => e === undefined || (Array.isArray(e) && e.length >= 2 && e.length <= 40 && e.every((q) => Array.isArray(q) && q.length === 2 && q.every((v) => typeof v === 'number' && v >= 0 && v <= 1)));
        if (!isObj(pa) || !edgeOk(pa.top) || !edgeOk(pa.bottom)) err('plan.layout.planArea', 'må ha top og/eller bottom med 2–40 punkter [x, y] mellom 0 og 1');
      }
      if (lay.laneGroups !== undefined) {
        const gs = lay.laneGroups;
        const ok = (g: unknown) =>
          isObj(g) && typeof g.id === 'string' && typeof g.name === 'string' && typeof g.fill === 'string' && HEX.test(g.fill) && Array.isArray(g.lanes) && g.lanes.every((x) => typeof x === 'string') &&
          (g.rotateNames === undefined || typeof g.rotateNames === 'boolean') && (g.barWidth === undefined || barWidthOk(g.barWidth));
        if (!Array.isArray(gs) || !gs.every(ok)) err('plan.layout.laneGroups', 'må være en liste med id, name, fill (#RRGGBB) og lanes (lane-id-er), og eventuelt rotateNames (true/false) og barWidth (tall)');
      }
      if (lay.views !== undefined) {
        const ok = (v: unknown) => isObj(v) && typeof v.id === 'string' && typeof v.name === 'string' && Array.isArray(v.lanes) && v.lanes.every((x) => typeof x === 'string');
        if (!Array.isArray(lay.views) || !lay.views.every(ok)) err('plan.layout.views', 'må være en liste med id, name og lanes (lane-id-er)');
      }
      needNum(lay, 'textSize', 'plan.layout');
      if (typeof lay.textSize === 'number' && lay.textSize <= 0) err('plan.layout.textSize', 'må være større enn 0');
      needNum(lay, 'calloutMaxWidthCm', 'plan.layout');
      needNum(lay, 'excelWidthMultiplier', 'plan.layout');
      if (lay.paper !== undefined) needEnum(lay, 'paper', 'plan.layout', ['A4', 'A3', 'A2', 'A1']);
      if (lay.style !== undefined) needEnum(lay, 'style', 'plan.layout', ['excel', 'ny']);
      if (lay.fitToSheet !== undefined) needBool(lay, 'fitToSheet', 'plan.layout');
      if (lay.minTextSize !== undefined) optPos(lay, 'minTextSize', 'plan.layout');
      if (lay.titleSize !== undefined) optPos(lay, 'titleSize', 'plan.layout');
      if (lay.legendItems !== undefined) {
        const li = lay.legendItems;
        if (!isObj(li) || !Object.values(li).every((v) => isObj(v) && (v.hidden === undefined || typeof v.hidden === 'boolean') && (v.text === undefined || typeof v.text === 'string')))
          err('plan.layout.legendItems', 'må ha hidden (true/false) og/eller text (tekst) for hver oppføring');
      }
      if (lay.editedAt !== undefined && !isIsoDate(lay.editedAt)) err('plan.layout.editedAt', 'må være en dato som YYYY-MM-DD');
      if (lay.laneTitleScale !== undefined && !textScaleOk(lay.laneTitleScale, 3)) err('plan.layout.laneTitleScale', 'må være et tall fra 0,5 til 3');
      for (const k of ['headerRightScale', 'legendScale', 'logoScale', 'markScale'] as const)
        if (lay[k] !== undefined && !textScaleOk(lay[k])) err(`plan.layout.${k}`, 'må være et tall fra 0,5 til 2');
      for (const k of ['calendarTextSize', 'calendarBottomTextSize'] as const)
        if (lay[k] !== undefined && !calendarSizeOk(lay[k])) err(`plan.layout.${k}`, `må være et tall fra ${CALENDAR_MIN_PT} til ${CALENDAR_MAX_PT}`);
      if (lay.laneTitleWidth !== undefined && !laneWidthOk(lay.laneTitleWidth)) err('plan.layout.laneTitleWidth', `må være et tall fra ${MIN_WIDTH_EM} til ${MAX_WIDTH_EM}`);
      for (const k of ['title', 'headerRight'] as const) if (lay[k] !== undefined && typeof lay[k] !== 'string') err(`plan.layout.${k}`, 'må være tekst');
      if (lay.customMark !== undefined) {
        const cm = lay.customMark;
        if (!isObj(cm) || typeof cm.name !== 'string' || typeof cm.image !== 'string' || !/^data:image\/(png|jpeg);base64,/.test(cm.image))
          err('plan.layout.customMark', 'må ha name (tekst) og image (PNG eller JPEG som data-URL)');
      }
      if (lay.showLegend !== undefined) needBool(lay, 'showLegend', 'plan.layout');
      if (lay.showChanges !== undefined) needBool(lay, 'showChanges', 'plan.layout');
      if (lay.todayLine !== undefined) needBool(lay, 'todayLine', 'plan.layout');
      if (lay.showDates !== undefined) needBool(lay, 'showDates', 'plan.layout');
      if (lay.dateFormat !== undefined) needEnum(lay, 'dateFormat', 'plan.layout', ['dm', 'dmShort', 'dmy', 'dmyyyy', 'dmon', 'dmonyyyy', 'wdm', 'week']);
      if (lay.showProgress !== undefined) needBool(lay, 'showProgress', 'plan.layout');
      if (lay.showBaseline !== undefined) needBool(lay, 'showBaseline', 'plan.layout');
      if (lay.baselineStyle !== undefined) needEnum(lay, 'baselineStyle', 'plan.layout', ['thin', 'color', 'deviation']);
      if (lay.progressStyle !== undefined) needEnum(lay, 'progressStyle', 'plan.layout', ['stripe', 'fill']);
      if (lay.revision !== undefined) {
        const rv = lay.revision;
        if (!isObj(rv) || typeof rv.on !== 'boolean' || typeof rv.number !== 'string' || (rv.text !== undefined && typeof rv.text !== 'string'))
          err('plan.layout.revision', 'må ha on (true/false), number (tekst) og eventuelt text (tekst)');
      }
      if (lay.changes !== undefined) {
        const ch = lay.changes;
        const dateOk = (v: unknown) => v === undefined || isIsoDate(v);
        if (!isObj(ch) || !Object.values(ch).every((v) => isObj(v) && (v.kind === 'new' || v.kind === 'moved') && dateOk(v.start) && dateOk(v.finish)))
          err('plan.layout.changes', 'må ha kind (new/moved) og eventuelt start og finish (YYYY-MM-DD) for hver boks');
      }
      if (lay.showBottomCalendar !== undefined) needBool(lay, 'showBottomCalendar', 'plan.layout');
      if (lay.minHolidayDays !== undefined) {
        needNum(lay, 'minHolidayDays', 'plan.layout');
        if (typeof lay.minHolidayDays === 'number' && !(lay.minHolidayDays >= 1)) err('plan.layout.minHolidayDays', 'må være minst 1');
      }
      if (lay.calendarMode !== undefined) needEnum(lay, 'calendarMode', 'plan.layout', ['month', 'week']);
      if (lay.calendarRange !== undefined && !readCalendarRange(lay.calendarRange)) err('plan.layout.calendarRange', 'kan bare ha start og end (YYYY-MM-DD)');
      if (lay.logo !== undefined) {
        const lg = lay.logo as Obj;
        if (!isObj(lg) || typeof lg.data !== 'string' || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(lg.data) || typeof lg.aspect !== 'number' || !(lg.aspect > 0))
          err('plan.layout.logo', 'må være et PNG- eller JPEG-bilde som data-URL, med forholdet mellom bredde og høyde');
      }
      if (lay.images !== undefined) {
        const fin = (v: unknown) => typeof v === 'number' && Number.isFinite(v);
        const uv = (v: unknown) => fin(v) && (v as number) >= 0 && (v as number) <= 1;
        const arrowOk = (a: unknown) => {
          if (a === undefined) return true;
          if (!isObj(a) || !fin((a as Obj).x) || !fin((a as Obj).y)) return false;
          const to = (a as Obj).to;
          const x = a as Obj;
          const style =
            (x.width === undefined || (fin(x.width) && (x.width as number) > 0)) &&
            (x.color === undefined || (typeof x.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(x.color))) &&
            (x.head === undefined || x.head === 'small' || x.head === 'large') &&
            (x.bend === undefined || fin(x.bend)) &&
            (x.line === undefined || uv(x.line)) &&
            (x.lineNo === undefined || x.lineNo === 2 || x.lineNo === 3);
          return style && (to === undefined || (isObj(to) && typeof (to as Obj).id === 'string' && uv((to as Obj).u) && uv((to as Obj).v)));
        };
        const padOk = (p: unknown) => p === undefined || (Array.isArray(p) && p.length === 2 && p.every((v) => fin(v) && (v as number) >= 0));
        const ok = (im: unknown) => {
          if (!isObj(im)) return false;
          const i = im as Obj;
          return (
            typeof i.id === 'string' &&
            typeof i.data === 'string' &&
            /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(i.data) &&
            Array.isArray(i.px) && i.px.length === 2 && i.px.every((v) => fin(v) && (v as number) > 0) &&
            fin(i.x) && fin(i.y) && fin(i.w) && (i.w as number) > 0 && fin(i.h) && (i.h as number) > 0 && fin(i.rotation) &&
            (i.crop === undefined || (Array.isArray(i.crop) && i.crop.length === 4 && i.crop.every(uv))) &&
            (i.points === undefined || (Array.isArray(i.points) && i.points.length >= 3 && i.points.every((p) => Array.isArray(p) && p.length === 2 && p.every(uv)))) &&
            (i.date === undefined || (isObj(i.date) && isIsoDate((i.date as Obj).day) && fin((i.date as Obj).dx))) &&
            (i.milestone === undefined || (isObj(i.milestone) && typeof (i.milestone as Obj).id === 'string' && fin((i.milestone as Obj).dx) && fin((i.milestone as Obj).dy))) &&
            (i.lane === undefined || (isObj(i.lane) && typeof (i.lane as Obj).id === 'string' && fin((i.lane as Obj).v))) &&
            (i.views === undefined || (Array.isArray(i.views) && i.views.every((x) => typeof x === 'string'))) &&
            (i.note === undefined || (isObj(i.note) && typeof (i.note as Obj).text === 'string' && fin((i.note as Obj).sizePt) && ((i.note as Obj).sizePt as number) > 0 && arrowOk((i.note as Obj).arrow) && padOk((i.note as Obj).pad)))
          );
        };
        if (!Array.isArray(lay.images) || !lay.images.every(ok)) err('plan.layout.images', 'må være en liste med bilder (PNG eller JPEG som data-URL) med plass, størrelse og rotasjon');
      }
      if (lay.tradeColors !== undefined) {
        const tc = lay.tradeColors;
        const hex = (v: unknown) => typeof v === 'string' && /^#[0-9A-Fa-f]{6}$/.test(v);
        if (!isObj(tc) || !Object.values(tc).every((v) => isObj(v) && hex(v.fill) && (v.text === undefined || hex(v.text))))
          err('plan.layout.tradeColors', 'må ha fill (og eventuelt text) som farge #RRGGBB for hvert fag');
      }
      if (lay.innerEdge !== undefined && !(isObj(lay.innerEdge) && Object.values(lay.innerEdge).every((v) => v === 'on' || v === 'off')))
        err('plan.layout.innerEdge', 'må ha on eller off for hvert fag');
      if (lay.appTrades !== undefined && !(Array.isArray(lay.appTrades) && lay.appTrades.every((v) => typeof v === 'string' && v.trim())))
        err('plan.layout.appTrades', 'må være en liste med fagnavn');
      for (const key of ['criticalLine', 'criticalLine2', 'criticalLine3'] as const) {
        const c = lay[key];
        if (c === undefined) continue;
        if (!isObj(c) || !(typeof c.width === 'number' && c.width > 0 && c.width <= 10) || !(typeof c.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(c.color)))
          err(`plan.layout.${key}`, 'må ha width (mm, over 0 og høyst 10) og color som #RRGGBB');
        else if (c.dash !== undefined && !['solid', 'dashed', 'dotted'].includes(c.dash as string))
          err(`plan.layout.${key}.dash`, 'må være solid, dashed eller dotted');
      }
      if (lay.lookahead !== undefined && !readLookahead(lay.lookahead))
        err('plan.layout.lookahead', 'må ha on, from (null, status eller år og uke), prevWeek, length (weeks eller år og uke) og hideEmptyLanes');
      if (lay.statusLine !== undefined && !readStatusLine(lay.statusLine))
        err('plan.layout.statusLine', 'må ha on, source (project, monday eller custom med date), width (mm), color som #RRGGBB og label');
    }
    const opt = plan.options;
    if (!isObj(opt)) err('plan.options', 'mangler');
    else {
      needBool(opt, 'legend', 'plan.options');
      needBool(opt, 'flag20Only', 'plan.options');
      needBool(opt, 'filterOutput', 'plan.options');
      if (opt.colorBy !== undefined) needEnum(opt, 'colorBy', 'plan.options', ['trade', 'lane']);
    }
  }

  // ---- farger ----
  const tradeNames = new Set<string>();
  if (!Array.isArray(data.colors)) err('colors', 'må være en liste');
  else
    data.colors.forEach((c, i) => {
      const p = `colors[${i}]`;
      if (!isObj(c)) return err(p, 'må være et objekt');
      needStr(c, 'name', p);
      needColor(c, 'fill', p);
      needColor(c, 'border', p);
      needColor(c, 'text', p);
      if (typeof c.name === 'string') tradeNames.add(c.name);
    });

  // ---- ferier ----
  if (!Array.isArray(data.holidays)) err('holidays', 'må være en liste');
  else
    data.holidays.forEach((h, i) => {
      const p = `holidays[${i}]`;
      if (!isObj(h)) return err(p, 'må være et objekt');
      needDate(h, 'start', p);
      needDate(h, 'end', p);
      if (isIsoDate(h.start) && isIsoDate(h.end) && h.start > h.end) err(p, 'start er etter slutt');
    });

  // ---- aktiviteter ----
  const taskUids = new Set<number>();
  if (!Array.isArray(data.tasks)) err('tasks', 'må være en liste');
  else
    data.tasks.forEach((t, i) => {
      const p = `tasks[${i}]`;
      if (!isObj(t)) return err(p, 'må være et objekt');
      needNum(t, 'uid', p);
      needStr(t, 'name', p);
      needDate(t, 'start', p);
      needDate(t, 'finish', p);
      needDate(t, 'deadline', p, true);
      needBool(t, 'milestone', p);
      needBool(t, 'summary', p);
      needBool(t, 'flag20', p);
      needNum(t, 'percentComplete', p);
      if (t.baselineStart !== undefined) needDate(t, 'baselineStart', p, true);
      if (t.baselineFinish !== undefined) needDate(t, 'baselineFinish', p, true);
      if (t.trade !== null && typeof t.trade !== 'string') err(`${p}.trade`, 'må være tekst eller null');
      if (typeof t.uid === 'number') {
        if (taskUids.has(t.uid)) err(`${p}.uid`, `aktivitet ${t.uid} finnes flere ganger`);
        taskUids.add(t.uid);
      }
    });

  // ---- lanes og bokser ----
  const laneIds = new Set<string>();
  const boxIds = new Set<string>();
  const calStart = isObj(plan) && isObj(plan.calendar) ? plan.calendar.start : undefined;
  const calEnd = isObj(plan) && isObj(plan.calendar) ? plan.calendar.end : undefined;
  // Med omfang valgt i appen er bokser utenfor et bevisst valg: de ligger urørt og nevnes i menyen
  const ownRange = isObj(plan) && isObj(plan.layout) && isObj(plan.layout.calendarRange);

  if (!Array.isArray(data.lanes)) err('lanes', 'må være en liste');
  else
    data.lanes.forEach((l, i) => {
      const p = `lanes[${i}]`;
      if (!isObj(l)) return err(p, 'må være et objekt');
      needStr(l, 'id', p);
      needStr(l, 'name', p);
      needColor(l, 'fill', p);
      needBool(l, 'shown', p);
      optPos(l, 'height', p);
      for (const k of ['hidden', 'manual', 'tintBackground', 'whiteText'] as const) if (l[k] !== undefined && typeof l[k] !== 'boolean') err(`${p}.${k}`, 'må være true eller false');
      if (l.tintStrength !== undefined && !tintStrengthOk(l.tintStrength)) err(`${p}.tintStrength`, `må være et helt tall fra ${TINT_MIN} til ${TINT_MAX}`);
      if (l.mergedInto !== undefined && typeof l.mergedInto !== 'string') err(`${p}.mergedInto`, 'må være tekst');
      if (l.order !== undefined && !(Array.isArray(l.order) && l.order.every((x: unknown) => typeof x === 'string'))) err(`${p}.order`, 'må være en liste med boks-id-er');
      if (l.original !== undefined) {
        const o = l.original;
        if (!isObj(o) || typeof o.name !== 'string' || !(o.fill === null || (typeof o.fill === 'string' && /^#[0-9A-Fa-f]{6}$/.test(o.fill))))
          err(`${p}.original`, 'må ha name (tekst) og fill (farge eller null)');
      }
      if (typeof l.id === 'string') {
        if (laneIds.has(l.id)) err(`${p}.id`, `lane ${l.id} finnes flere ganger`);
        laneIds.add(l.id);
      }
      if (!Array.isArray(l.boxes)) return err(`${p}.boxes`, 'må være en liste');
      l.boxes.forEach((b, j) => {
        const bp = `${p}.boxes[${j}]`;
        if (!isObj(b)) return err(bp, 'må være et objekt');
        needStr(b, 'id', bp);
        needStr(b, 'text', bp);
        needBool(b, 'shown', bp);
        needEnum(b, 'rotation', bp, [0, 90, -90]);
        if (b.callout !== undefined) needEnum(b, 'callout', bp, ['auto', 'on', 'off']);
        if (b.calloutSide !== undefined) needEnum(b, 'calloutSide', bp, ['auto', 'left', 'right']);
        optPos(b, 'height', bp);
        if (b.textScale !== undefined && !textScaleOk(b.textScale, 3)) err(`${bp}.textScale`, 'må være et tall fra 0,5 til 3');
        if (b.calloutWidthCm !== undefined && !(typeof b.calloutWidthCm === 'number' && b.calloutWidthCm >= 1 && b.calloutWidthCm <= 15)) err(`${bp}.calloutWidthCm`, 'må være et tall fra 1 til 15');
        if (b.critical !== undefined && typeof b.critical !== 'boolean' && !(Array.isArray(b.critical) && b.critical.length && b.critical.every((n, i, a) => (n === 1 || n === 2 || n === 3) && a.indexOf(n) === i)))
          err(`${bp}.critical`, 'må være true, false eller en liste med linjenumre fra 1 til 3');
        for (const k of ['hidden', 'manual', 'header', 'loud', 'night', 'custom', 'textMiddle', 'bold', 'front', 'showDates'] as const) if (b[k] !== undefined && typeof b[k] !== 'boolean') err(`${bp}.${k}`, 'må være true eller false');
        if (b.textAt !== undefined && b.textAt !== 'top' && b.textAt !== 'bottom') err(`${bp}.textAt`, 'må være top eller bottom');
        if (b.textPos !== undefined && !(isObj(b.textPos) && [b.textPos.x, b.textPos.y].every((v) => typeof v === 'number' && v >= 0 && v <= 1))) err(`${bp}.textPos`, 'må ha x og y fra 0 til 1');
        if (b.textLane !== undefined && typeof b.textLane !== 'string') err(`${bp}.textLane`, 'må være id-en til en lane');
        if (b.textAlign !== undefined && !['left', 'center', 'right'].includes(b.textAlign as string)) err(`${bp}.textAlign`, 'må være left, center eller right');
        if (b.transparency !== undefined && !transparencyOk(b.transparency)) err(`${bp}.transparency`, 'må være et helt tall fra 0 til 90');
        if (b.hatch !== undefined) {
          const h = b.hatch;
          if (!isObj(h) || !isHatchPattern(h.pattern) || (h.color !== undefined && !(typeof h.color === 'string' && HEX.test(h.color))) || (h.density !== undefined && !isHatchDensity(h.density)))
            err(`${bp}.hatch`, 'må ha et kjent mønster, og eventuelt en farge (#RRGGBB) og tetthet');
        }
        if (b.spanTo !== undefined && typeof b.spanTo !== 'string') err(`${bp}.spanTo`, 'må være id-en til en lane');
        if (b.spanEnd !== undefined && !(typeof b.spanEnd === 'number' && Number.isFinite(b.spanEnd) && b.spanEnd >= 0)) err(`${bp}.spanEnd`, 'må være et tall, 0 eller mer');
        if (b.comment !== undefined && !validComment(b.comment)) err(`${bp}.comment`, `må ha tekst og høyst ${COMMENT_MAX_IMAGES} bilder (PNG eller JPEG som data-URL med størrelse)`);
        if (b.fromLane !== undefined && typeof b.fromLane !== 'string') err(`${bp}.fromLane`, 'må være tekst');
        if (b.follows !== undefined) {
          const f = b.follows;
          if (!isObj(f) || typeof f.box !== 'string' || (f.edge !== 'start' && f.edge !== 'finish') || !isIsoDate(f.at))
            err(`${bp}.follows`, 'må ha boks-id, start eller finish og en dato');
        }
        if (b.trade !== undefined && !(typeof b.trade === 'string' && b.trade.trim())) err(`${bp}.trade`, 'må være et fagnavn');
        if (b.dateSource !== undefined) needEnum(b, 'dateSource', bp, ['deadline', 'scheduled']);
        if (b.milestoneStyle !== undefined) {
          const m = b.milestoneStyle;
          const mp = `${bp}.milestoneStyle`;
          if (!isObj(m)) err(mp, 'må være et objekt');
          else {
            if (m.symbol !== undefined) needEnum(m, 'symbol', mp, ['flag', 'diamond']);
            if (m.color !== undefined) needEnum(m, 'color', mp, ['red', 'yellow', 'green', 'blue', 'orange', 'black']);
            for (const k of ['verticalLine', 'showDate', 'flagTurned', 'diamondBelow'] as const) if (m[k] !== undefined) needBool(m, k, mp);
            if (m.rotation !== undefined) needEnum(m, 'rotation', mp, [0, 90, -90]);
          }
        }
        if (b.top !== undefined && !(typeof b.top === 'number' && Number.isFinite(b.top) && b.top >= 0)) err(`${bp}.top`, 'må være et tall, 0 eller større');
        if (b.compactTop !== undefined && !(typeof b.compactTop === 'number' && Number.isFinite(b.compactTop) && b.compactTop >= 0)) err(`${bp}.compactTop`, 'må være et tall, 0 eller større');
        if (b.compactSpanEnd !== undefined && !(typeof b.compactSpanEnd === 'number' && Number.isFinite(b.compactSpanEnd) && b.compactSpanEnd >= 0)) err(`${bp}.compactSpanEnd`, 'må være et tall, 0 eller mer');
        for (const k of ['fill', 'textColor'] as const)
          if (b[k] !== undefined && !(typeof b[k] === 'string' && /^#[0-9A-Fa-f]{6}$/.test(b[k] as string))) err(`${bp}.${k}`, 'må være en farge som #RRGGBB');
        if (b.textColors !== undefined) {
          const ok =
            Array.isArray(b.textColors) &&
            b.textColors.every((t) => isObj(t) && Number.isInteger(t.from) && Number.isInteger(t.to) && (t.from as number) >= 0 && (t.to as number) > (t.from as number) && typeof t.color === 'string' && /^#[0-9A-Fa-f]{6}$/.test(t.color));
          if (!ok) err(`${bp}.textColors`, 'må være en liste med fra, til og farge som #RRGGBB');
        }
        if (b.underlines !== undefined) {
          const ok =
            Array.isArray(b.underlines) &&
            b.underlines.every((t) => isObj(t) && Number.isInteger(t.from) && Number.isInteger(t.to) && (t.from as number) >= 0 && (t.to as number) > (t.from as number));
          if (!ok) err(`${bp}.underlines`, 'må være en liste med fra og til');
        }
        if (!Array.isArray(b.taskIds) || !b.taskIds.every((n) => typeof n === 'number')) err(`${bp}.taskIds`, 'må være en liste med tall');
        const label = typeof b.id === 'string' ? `Boks ${b.id}` : bp;
        if (typeof b.id === 'string') {
          if (boxIds.has(b.id)) err(`${bp}.id`, `boks ${b.id} finnes flere ganger`);
          boxIds.add(b.id);
        }

        const m = b.milestone;
        if (m !== null) {
          if (!isObj(m)) err(`${bp}.milestone`, 'må være et objekt eller null');
          else {
            needEnum(m, 'dateSource', `${bp}.milestone`, ['deadline', 'scheduled']);
            needEnum(m, 'symbol', `${bp}.milestone`, ['flag', 'diamond']);
            needEnum(m, 'color', `${bp}.milestone`, ['red', 'yellow', 'green', 'blue', 'orange', 'black']);
            needBool(m, 'verticalLine', `${bp}.milestone`);
            needBool(m, 'rotateText', `${bp}.milestone`);
            needBool(m, 'showDate', `${bp}.milestone`);
          }
        }

        const r = b.resolved;
        if (r === null) {
          warnings.push(`${label} har ingen gyldige aktiviteter (eller er utenfor Flag20-utvalget) og tegnes ikke.`);
        } else if (!isObj(r)) {
          err(`${bp}.resolved`, 'må være et objekt eller null');
        } else {
          needDate(r, 'start', `${bp}.resolved`);
          needDate(r, 'finish', `${bp}.resolved`);
          if (isIsoDate(r.start) && isIsoDate(r.finish) && r.start > r.finish) err(`${bp}.resolved`, 'start er etter slutt');
          needBool(r, 'isMilestone', `${bp}.resolved`);
          needStr(r, 'trade', `${bp}.resolved`);
          if (typeof r.trade === 'string' && tradeNames.size > 0 && !tradeNames.has(r.trade)) {
            warnings.push(`${label} har faget "${r.trade}", som ikke har noen farge. Fargen for (none) brukes.`);
          }
          if (!ownRange && isIsoDate(r.start) && isIsoDate(r.finish) && isIsoDate(calStart) && isIsoDate(calEnd)) {
            if (r.finish < calStart || r.start > calEnd) {
              warnings.push(`${label} ligger helt utenfor kalenderen (${r.start} til ${r.finish}).`);
            }
          }
        }

        if (Array.isArray(b.taskIds) && taskUids.size > 0) {
          const missing = b.taskIds.filter((n) => typeof n === 'number' && !taskUids.has(n));
          if (missing.length) warnings.push(`${label} viser til aktiviteter som ikke finnes i Project: ${missing.join(', ')}.`);
        }
      });
    });

  return { plan: errors.length ? null : (data as unknown as PlanFile), errors, warnings };
}

/** Kort oppsummering for visning. */
export function summarize(plan: PlanFile) {
  const boxes = plan.lanes.flatMap((l) => l.boxes);
  return {
    title: plan.plan.title,
    mode: plan.plan.calendar.mode,
    start: plan.plan.calendar.start,
    end: plan.plan.calendar.end,
    lanes: plan.lanes.length,
    boxes: boxes.length,
    milestones: boxes.filter((b) => b.resolved?.isMilestone).length,
    tasks: plan.tasks.length,
    holidays: plan.holidays.length,
    anonymized: plan.anonymized,
  };
}

/** Ligger boksen (helt eller delvis) innenfor kalenderen? Det som går utenfor, tegnes med pil. */
export function inCalendar(r: PlanFile['lanes'][number]['boxes'][number]['resolved'], plan: PlanFile): boolean {
  if (!r) return false;
  const { start, end } = plan.plan.calendar;
  return r.finish >= start && r.start <= end;
}
