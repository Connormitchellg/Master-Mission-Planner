/* Side-panel editors for the comm card, altitude stack, TPL, data block and mag var. */
import { S, save } from '../state';
import { $, esc } from '../lib/dom';
import { magvarAt } from '../lib/magvar';
import { fc, renderAll } from './page';
import { renderTables } from './tables';
import { settle } from './blocks';
import { ptEditor } from './overlayEditor';

const HEADS: Record<string, string[]> = { comm: ['BTN', 'AGENCY', 'C/S', 'FREQ', 'COLOR'], stack: ['ALT', 'WHO'] };

function gridEditor(k: string): void {
  const t = $('ed-' + k), rows: string[][] = S[k];
  t.innerHTML = `<tr>${HEADS[k].map(h => `<th>${h}</th>`).join('')}<th></th></tr>`
    + rows.map((r, i) => `<tr>${r.map((v, j) => `<td><input data-k="${k}" data-r="${i}" data-c="${j}" value="${esc(v)}"></td>`).join('')}<td class="x"><button data-del="${k}" data-r="${i}" title="Remove row">&times;</button></td></tr>`).join('');
  $('ct-' + k).textContent = rows.length + ' rows';
}

export function buildEditors(): void {
  gridEditor('comm'); gridEditor('stack');
  $<HTMLTextAreaElement>('ed-tpl').value = S.tpl;
  for (const f of ['oca', 'zoom', 'cntr', 'bingo', 'ver']) $('d-' + f).value = S.data[f] || '';
  $('mvover').checked = S.mvOver;
  $('mvval').disabled = !S.mvOver;
  $('mvval').value = S.mvVal;
  ptEditor();
}

export function initEditors(): void {
  document.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.k && t.dataset.r !== undefined) { S[t.dataset.k][+t.dataset.r][+t.dataset.c!] = t.value; save(); renderAll(); }
    else if (t.id === 'ed-tpl') { S.tpl = t.value; save(); renderAll(); }
    else if (t.id && t.id.startsWith('d-')) { S.data[t.id.slice(2)] = t.value; save(); renderAll(); }
    else if (t.id === 'mvval') { S.mvVal = t.value; save(); renderAll(); }
  });
  document.addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const a = tg.closest('[data-add]') as HTMLElement | null, d = tg.closest('[data-del]') as HTMLElement | null;
    if (a) { const k = a.dataset.add!; S[k].push(HEADS[k].map(() => '')); save(); gridEditor(k); renderAll(); }
    if (d) { const k = d.dataset.del!; S[k].splice(+d.dataset.r!, 1); save(); gridEditor(k); renderAll(); }
  });
  $('mvover').onchange = e => {
    S.mvOver = (e.target as HTMLInputElement).checked;
    $('mvval').disabled = !S.mvOver;
    if (S.mvOver && S.mvVal === '') $('mvval').value = S.mvVal = magvarAt(fc![0], fc![1]).toFixed(1);
    save(); renderAll();
  };
  $('pw').onchange = e => { S.pw = +(e.target as HTMLSelectElement).value; save(); renderTables(); settle(); };
  $('pt').onchange = e => { S.pt = +(e.target as HTMLSelectElement).value; save(); renderTables(); settle(); };
}
