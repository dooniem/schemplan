// Baseline-fokus: boksene dempes og baseline tegnes kraftig i boksens farge, med avviket i rødt og
// grønt, så det er lett å se hvordan planen står mot baseline. Bare på skjermen, aldri på arket eller
// i PDF-en (tegnes som edit-overlay, og dempingen er CSS på skjermen).
import type { Layout } from './layout/layout';
import { drawBaseline } from './render/baseline';

const NS = 'http://www.w3.org/2000/svg';

export interface BaselineFocus {
  readonly on: boolean;
  set(on: boolean): void;
  afterDraw(svg: SVGSVGElement, layout: Layout): void;
}

export function createBaselineFocus(host: HTMLElement, bar: HTMLElement, onChange: (on: boolean) => void): BaselineFocus {
  let on = false;
  let svg: SVGSVGElement | null = null;
  let L: Layout | null = null;

  const paint = () => {
    svg?.querySelectorAll('g.baseline-focus').forEach((g) => g.remove());
    const show = on && !!L?.progress.some((m) => m.base);
    host.classList.toggle('baseline-focus', show);
    bar.hidden = !show;
    if (!show || !svg || !L) return;
    const g = document.createElementNS(NS, 'g');
    g.setAttribute('class', 'edit-overlay baseline-focus');
    g.setAttribute('pointer-events', 'none');
    for (const m of L.progress) if (m.base) drawBaseline(m, g, L.baselineStyle, true);
    svg.append(g);
  };

  bar.querySelector('button')?.addEventListener('click', () => api.set(false));
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && on && !(e.target as HTMLElement).matches?.('input, textarea, select')) api.set(false);
  });

  const api: BaselineFocus = {
    get on() {
      return on;
    },
    set(v) {
      if (v === on) return;
      on = v;
      paint();
      onChange(on);
    },
    afterDraw(s, layout) {
      svg = s;
      L = layout;
      // Uten baseline på arket er det ingenting å fokusere på
      if (on && !layout.progress.some((m) => m.base)) on = false;
      paint();
    },
  };
  return api;
}
