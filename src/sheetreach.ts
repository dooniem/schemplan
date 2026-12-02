/**
 * Håndtak utenfor arket: når et bilde er valgt, kan rammen, beskjæringshåndtakene og punktene
 * vises og dras også der bildet stikker utenfor arkkanten. Selve planen, og bildeinnholdet,
 * klippes fortsatt ved arkkanten, så det som ikke kommer med i PDF-en heller ikke vises.
 * Vinduet rundt arket får plass til håndtakene, så de kan nås ved å rulle.
 */

const NS = 'http://www.w3.org/2000/svg';
/** Klippet for arkkanten. Brukes også av markeringslaget for bilder som skal skjules utenfor arket. */
export const SHEET_CLIP = 'sheet-edge';
const WRAP = 'sheet-clip';
/** Luft rundt håndtakene ytterst, i skjermpiksler. */
const AIR = 14;

type Room = { l: number; r: number; t: number; b: number };
const NONE: Room = { l: 0, r: 0, t: 0, b: 0 };

/** Plassen håndtakene trenger utenfor arket, i mm, og hvilket bilde den gjelder. */
let room: Room = NONE;
let roomFor: string | null = null;
let watched: SVGSVGElement | null = null;
let lastSize = '';
const resize = new ResizeObserver(() => {
  if (!watched) return;
  // Ny zoom eller vindusstørrelse: midtstillingen regnes ut på nytt. Et nytt ark med samme mål beholder den.
  const r = watched.getBoundingClientRect();
  const h = watched.parentElement;
  const size = `${Math.round(r.width)}x${Math.round(r.height)} ${h?.clientWidth}x${h?.clientHeight}`;
  if (size === lastSize) return;
  lastSize = size;
  base = null;
  applyRoom(watched);
});

/**
 * Slår på eller av visning utenfor arket for bildet `id` (null = av). Første gang legges alt innholdet
 * (ikke markeringslagene) i en gruppe som klippes ved arkkanten, slik at bare markeringene når utenfor.
 */
export function sheetReach(svg: SVGSVGElement, id: string | null, width: number, height: number) {
  const on = id !== null;
  if (on && !svg.querySelector(`:scope > g.${WRAP}`)) {
    const defs = document.createElementNS(NS, 'defs');
    const cp = document.createElementNS(NS, 'clipPath');
    cp.setAttribute('id', SHEET_CLIP);
    const rect = document.createElementNS(NS, 'rect');
    for (const [k, v] of Object.entries({ x: 0, y: 0, width, height })) rect.setAttribute(k, String(v));
    cp.append(rect);
    defs.append(cp);
    const wrap = document.createElementNS(NS, 'g');
    wrap.setAttribute('class', WRAP);
    wrap.setAttribute('clip-path', `url(#${SHEET_CLIP})`);
    for (const child of [...svg.children]) if (!child.classList.contains('edit-overlay')) wrap.append(child);
    svg.prepend(defs, wrap);
  }
  // Presentasjonsattributt, ikke style: CSP-en stopper style-attributter
  svg.setAttribute('overflow', on ? 'visible' : 'hidden');
  // Nytt bilde (eller ingen): plassen regnes ut på nytt
  if (id !== roomFor) {
    roomFor = id;
    room = NONE;
  }
  if (watched !== svg) {
    resize.disconnect();
    watched = svg;
    resize.observe(svg);
    if (svg.parentElement) resize.observe(svg.parentElement);
  }
  applyRoom(svg);
}

/** Gruppe i markeringslaget der innholdet klippes ved arkkanten (krever at sheetReach er slått på). */
export function clippedToSheet(parent: Element): SVGGElement {
  const g = document.createElementNS(NS, 'g');
  g.setAttribute('clip-path', `url(#${SHEET_CLIP})`);
  parent.append(g);
  return g;
}

/**
 * Måler hvor langt håndtakene i `g` stikker utenfor arket og gir vinduet så mye ekstra plass.
 * Plassen krymper ikke mens samme bilde er valgt, så arket ikke hopper mens et håndtak dras innover.
 */
export function makeRoom(svg: SVGSVGElement, g: Element) {
  if (!g.isConnected || roomFor === null) return;
  const s = svg.getBoundingClientRect();
  const perMm = s.width / (svg.viewBox.baseVal.width || 1);
  if (!perMm) return;
  const next = { ...room };
  // Bare bildets håndtak; laget har også andre håndtak (f.eks. lanekantene) som ligger inntil arkkanten
  for (const h of g.querySelectorAll('.edit-handle[class*="img-"]')) {
    const r = h.getBoundingClientRect();
    next.l = Math.max(next.l, (s.left - r.left + AIR) / perMm);
    next.r = Math.max(next.r, (r.right - s.right + AIR) / perMm);
    next.t = Math.max(next.t, (s.top - r.top + AIR) / perMm);
    next.b = Math.max(next.b, (r.bottom - s.bottom + AIR) / perMm);
  }
  room = next;
  applyRoom(svg);
}

/** Margen arket hadde (midtstilt) før det fikk ekstra plass, i px. */
let base: Room | null = null;

/** Margen rundt arket: som før der det er nok plass, ellers så mye håndtakene trenger. */
function applyRoom(svg: SVGSVGElement) {
  const on = roomFor !== null && (room.l > 0 || room.r > 0 || room.t > 0 || room.b > 0);
  if (!on) {
    svg.style.margin = '';
    base = null;
    return;
  }
  if (!base) {
    // Margen som brukes uten ekstra plass (auto regnet om til piksler), så arket ikke flytter seg
    svg.style.margin = '';
    const host = svg.parentElement;
    const sr = svg.getBoundingClientRect();
    if (host) {
      const hr = host.getBoundingClientRect();
      const cs = getComputedStyle(host);
      const [pl, pr, pt, pb] = [cs.paddingLeft, cs.paddingRight, cs.paddingTop, cs.paddingBottom].map((v) => parseFloat(v) || 0);
      const l = Math.max(0, sr.left - (hr.left + host.clientLeft + pl) + host.scrollLeft);
      const t = Math.max(0, sr.top - (hr.top + host.clientTop + pt) + host.scrollTop);
      base = { l, t, r: Math.max(0, host.clientWidth - pl - pr - sr.width - l), b: Math.max(0, host.clientHeight - pt - pb - sr.height - t) };
    } else base = { ...NONE };
  }
  const perMm = svg.getBoundingClientRect().width / (svg.viewBox.baseVal.width || 1);
  const px = (mm: number, b: number) => `${Math.round(Math.max(b, mm * perMm))}px`;
  // CSSOM-stil er tillatt av sikkerhetssperren
  svg.style.margin = `${px(room.t, base.t)} ${px(room.r, base.r)} ${px(room.b, base.b)} ${px(room.l, base.l)}`;
}
