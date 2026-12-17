/* OAD panel editors: data block display fields, mag var and grid digits. Comm card, stack and TPL are edited on the Data page. */
import { S, save } from '../state';
import { $ } from '../lib/dom';
import { magvarAt } from '../lib/magvar';
import { fc, renderAll } from './page';
import { renderTables } from './tables';
import { settle } from './blocks';
import { ptEditor } from './overlayEditor';

export function buildEditors(): void {
  for (const f of ['zoom', 'cntr', 'ver']) $('d-' + f).value = S.data[f] || '';
  $('mvover').checked = S.mvOver;
  $('mvval').disabled = !S.mvOver;
  $('mvval').value = S.mvVal;
  ptEditor();
}

export function initEditors(): void {
  document.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.id && t.id.startsWith('d-')) { S.data[t.id.slice(2)] = t.value; save(); renderAll(); }
    else if (t.id === 'mvval') { S.mvVal = t.value; save(); renderAll(); }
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
