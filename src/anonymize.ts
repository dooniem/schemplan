// Anonymisert kopi av planen: all tekst byttes med tilfeldige bokstaver av samme lengde, og bilder og logo
// byttes med grå plassholdere i samme størrelse. Datoer, farger, størrelser og plassering står urørt, så
// planen tegnes likt nok til at feil i oppsettet kan finnes igjen. Ingen DOM her; bilder lages av `deps`.
import type { PlanFile, PlanNote } from './format/types';

export interface AnonDeps {
  /** Plassholder for et bilde med gitt størrelse i piksler, som data-URL (PNG eller JPEG). */
  placeholder: (px: [number, number]) => string;
  /** Tegner en fritekst på nytt etter at teksten er byttet. */
  renderNote: (note: PlanNote) => { data: string; px: [number, number] };
  /** Tilfeldig tall i [0, 1). Ny verdi for hver kopi, så samme tekst ikke blir likt anonymisert to ganger. */
  random?: () => number;
  /** Bredde på tekst i skriften; med den blir ordene like brede som originalene. */
  widthOf?: WidthOf;
  /** Behold bilder, logo, eget merke og kommentarbilder som de er. Bare teksten byttes. */
  keepImages?: boolean;
}

/**
 * Bokstaver i tre breddeklasser, så en smal bokstav byttes med en smal og en bred med en bred.
 * Da blir teksten omtrent like bred, og bokser og callouts brytes nesten som i originalen.
 */
const NARROW = 'iltrfj';
const WIDE = 'mw';
const LOWER = 'eaonsdkgvpbhucyz';
const UPPER = 'ABCDEFGHKLNOPRSTUVYZ';
const pickFrom = (ch: string, r: () => number) => {
  const set = ch === ch.toLowerCase()
    ? NARROW.includes(ch) ? NARROW : WIDE.includes(ch) ? WIDE : LOWER
    : 'IJ'.includes(ch) ? 'IJ' : 'MW'.includes(ch) ? 'MW' : UPPER;
  return set[Math.floor(r() * set.length)];
};
/** Gjøremål i kommentarer («[ ]» og «[x]») og nøkler i parentes («(none)», «(ferie)») står som de er. */
const KEEP = /^\[[ xX]\]$/;
const isKey = (s: string) => /^\(.*\)$/.test(s);

/** FNV-1a, så samme tekst gir samme erstatning innen én kopi. */
function hash(s: string, salt: number): number {
  let h = (2166136261 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0;
  return h;
}

function rng(seed: number) {
  let s = seed >>> 0 || 1;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** Bytter tegnene i ett ord med tilfeldige av samme slag. Halve tegn (utenfor BMP) står, så lengden er lik. */
function scrambleWord(w: string, r: () => number): string {
  let t = '';
  for (const ch of w.split('')) {
    if (/\d/.test(ch)) t += String(Math.floor(r() * 10));
    else if (/[a-zA-Z]/.test(ch)) t += pickFrom(ch, r);
    else if (/\p{L}/u.test(ch)) t += pickFrom(ch === ch.toLowerCase() ? 'a' : 'A', r);
    else t += ch;
  }
  return t;
}

/** Bredde på tekst i skriften, i vilkårlig enhet. Brukes til å finne ord som er like brede som originalen. */
export type WidthOf = (s: string) => number;
/** Antall forsøk per ord på å treffe originalbredden. */
const TRIES = 200;

/**
 * Lager en funksjon som bytter bokstaver og sifre med tilfeldige av samme slag (stor/liten bokstav, siffer).
 * Mellomrom, tegnsetting, «|», «*» og linjeskift står, så linjer, ordlengder og lengden på teksten er de samme.
 * Med `widthOf` velges det av mange forsøk som er nærmest originalordet i bredde, så teksten brytes likt og
 * bokser og lanes får samme høyde. Lik tekst gir lik erstatning, så fagnavn og koblinger mellom tekster stemmer.
 */
export function scrambler(random: () => number = Math.random, widthOf?: WidthOf) {
  const salt = Math.floor(random() * 2 ** 32);
  const seen = new Map<string, string>();
  const used = new Set<string>();
  const word = (w: string, r: () => number) => {
    if (!widthOf) return scrambleWord(w, r);
    const target = widthOf(w);
    let best = '';
    let diff = Infinity;
    for (let i = 0; i < TRIES && diff > 1e-6; i++) {
      const c = scrambleWord(w, r);
      const d = Math.abs(widthOf(c) - target);
      if (d < diff) [best, diff] = [c, d];
    }
    return best;
  };
  return (s: string): string => {
    const hit = seen.get(s);
    if (hit !== undefined) return hit;
    let out = s;
    for (let n = 0; n < 20; n++) {
      const r = rng(hash(s, salt + n));
      out = s.replace(/\[[ xX]\]|[\p{L}\d]+/gu, (m) => (KEEP.test(m) ? m : word(m, r)));
      // To ulike tekster skal ikke bli like (fagnavn er nøkler); prøv på nytt med et annet frø
      if (!used.has(out) || out === s) break;
    }
    seen.set(s, out);
    used.add(out);
    return out;
  };
}

const mapKeys = <V>(rec: Record<string, V> | undefined, f: (k: string) => string) =>
  rec && Object.fromEntries(Object.entries(rec).map(([k, v]) => [f(k), v]));

/** Gjør planen anonym, på stedet. Bruk en kopi. */
export function anonymizePlan(p: PlanFile, deps: AnonDeps): PlanFile {
  const text = scrambler(deps.random, deps.widthOf);
  const trade = (s: string) => (isKey(s) ? s : text(s));
  const opt = (s: string | undefined) => (s === undefined ? s : text(s));
  const lay = p.plan.layout;

  p.anonymized = true;
  p.plan.title = text(p.plan.title);
  if (p.plan.baseline) p.plan.baseline.name = text(p.plan.baseline.name);
  lay.title = opt(lay.title);
  lay.headerRight = opt(lay.headerRight);
  if (lay.revision?.text !== undefined) lay.revision.text = text(lay.revision.text);

  // Fagnavn er nøkler flere steder; alle byttes med samme navn
  for (const c of p.colors) c.name = trade(c.name);
  lay.tradeColors = mapKeys(lay.tradeColors, trade);
  lay.innerEdge = mapKeys(lay.innerEdge, trade);
  lay.appTrades = lay.appTrades?.map(trade);
  lay.legendItems = mapKeys(lay.legendItems, trade);
  for (const v of Object.values(lay.legendItems ?? {})) if (v.text !== undefined) v.text = text(v.text);
  for (const t of p.tasks) {
    t.name = text(t.name);
    if (t.trade !== null) t.trade = trade(t.trade);
  }

  for (const g of lay.laneGroups ?? []) g.name = text(g.name);
  for (const v of lay.views ?? []) v.name = text(v.name);
  for (const l of p.lanes) {
    l.name = text(l.name);
    if (l.original) l.original.name = text(l.original.name);
    for (const b of l.boxes) {
      b.text = text(b.text);
      if (b.original) b.original.text = text(b.original.text);
      if (b.trade !== undefined) b.trade = trade(b.trade);
      if (b.resolved) b.resolved.trade = trade(b.resolved.trade);
      if (b.comment) {
        if (b.comment.text !== undefined) b.comment.text = text(b.comment.text);
        if (!deps.keepImages) for (const im of b.comment.images ?? []) im.data = deps.placeholder([im.w, im.h]);
      }
    }
  }

  if (lay.logo && !deps.keepImages) {
    const w = 400;
    lay.logo = { ...lay.logo, data: deps.placeholder([w, Math.max(1, Math.round(w / lay.logo.aspect))]) };
  }
  if (lay.customMark) lay.customMark = { name: text(lay.customMark.name), image: deps.keepImages ? lay.customMark.image : deps.placeholder([64, 64]) };

  for (const im of lay.images ?? []) {
    if (im.note) {
      // Friteksten tegnes på nytt med den nye teksten; midten og skriftstørrelsen står
      im.note = { ...im.note, text: text(im.note.text) };
      const r = deps.renderNote(im.note);
      const k = im.w / im.px[0];
      Object.assign(im, { data: r.data, px: r.px, w: r.px[0] * k, h: r.px[1] * k });
    } else if (!deps.keepImages) im.data = deps.placeholder(im.px);
  }
  return p;
}

