/* Fire mode tables in the elevation analysis sidebar. One set per document. */
import { DB, save } from '../state';
import { $, esc } from '../lib/dom';
import { GENERIC, modeRows, type FireModes, type ModeKey, type ModeRow } from '../analysis/firemodes';

const NAMES: Record<ModeKey, string> = { hi: 'High', lo: 'Low' };
const COLS: (keyof ModeRow)[] = ['km', 'tof', 'cc'];

const fm = (): FireModes => (DB.fire || (DB.fire = { lo: null, hi: null }));

export function fmEditor(): void {
  const box = $('ed-fm');
  let anyGen = false;
  box.innerHTML = (['hi', 'lo'] as ModeKey[]).map(k => {
    const u = fm()[k], { generic } = modeRows(fm(), k), rows = generic ? GENERIC[k] : (u || []);
    anyGen = anyGen || generic;
    return `<div class="card fm${generic ? ' gen' : ''}" data-m="${k}">
    <div class="r"><span class="k">${NAMES[k]}</span>${generic ? '<span class="fmstar">*</span>' : ''}<span style="flex:1"></span>${generic ? '' : '<button data-fmreset>Generic</button>'}</div>
    <table><tr><th>KM</th><th>TOF SEC</th><th>CC FT</th><th></th></tr>${rows.map((r, i) => `<tr data-i="${i}">${COLS.map(c => `<td><input data-c="${c}" value="${r[c] == null || !Number.isFinite(r[c]) ? '' : r[c]}"></td>`).join('')}<td><button class="x" data-fmdel title="Delete">&times;</button></td></tr>`).join('')}</table>
    <div class="r"><button data-fmadd>+ Row</button></div></div>`;
  }).join('') + (anyGen ? `<p class="fmnote">* Filler data</p>` : '');
}

/** Rows to edit: a generic table becomes the user's own copy on the first edit. */
function own(k: ModeKey): ModeRow[] {
  const f = fm(), { generic } = modeRows(f, k);
  if (generic || !f[k]) f[k] = GENERIC[k].map(r => ({ ...r }));
  return f[k]!;
}

export function initFireModes(redraw: () => void): void {
  const done = () => { save(); fmEditor(); redraw(); };
  $('ed-fm').addEventListener('change', e => {
    const t = e.target as HTMLInputElement, m = (t.closest('[data-m]') as HTMLElement | null)?.dataset.m as ModeKey | undefined, tr = t.closest('tr[data-i]') as HTMLElement | null;
    if (!m || !tr || !t.dataset.c) return;
    const was = modeRows(fm(), m).generic, rows = own(m), r = rows[+tr.dataset.i!];
    if (!r) return;
    const v = t.value.trim() === '' ? NaN : +t.value;
    (r as unknown as Record<string, number | null>)[t.dataset.c] = Number.isFinite(v) ? v : null;
    if (was || modeRows(fm(), m).generic) done();
    else { save(); redraw(); }
  });
  $('ed-fm').addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null, m = (b?.closest('[data-m]') as HTMLElement | null)?.dataset.m as ModeKey | undefined;
    if (!b || !m) return;
    if (b.hasAttribute('data-fmreset')) fm()[m] = null;
    else if (b.hasAttribute('data-fmadd')) { const rows = own(m), l = rows[rows.length - 1]; rows.push({ km: l ? l.km + 1 : 1, tof: NaN, cc: NaN }); }
    else if (b.hasAttribute('data-fmdel')) {
      const rows = own(m), i = +(b.closest('tr[data-i]') as HTMLElement).dataset.i!;
      rows.splice(i, 1);
      if (!rows.length) fm()[m] = null;
    } else return;
    done();
  });
}
