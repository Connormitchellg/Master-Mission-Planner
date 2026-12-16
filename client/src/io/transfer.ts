/* Export the whole planner document to a file, and import one (including the single-file OAD Builder's export). */
import { DB, syncBack, replaceDoc } from '../state';
import { EXPORT_FORMAT, mergeDocs, parseImport } from '../data/migrate';
import { $, flash } from '../lib/dom';
import { refreshToggles } from '../oad/page';
import { renderStart, renderMBar } from '../slides/slides';
import { map } from '../map/viewer';

function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export function exportDoc(): void {
  syncBack();
  const d = new Date(), stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  download(`mission-planner-${stamp}.json`, JSON.stringify({ format: EXPORT_FORMAT, version: 1, exported: d.toISOString(), doc: DB }, null, 1));
}

async function importFile(f: File): Promise<void> {
  let inc;
  try { inc = parseImport(JSON.parse(await f.text())); } catch (e) { flash('Import failed: ' + (e as Error).message); return; }
  const missions = inc.masters.reduce((n, m) => n + m.missions.length, 0);
  if (!confirm(`Import ${inc.masters.length} master mission${inc.masters.length === 1 ? '' : 's'} and ${missions} mission${missions === 1 ? '' : 's'}?`)) return;
  syncBack();
  const r = mergeDocs(DB, inc);
  replaceDoc(r.doc);
  refreshToggles();
  renderStart();
  renderMBar();
  if (DB.view && DB.view.center) map.setView(DB.view.center, DB.view.zoom || map.getZoom(), { animate: false });
  flash(`Imported ${r.added + r.replaced} master mission${r.added + r.replaced === 1 ? '' : 's'}, ${r.missions} mission${r.missions === 1 ? '' : 's'}.`);
}

export function initTransfer(): void {
  $('dexport').onclick = exportDoc;
  $('dimport').onclick = () => $('dfile').click();
  $('dfile').onchange = () => {
    const f = $<HTMLInputElement>('dfile').files?.[0];
    $('dfile').value = '';
    if (f) void importFile(f);
  };
}
