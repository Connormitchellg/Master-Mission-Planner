/* Threat library presets in the Threat WEZ sidebar: lists of systems and WEZ ranges, grouped by named list.
   The built-in Generic preset holds four generic systems. One library per document. */
import { DB, save } from '../state';
import { $, esc, uid } from '../lib/dom';
import { TH_GENERIC, curThreats, genericThreats, presetRange, threatLib, type ThreatGroup, type ThreatPreset } from '../analysis/threats';
import { useThreats } from '../data/links';
import { Presets } from './presets';

const P = new Presets<ThreatPreset>(() => threatLib(DB), genericThreats, TH_GENERIC);

/** The threat preset in use. */
export const activeThreats = (): ThreatPreset => curThreats(DB ? threatLib(DB) : null);
/** WEZ range of a system in the preset in use, km. */
export const thRangeNow = (sys: string): number | null => presetRange(activeThreats(), sys);

/** Options for a system select. */
export function thOptions(sel: string | undefined): string {
  const p = activeThreats(), names = new Set(p.groups.flatMap(g => g.items.map(t => t.name)));
  const keep = sel && !names.has(sel) ? `<option selected>${esc(sel)}</option>` : '';
  return `<option value="">Custom</option>${keep}` + p.groups.filter(g => g.items.length).map(g => `<optgroup label="${esc(g.name)}">${g.items.map(t => `<option${sel === t.name ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</optgroup>`).join('');
}

/** Lists shown expanded, by index. */
const OPEN = new Set<number>();

export function thlEditor(): void {
  const box = document.getElementById('ed-thl');
  if (!box) return;
  const p = P.cur();
  box.innerHTML = P.html() + p.groups.map((g, gi) => `<div class="card fm thl" data-g="${gi}"><div class="r"><button class="x" data-th="tog" title="${OPEN.has(gi) ? 'Collapse' : 'Expand'}">${OPEN.has(gi) ? '&#9662;' : '&#9656;'}</button><input class="fmname" data-th="name" value="${esc(g.name)}"><span class="lb">${g.items.length}</span>${g.items.some(t => t.gen) ? '<span class="fmstar">*</span>' : ''}<span style="flex:1"></span><button class="x" data-th="gdel" title="Delete list">&times;</button></div>
    ${OPEN.has(gi) ? `<table><tr><th>SYSTEM</th><th>RANGE KM</th><th></th></tr>${g.items.map((t, i) => `<tr data-i="${i}"${t.gen ? ' class="gen"' : ''}><td><input data-c="name" value="${esc(t.name)}"></td><td><input data-c="km" value="${Number.isFinite(t.km) ? t.km : ''}"></td><td><button class="x" data-th="rdel" title="Delete">&times;</button></td></tr>`).join('')}</table>
    <div class="r"><button data-th="radd">+ System</button></div>` : ''}</div>`).join('')
    + `<div class="btns"><button data-th="gadd">+ List</button></div>` + (p.groups.some(g => g.items.some(t => t.gen)) ? `<p class="fmnote">* Filler data</p>` : '');
}

function group(el: HTMLElement): ThreatGroup | null {
  const c = el.closest('[data-g]') as HTMLElement | null;
  return c ? P.own().groups[+c.dataset.g!] || null : null;
}

export function initThreatLib(redraw: () => void): void {
  useThreats(activeThreats);
  const box = $('ed-thl');
  const done = () => { save(); thlEditor(); redraw(); };
  box.addEventListener('change', e => {
    if (P.handle(e)) { OPEN.clear(); done(); return; }
    const t = e.target as HTMLInputElement;
    if (t.dataset.th === 'name') { const g = group(t), n = t.value.trim(); if (g && n) g.name = n; done(); return; }
    const tr = t.closest('tr[data-i]') as HTMLElement | null;
    if (!tr || !t.dataset.c) return;
    const g = group(t), it = g && g.items[+tr.dataset.i!];
    if (!it) return;
    if (t.dataset.c === 'km') { const n = parseFloat(t.value); it.km = isNaN(n) ? NaN : n; delete it.gen; } else it.name = t.value.trim();
    done();
  });
  box.addEventListener('click', e => {
    if (P.handle(e)) { OPEN.clear(); done(); return; }
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null, k = b?.dataset.th;
    if (!b || !k) return;
    if (k === 'tog') { const i = +(b.closest('[data-g]') as HTMLElement).dataset.g!; if (OPEN.has(i)) OPEN.delete(i); else OPEN.add(i); thlEditor(); return; }
    if (k === 'gadd') { const p = P.own(); p.groups.push({ id: uid(), name: `List ${p.groups.length + 1}`, items: [] }); OPEN.add(p.groups.length - 1); }
    else if (k === 'gdel') {
      const i = +(b.closest('[data-g]') as HTMLElement).dataset.g!, g = P.cur().groups[i];
      if (!g || !confirm(`Delete list ${g.name}?`)) return;
      P.own().groups.splice(i, 1);
      OPEN.clear();
    } else if (k === 'radd') { const g = group(b); if (!g) return; g.items.push({ name: '', km: NaN }); }
    else if (k === 'rdel') { const g = group(b); if (!g) return; g.items.splice(+(b.closest('tr[data-i]') as HTMLElement).dataset.i!, 1); }
    else return;
    done();
  });
  thlEditor();
}
