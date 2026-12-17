/* Fire mode presets in the elevation analysis sidebar. One library per document. */
import { DB, save } from '../state';
import { $, esc, uid } from '../lib/dom';
import { GENERIC_ID, fireLib, genericPreset, type FireMode, type FirePreset, type ModeRow } from '../analysis/firemodes';
import { Presets } from './presets';

const COLS: (keyof ModeRow)[] = ['km', 'tof', 'cc'];
const P = new Presets<FirePreset>(() => fireLib(DB), genericPreset, GENERIC_ID);
const num = (v: number) => v == null || !Number.isFinite(v) ? '' : String(v);

export function fmEditor(): void {
  const box = $('ed-fm'), p = P.cur();
  const anyGen = p.modes.some(m => m.gen);
  box.innerHTML = P.html() + p.modes.map((m, mi) => `<div class="card fm${m.gen ? ' gen' : ''}" data-m="${mi}">
    <div class="r"><input class="fmname" data-fm="name" value="${esc(m.name)}">${m.gen ? '<span class="fmstar">*</span>' : ''}<span style="flex:1"></span><button class="x" data-fm="mdel" title="Delete mode">&times;</button></div>
    <table><tr><th>KM</th><th>TOF SEC</th><th>CC FT</th><th></th></tr>${m.rows.map((r, i) => `<tr data-i="${i}">${COLS.map(c => `<td><input data-c="${c}" value="${num(r[c])}"></td>`).join('')}<td><button class="x" data-fm="rdel" title="Delete">&times;</button></td></tr>`).join('')}</table>
    <div class="r"><button data-fm="radd">+ Row</button><span style="flex:1"></span><label class="lb"><input type="checkbox" data-fm="move"${m.move ? ' checked' : ''}> Move in past max range</label></div></div>`).join('')
    + `<div class="btns"><button data-fm="madd">+ Mode</button></div>` + (anyGen ? `<p class="fmnote">* Filler data</p>` : '');
}

/** The mode to edit, in a preset the user owns. */
function mode(el: HTMLElement): FireMode | null {
  const c = el.closest('[data-m]') as HTMLElement | null;
  if (!c) return null;
  return P.own().modes[+c.dataset.m!] || null;
}

export function initFireModes(redraw: () => void): void {
  const done = () => { save(); fmEditor(); redraw(); };
  const box = $('ed-fm');
  box.addEventListener('change', e => {
    if (P.handle(e)) { done(); return; }
    const t = e.target as HTMLInputElement, built = P.isBuiltIn();
    if (t.dataset.fm === 'name') { const m = mode(t), n = t.value.trim(); if (m && n) m.name = n; done(); return; }
    if (t.dataset.fm === 'move') { const m = mode(t); if (m) m.move = t.checked; done(); return; }
    const tr = t.closest('tr[data-i]') as HTMLElement | null;
    if (!tr || !t.dataset.c) return;
    const m = mode(t), r = m && m.rows[+tr.dataset.i!];
    if (!m || !r) return;
    const v = t.value.trim() === '' ? NaN : +t.value;
    (r as unknown as Record<string, number>)[t.dataset.c] = v;
    const was = m.gen;
    m.gen = false;
    if (was || built) done();
    else { save(); redraw(); }
  });
  box.addEventListener('click', e => {
    if (P.handle(e)) { done(); return; }
    const b = (e.target as HTMLElement).closest('button') as HTMLButtonElement | null, k = b?.dataset.fm;
    if (!b || !k) return;
    if (k === 'madd') { const p = P.own(); p.modes.push({ id: uid(), name: `Mode ${p.modes.length + 1}`, rows: [{ km: 1, tof: NaN, cc: NaN }] }); }
    else if (k === 'mdel') {
      const c = b.closest('[data-m]') as HTMLElement, i = +c.dataset.m!, m = P.cur().modes[i];
      if (!m || !confirm(`Delete mode ${m.name}?`)) return;
      P.own().modes.splice(i, 1);
    } else if (k === 'radd') { const m = mode(b); if (!m) return; const l = m.rows[m.rows.length - 1]; m.rows.push({ km: l ? l.km + 1 : 1, tof: NaN, cc: NaN }); }
    else if (k === 'rdel') { const m = mode(b); if (!m) return; m.rows.splice(+(b.closest('tr[data-i]') as HTMLElement).dataset.i!, 1); m.gen = false; }
    else return;
    done();
  });
}
