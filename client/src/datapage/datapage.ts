/* Data page: the mission's brief data in briefing-guide order. Every fill spot edits the same record
   the map and OAD draw from, so changes here show on the map and every slide, and the other way round. */
import { S, DB, STD, isStd, curM, save } from '../state';
import { $, esc, flash, uid, show } from '../lib/dom';
import { gridOf } from '../lib/mgrs';
import type { LocalPoint, OverlayLine, OverlayPoint, Slide } from '../data/types';
import {
  BRIEF, LISTS, FIELDS, isList, getField, setField, listItems, getCell, setCell, addItem, removeItem, itemId, readGrid, POINT_NAMES,
  type ColDef, type FieldDef, type Item, type ListDef,
} from '../data/brief';
import { fetchElev } from '../oad/overlayEditor';
import { GEN_TPL, isGenStack } from '../data/defaults';
import { exportDocx, docxXml, parseDocx, applyDocx } from '../io/docx';


/** Reference point for short grids: the open OAD, else the newest OAD, else the map center. */
export function nearPoint(): [number, number] | null {
  if (S.frame && S.frame.c) return S.frame.c;
  const o = [...((S.slides || []) as Slide[])].reverse().find(s => s.type === 'oad' && s.frame);
  return o ? o.frame!.c : (S.center || null);
}

const LOCAL_ID = 'local';
const LOCAL_TYPES: LocalPoint['type'][] = ['Airfield', 'Military airfield', 'LZ', 'FARP', 'Other'];

/** Badge on list entries the mission took from its master mission when it was created. */
const fmHtml = (it: Item): string => !isStd() && !Array.isArray(it) && (it as { fm?: unknown }).fm ? '<span class="fm" title="From master mission">Master</span>' : '';

/** Names offered in Route / IP and HA / BP cells. */
function refLists(): string {
  const pts = (S.points || []) as OverlayPoint[], lns = (S.lines || []) as OverlayLine[];
  const opt = (a: string[]) => [...new Set(a.filter(Boolean))].map(n => `<option value="${esc(n)}">`).join('');
  return `<datalist id="dl-route">${opt([...lns.filter(l => l.kind === 'route').map(l => l.name), ...pts.filter(p => p.kind === 'IP').map(p => p.name)])}</datalist>`
    + `<datalist id="dl-acm">${opt(pts.filter(p => p.kind === 'HA' || p.kind === 'BP').map(p => p.name))}</datalist>`;
}

function fieldHtml(f: FieldDef): string {
  const v = getField(S as any, f), a = `data-f="${f.id}"`;
  let inp: string;
  if (f.type === 'area') inp = `<textarea ${a} rows="${Math.min(8, Math.max(2, v.split('\n').length))}">${esc(v)}</textarea>`;
  else if (f.type === 'enum') inp = `<select ${a}><option value=""></option>${f.opts!.map(o => `<option ${o === v ? 'selected' : ''}>${esc(o)}</option>`).join('')}</select>`;
  else if (f.type === 'date') inp = `<input type="date" ${a} value="${esc(v)}">`;
  else inp = `<input ${a} value="${esc(v)}"${f.type === 'time' ? ' placeholder="HHMM" class="tm"' : ''}>`;
  return `<div class="df${f.type === 'area' ? ' wide' : ''}"><label>${esc(f.label)}</label>${inp}</div>`;
}

function cellHtml(L: ListDef, it: Item, c: ColDef, id: string): string {
  const v = getCell(L, it, c, S as any), a = `data-l="${L.id}" data-i="${esc(id)}" data-c="${c.id}"`;
  if (c.type === 'enum') {
    const names = L.src.k === 'points' && c.id === 'kind' ? POINT_NAMES : null;
    return `<select ${a}>${L.src.k === 'rows' && !c.def ? '<option value=""></option>' : ''}${c.opts!.map(o => `<option value="${esc(o)}" ${o === v ? 'selected' : ''}>${esc(names ? names[o] : o)}</option>`).join('')}</select>`;
  }
  if (c.type === 'grids') return `<textarea class="mono" ${a} rows="${Math.max(2, v.split('\n').length)}">${esc(v)}</textarea>`;
  if (c.type === 'windows') return `<textarea class="mono" ${a} rows="${Math.max(2, v.split('\n').length)}" placeholder="2100-2200 CAS">${esc(v)}</textarea>`;
  if (c.ref) return `<input ${a} value="${esc(v)}" list="dl-${c.ref}">`;
  const cls = c.type === 'grid' ? 'mono' + (L.src.k === 'points' && !v ? ' need' : '') : '';
  return `<input ${a} value="${esc(v)}"${cls ? ` class="${cls}"` : ''}${c.type === 'grid' ? ' placeholder="Grid"' : ''}>`;
}

function listHtml(L: ListDef): string {
  if (L.cards) return cardsHtml(L);
  const its = listItems(S as any, L);
  return `<div class="dl" data-list="${L.id}"><div class="dlh"><b>${esc(L.label)}</b><span class="ct">${its.length || ''}</span></div>
    <table class="dt"><thead><tr>${L.cols.map(c => `<th>${esc(c.label)}</th>`).join('')}<th></th></tr></thead><tbody>
    ${its.map(it => { const id = itemId(S as any, L, it); return `<tr data-row="${esc(id)}">${L.cols.map(c => `<td class="c-${c.type}">${cellHtml(L, it, c, id)}</td>`).join('')}<td class="x">${fmHtml(it)}<button data-rdel="${L.id}" data-i="${esc(id)}" title="Remove">&times;</button></td></tr>`; }).join('')}
    </tbody></table><button class="dadd" data-radd="${L.id}">+ Add ${esc(L.item)}</button></div>`;
}

/** A list edited as cards, one group per option of the group column (air assets: tasked, contingency). */
function cardsHtml(L: ListDef): string {
  const its = listItems(S as any, L), g = L.cols.find(c => c.id === L.cards!.group)!;
  const groups = g.opts!.map(o => {
    const mine = its.filter(it => getCell(L, it, g) === o);
    const cards = mine.map(it => {
      const id = itemId(S as any, L, it);
      return `<div class="dcard" data-row="${esc(id)}"><div class="dch">${fmHtml(it)}<button data-rdel="${L.id}" data-i="${esc(id)}" title="Remove">&times;</button></div>
        <div class="dcg">${L.cols.map(c => `<div class="dcf c-${c.type}${c.type === 'windows' || c.id === 'ord' || c.id === 'cap' ? ' wide' : ''}"><label>${esc(c.label)}</label>${cellHtml(L, it, c, id)}</div>`).join('')}</div></div>`;
    }).join('');
    return `<div class="dcgrp"><div class="dcgh">${esc(o)}<span class="ct">${mine.length || ''}</span></div>${cards}<button class="dadd" data-radd="${L.id}" data-rv="${esc(o)}">+ Add ${esc(o.toLowerCase())} ${esc(L.item)}</button></div>`;
  }).join('');
  return `<div class="dl dlc" data-list="${L.id}"><div class="dlh"><b>${esc(L.label)}</b><span class="ct">${its.length || ''}</span></div>${groups}</div>`;
}

function sectionHtml(sec: typeof BRIEF[number]): string {
  let o = `<section class="dsec" id="ds-${sec.id}"><h2>${esc(sec.title)}</h2>`, fields: string[] = [];
  const flush = () => { if (fields.length) o += `<div class="dg">${fields.join('')}</div>`; fields = []; };
  for (const it of sec.items) {
    if (isList(it)) { flush(); o += listHtml(it); } else fields.push(fieldHtml(it));
  }
  flush();
  return o + '</section>';
}

function localHtml(): string {
  const L = DB.local || [];
  return `<section class="dsec" id="ds-${LOCAL_ID}"><h2>Local points</h2><div class="dsub">All master missions</div>
    <div class="dl"><table class="dt"><thead><tr><th>Ident</th><th>Name</th><th>Type</th><th>Grid</th><th>Elev ft</th><th>Notes</th><th></th></tr></thead><tbody>
    ${L.map(a => `<tr data-row="${a.id}"><td><input data-lp="${a.id}" data-c="ident" value="${esc(a.ident)}" style="width:64px"></td><td><input data-lp="${a.id}" data-c="name" value="${esc(a.name)}"></td>
      <td><select data-lp="${a.id}" data-c="type">${LOCAL_TYPES.map(t => `<option ${t === a.type ? 'selected' : ''}>${t}</option>`).join('')}</select></td>
      <td class="c-grid"><input class="mono" data-lp="${a.id}" data-c="grid" value="${Number.isFinite(a.lat) ? gridOf(a.lat, a.lon) : ''}"></td>
      <td><input data-lp="${a.id}" data-c="elev" value="${a.elev ?? ''}" style="width:64px"></td><td><input data-lp="${a.id}" data-c="notes" value="${esc(a.notes || '')}"></td>
      <td class="x"><button data-lpdel="${a.id}" title="Remove">&times;</button></td></tr>`).join('')}
    </tbody></table><button class="dadd" data-lpadd="1">+ Add local point</button></div></section>`;
}

export function renderData(): void {
  if (document.body.classList.contains('lib')) {
    $('dtitle').textContent = 'Local points';
    $('dnav').innerHTML = '';
    $('dmain').innerHTML = localHtml();
    return;
  }
  $('dtitle').textContent = 'Mission data';
  $('dnav').innerHTML = BRIEF.map(s => `<a href="#" data-go="${s.id}">${esc(s.title)}</a>`).join('');
  const st = $('dmain').scrollTop;
  $('dmain').innerHTML = refLists() + BRIEF.map(sectionHtml).join('');
  $('dmain').scrollTop = st;
  genMark();
}

/** Marks the altitude stack and TPL while they hold the generic filler content. */
function genMark(): void {
  document.querySelector('#dmain .dl[data-list="stack"]')?.classList.toggle('gen', isGenStack(S.stack));
  document.querySelector('#dmain [data-f="tpl"]')?.closest('.df')?.classList.toggle('gen', S.tpl === GEN_TPL);
}

function renderList(id: string): void {
  const el = document.querySelector(`#dmain .dl[data-list="${id}"]`);
  if (el) el.outerHTML = listHtml(LISTS[id]);
  genMark();
}

const findItem = (L: ListDef, id: string): Item | undefined => listItems(S as any, L).find(it => itemId(S as any, L, it) === id);

/** Opens the Data page. */
export function openData(): void {
  renderData();
  show('data');
}

/** Opens the local points library: one list for all master missions. */
export function openLibrary(): void {
  renderData();
  show('data');
}

/** Elevation arrived for a point: update its cell if the page shows it. */
function elevCell(id: string): void {
  const p = (S.points as OverlayPoint[]).find(q => q.id === id);
  if (!p) return;
  document.querySelectorAll<HTMLInputElement>(`#dmain [data-i="${id}"][data-c="elev"]`).forEach(i => { if (document.activeElement !== i) i.value = typeof p.elev === 'number' ? String(p.elev) : ''; });
}

function cellEdit(t: HTMLInputElement, commit: boolean): void {
  const L = LISTS[t.dataset.l!], c = L.cols.find(x => x.id === t.dataset.c)!, it = findItem(L, t.dataset.i!);
  if (!it) return;
  const deferred = c.type === 'grid' || c.type === 'grids' || c.type === 'enum' || (L.src.k !== 'rows' && L.src.k !== 'grid' && (c.id === 'name' || c.id === 'num' || c.id === 'size'));
  if (deferred !== commit) return;
  const r = setCell(L, it, c, t.value, nearPoint(), S as any, uid);
  if (!r.ok) { flash(r.err || 'Invalid value.'); t.value = getCell(L, it, c, S as any); return; }
  if (commit && (c.type !== 'grids' || r.made)) t.value = getCell(L, it, c, S as any);
  if (r.made && r.made.length) { for (const p of r.made) fetchElev(p); renderList('points'); }
  if (r.moved && L.src.k === 'points') { const p = it as OverlayPoint; t.classList.toggle('need', !Number.isFinite(p.lat)); if (Number.isFinite(p.lat)) fetchElev(p); }
  save();
  if (c.id === 'kind' || (L.cards && c.id === L.cards.group)) renderList(L.id);
}

const scopeTitle = (): string => isStd() ? (STD().name || 'Master mission') : (curM().name || 'Mission');

function exportWord(): void {
  save();
  const bytes = exportDocx(S as any, scopeTitle());
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  a.download = scopeTitle().replace(/[\\/:*?"<>|]+/g, '_') + ' brief data.docx';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function importWord(f: File): Promise<void> {
  let parsed;
  try {
    const xml = docxXml(new Uint8Array(await f.arrayBuffer()));
    parsed = parseDocx(new DOMParser().parseFromString(xml, 'application/xml'));
  } catch (e) { flash('Import failed: ' + (e as Error).message); return; }
  const nl = Object.keys(parsed.lists).length, nf = Object.keys(parsed.fields).length;
  if (!nl && !nf) { flash('No brief data fields in file.'); return; }
  if (!confirm(`Replace the brief data of ${scopeTitle()} with the file?`)) return;
  const r = applyDocx(S as any, parsed, nearPoint(), uid);
  for (const p of r.moved) if (Number.isFinite((p as OverlayPoint).lat)) fetchElev(p as OverlayPoint);
  save();
  renderData();
  flash(r.errors.length ? `Imported. Not read: ${r.errors.slice(0, 4).join('; ')}${r.errors.length > 4 ? ` (+${r.errors.length - 4})` : ''}` : `Imported ${r.fields} fields, ${r.items} list entries.`);
}

export function initData(): void {
  $('dio').innerHTML = '<button id="dwexp">Export Word</button><button id="dwimp">Import Word</button><input type="file" id="dwfile" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>';
  $('dwexp').onclick = exportWord;
  $('dwimp').onclick = () => $('dwfile').click();
  $('dwfile').onchange = () => { const f = $<HTMLInputElement>('dwfile').files?.[0]; $('dwfile').value = ''; if (f) void importWord(f); };
  document.addEventListener('mmp:elev', e => elevCell((e as CustomEvent<string>).detail));
  $('dnav').addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest('[data-go]') as HTMLElement | null;
    if (!a) return;
    e.preventDefault();
    document.getElementById('ds-' + a.dataset.go)?.scrollIntoView({ block: 'start' });
  });
  const m = $('dmain');
  m.addEventListener('input', e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.f) {
      setField(S as any, FIELDS[t.dataset.f], t.value);
      if (t instanceof HTMLTextAreaElement) t.rows = Math.min(8, Math.max(2, t.value.split('\n').length));
      save(); genMark();
    } else if (t.dataset.l) { cellEdit(t, false); genMark(); }
    else if (t.dataset.lp) localEdit(t, false);
  });
  m.addEventListener('change', e => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.l) { cellEdit(t, true); genMark(); }
    else if (t.dataset.lp) localEdit(t, true);
  });
  m.addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const a = tg.closest('[data-radd]') as HTMLElement | null, d = tg.closest('[data-rdel]') as HTMLElement | null;
    if (a) {
      const L = LISTS[a.dataset.radd!], it = addItem(S as any, L, uid());
      if (L.cards && a.dataset.rv) (it as Record<string, string>)[L.cards.group] = a.dataset.rv;
      save(); renderList(L.id);
      const rows = document.querySelectorAll(`#dmain .dl[data-list="${L.id}"] [data-row="${esc(itemId(S as any, L, it))}"]`);
      (rows[0]?.querySelector('input:not([data-c="' + (L.cards?.group || '') + '"]),textarea') as HTMLElement | null)?.focus();
    }
    if (d) {
      const L = LISTS[d.dataset.rdel!], it = findItem(L, d.dataset.i!);
      if (!it) return;
      removeItem(S as any, L, it);
      save(); renderList(L.id);
    }
    if (tg.closest('[data-lpadd]')) {
      (DB.local || (DB.local = [])).push({ id: uid(), ident: '', name: '', type: 'Other', lat: NaN, lon: NaN, elev: null });
      save(); renderData();
    }
    const lp = tg.closest('[data-lpdel]') as HTMLElement | null;
    if (lp) { DB.local = (DB.local || []).filter(x => x.id !== lp.dataset.lpdel); save(); renderData(); }
  });
}

function localEdit(t: HTMLInputElement, commit: boolean): void {
  const a = (DB.local || []).find(x => x.id === t.dataset.lp), c = t.dataset.c!;
  if (!a) return;
  if ((c === 'grid' || c === 'type' || c === 'elev') !== commit) return;
  if (c === 'grid') {
    const r = readGrid(t.value, nearPoint());
    if (!r && t.value.trim()) { flash('Invalid grid.'); t.value = Number.isFinite(a.lat) ? gridOf(a.lat, a.lon) : ''; return; }
    a.lat = r ? r[0] : NaN; a.lon = r ? r[1] : NaN;
    if (r) t.value = gridOf(r[0], r[1]);
  } else if (c === 'elev') { const n = parseFloat(t.value); a.elev = isNaN(n) ? null : Math.round(n); }
  else if (c === 'type') a.type = t.value as LocalPoint['type'];
  else (a as any)[c] = c === 'ident' ? t.value.toUpperCase() : t.value;
  save();
}
