// Visninger i toppmenyen: velg hvilke lanes som tegnes, lag visninger for hånd, per lane eller
// per lanegruppe, og bla mellom dem. Menyen bygges på nytt hver gang noe endres.
import type { PlanFile, PlanView } from './format/types';
import { plainText } from './format/text';
import { icon } from './ctxmenu';
import { addView, addViewPerGroup, addViewPerLane, findView, groupCount, removeView, stepView, updateView, usableViews, viewLanes, viewsOf } from './views';

interface Deps {
  plan: () => PlanFile | null;
  /** Visningen som vises nå, eller null for hele planen. */
  active: () => string | null;
  setActive: (id: string | null) => void;
  /** Kalles etter at visningene er endret, så planen tegnes på nytt. */
  changed: () => void;
}

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;
const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
};
const laneName = (s: string) => plainText(s) || 'Lane uten navn';
const lanesText = (n: number) => (n === 1 ? '1 lane' : `${n} lanes`);

export function setupViewsMenu(d: Deps): { sync: () => void; step: (dir: -1 | 1) => void } {
  const menu = $<HTMLElement>('#menu-views');
  const btn = $<HTMLButtonElement>('#views-menu');
  /** Visningen som endres i skjemaet, 'new' for en ny, eller null når listen vises. */
  let editing: string | 'new' | null = null;
  /** Visningen som venter på at slettingen bekreftes. */
  let confirmDelete: string | null = null;
  let note = '';

  const pmItem = (title: string, desc: string, ico: Parameters<typeof icon>[0], onClick: () => void, disabled = false, keepOpen = false) => {
    const b = h('button', 'pm-item');
    if (keepOpen) b.dataset.keepOpen = '';
    b.type = 'button';
    b.disabled = disabled;
    const t = h('span', 'pm-text');
    t.append(h('strong', undefined, title), h('span', 'pm-desc', desc));
    b.append(icon(ico), t);
    b.addEventListener('click', onClick);
    return b;
  };
  const iconBtn = (ico: Parameters<typeof icon>[0], label: string, onClick: () => void, disabled = false) => {
    const b = h('button', 'vw-ico');
    b.type = 'button';
    b.title = label;
    b.setAttribute('aria-label', label);
    b.disabled = disabled;
    b.append(icon(ico, 'ico'));
    b.addEventListener('click', onClick);
    return b;
  };

  const show = (id: string | null) => {
    d.setActive(id);
    confirmDelete = null;
    sync();
  };

  function listView(p: PlanFile) {
    const views = viewsOf(p);
    const active = d.active();
    const head = h('div', 'pm-group vw-head');
    head.append(h('strong', undefined, 'Visninger'));
    head.append(
      h('small', undefined, views.length
        ? 'Velg hvilke lanes som tegnes. Planen selv endres ikke, og Lagre PDF for deling tar med visningen som vises.'
        : 'En visning er et utvalg av lanes med et navn, f.eks. ett område. Lag dem her, så kan du bla mellom dem og lagre én PDF for hver.'),
    );
    const list = h('div', 'pm-group vw-list');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', 'Velg visning');
    const all = pmItem('Hele planen', lanesText(p.lanes.filter((l) => l.shown && !l.hidden).length), 'lane', () => show(null));
    all.setAttribute('aria-pressed', String(!active));
    list.append(all);
    views.forEach((v, i) => {
      const ids = viewLanes(p, v);
      const names = ids.map((id) => laneName(p.lanes.find((l) => l.id === id)!.name));
      const row = h('div', 'vw-row');
      if (confirmDelete === v.id) {
        row.classList.add('vw-confirm');
        const q = h('span', 'vw-q', `Slette «${plainText(v.name) || 'visning'}»?`);
        const yes = h('button', 'button small danger', 'Slett visningen');
        yes.type = 'button';
        yes.addEventListener('click', () => {
          if (d.active() === v.id) d.setActive(null);
          removeView(p, v.id);
          confirmDelete = null;
          d.changed();
        });
        const no = h('button', 'button small', 'Avbryt');
        no.type = 'button';
        no.addEventListener('click', () => {
          confirmDelete = null;
          sync();
        });
        row.append(q, yes, no);
        list.append(row);
        return;
      }
      const item = pmItem(plainText(v.name) || 'Visning uten navn', ids.length ? `${lanesText(ids.length)}: ${names.join(', ')}` : 'Ingen av lanene finnes lenger', 'show', () => show(v.id), !ids.length);
      item.setAttribute('aria-pressed', String(active === v.id));
      const tools = h('span', 'vw-tools');
      tools.append(
        iconBtn('up', 'Flytt opp. Rekkefølgen er også rekkefølgen i PDF-ene.', () => {
          stepView(p, v.id, -1);
          d.changed();
        }, i === 0),
        iconBtn('down', 'Flytt ned', () => {
          stepView(p, v.id, 1);
          d.changed();
        }, i === views.length - 1),
        iconBtn('pencil', 'Endre navn og lanes', () => {
          editing = v.id;
          sync();
        }),
        iconBtn('trash', 'Slett visningen', () => {
          confirmDelete = v.id;
          sync();
        }),
      );
      row.append(item, tools);
      list.append(row);
    });
    const make = h('div', 'pm-group');
    make.setAttribute('role', 'group');
    const groups = groupCount(p);
    const made = (n: number, what: string) => {
      note = n ? `La til ${n === 1 ? '1 visning' : `${n} visninger`}.` : `Alle ${what} har allerede en visning.`;
      d.changed();
    };
    make.append(
      pmItem('Ny visning …', 'Gi den et navn og kryss av lanene som skal være med.', 'plus', () => {
        editing = 'new';
        sync();
      }, false, true),
      pmItem('Én visning per lane', 'Lager en visning for hver lane, med lanens navn.', 'lane', () => made(addViewPerLane(p), 'lanene'), false, true),
      pmItem('Én visning per lanegruppe', groups ? `Lager en visning for hver av de ${groups} lanegruppene, med gruppens navn.` : 'Planen har ingen lanegrupper. Høyreklikk et lane-navn og velg «Grupper med …».', 'laneGroup', () => made(addViewPerGroup(p), 'lanegruppene'), !groups, true),
    );
    const parts: HTMLElement[] = [head, list, make];
    if (note) {
      const n = h('p', 'vw-note small', note);
      n.setAttribute('role', 'status');
      parts.push(n);
    }
    menu.replaceChildren(...parts);
  }

  function formView(p: PlanFile) {
    const v = editing === 'new' ? null : findView(p, editing);
    const form = h('form', 'vw-form');
    const head = h('div', 'pm-group vw-head');
    head.append(h('strong', undefined, v ? 'Endre visning' : 'Ny visning'));
    const nameLbl = h('label', 'vw-name');
    nameLbl.append(h('span', undefined, 'Navn'));
    const name = h('input');
    name.type = 'text';
    name.required = true;
    name.value = v?.name ?? `Visning ${viewsOf(p).length + 1}`;
    name.autocomplete = 'off';
    nameLbl.append(name);
    const lanes = h('fieldset', 'vw-lanes');
    lanes.append(h('legend', undefined, 'Lanes'));
    const want = new Set(v ? viewLanes(p, v) : []);
    const groups = p.plan.layout.laneGroups ?? [];
    for (const l of p.lanes.filter((x) => x.shown && !x.hidden)) {
      const row = h('label', 'vw-lane');
      const cb = h('input');
      cb.type = 'checkbox';
      cb.value = l.id;
      cb.checked = want.has(l.id);
      const g = groups.find((x) => x.lanes.includes(l.id));
      const txt = h('span', undefined, laneName(l.name));
      row.append(cb, txt);
      if (g) row.append(h('small', undefined, plainText(g.name)));
      lanes.append(row);
    }
    const err = h('p', 'vw-err small');
    err.setAttribute('role', 'alert');
    const actions = h('div', 'vw-actions');
    const ok = h('button', 'button primary small', v ? 'Lagre visningen' : 'Lag visningen');
    ok.type = 'submit';
    const cancel = h('button', 'button small', 'Avbryt');
    cancel.type = 'button';
    cancel.addEventListener('click', () => {
      editing = null;
      sync();
    });
    actions.append(cancel, ok);
    lanes.addEventListener('change', () => (err.textContent = ''));
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const picked = [...lanes.querySelectorAll<HTMLInputElement>('input:checked')].map((c) => c.value);
      if (!picked.length) {
        err.textContent = 'Kryss av minst én lane.';
        return;
      }
      const n = name.value.trim() || 'Visning';
      let id: string;
      if (v) {
        updateView(p, v.id, { name: n, lanes: picked });
        id = v.id;
      } else id = addView(p, n, picked).id;
      editing = null;
      note = '';
      // Den nye eller endrede visningen vises med en gang, så du ser hva du fikk
      d.setActive(id);
      d.changed();
    });
    const body = h('div', 'pm-group');
    body.append(nameLbl, lanes, err, actions);
    form.append(head, body);
    menu.replaceChildren(form);
    name.focus();
    name.select();
  }

  function sync() {
    const p = d.plan();
    btn.disabled = !p;
    const active = p ? findView(p, d.active()) : undefined;
    btn.classList.toggle('on', !!active);
    $('#views-label').textContent = active ? plainText(active.name) || 'Visning' : 'Visning';
    btn.title = active ? `Visning: ${plainText(active.name)}. Klikk for å velge en annen, eller hele planen.` : 'Vis bare noen lanes, f.eks. ett område, og lagre én PDF per visning';
    const usable = p ? usableViews(p) : [];
    $<HTMLElement>('#views-step').hidden = !active || usable.length < 2;
    if (!p) {
      menu.replaceChildren(h('p', 'vw-note small', 'Åpne en plan først.'));
      return;
    }
    if (editing && (editing === 'new' || findView(p, editing))) formView(p);
    else {
      editing = null;
      listView(p);
    }
  }

  /** Neste eller forrige visning, rundt i ring. */
  function step(dir: -1 | 1) {
    const p = d.plan();
    if (!p) return;
    const usable = usableViews(p);
    const i = usable.findIndex((v: PlanView) => v.id === d.active());
    if (i < 0 || usable.length < 2) return;
    d.setActive(usable[(i + dir + usable.length) % usable.length].id);
    sync();
  }

  menu.addEventListener('toggle', (e) => {
    if ((e as ToggleEvent).newState === 'closed') {
      editing = null;
      confirmDelete = null;
      note = '';
    }
    sync();
  });
  $<HTMLButtonElement>('#views-prev').addEventListener('click', () => step(-1));
  $<HTMLButtonElement>('#views-next').addEventListener('click', () => step(1));
  return { sync, step };
}
