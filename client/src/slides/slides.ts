/* Start page, master missions, missions and the slide bar. */
import { S, V, DB, STD, curM, isStd, loadScope, syncBack, save, slideNow, oadOf, syncFrame, curSlide } from '../state';
import { DEF, MK, INH } from '../data/defaults';
import { copyMission } from '../data/migrate';
import type { Scope, Slide } from '../data/types';
import { $, esc, flash, dc, uid, show } from '../lib/dom';
import { mgrsStr } from '../lib/mgrs';
import { scaleText } from '../lib/geo';
import { map, jumpTo, drawViewerGrid, showViewer } from '../map/viewer';
import { openOAD, applyVis, refreshToggles, renderAll } from '../oad/page';
import { buildEditors } from '../oad/editors';
import { drawElev, fpEditor } from './elevation';
import { hmEditor, drawHM } from '../oad/hamap';
import { vsEditor, VS_BANDS } from './coverage';
import { drawSlap, slapEditor, SLAP_DEF } from './slap';

const SLIDE_TYPES: Record<string, string> = { elev: 'Elevation analysis', los: 'LOS comms', wez: 'Threat WEZ', slap: 'SLAP' };

function newScope(base: Scope | null): Scope {
  const M: any = { id: uid() };
  for (const k of MK) M[k] = base ? (INH.includes(k) ? null : dc(base[k])) : dc(DEF[k]);
  /* a new mission starts with a copy of the master's overlays; after that the two are independent */
  M.points = base ? dc(base.points || []) : []; M.lines = base ? dc(base.lines || []) : [];
  M.slides = []; M.slide = null;
  return M;
}

export function setScope(cm: string, cur: string): void {
  syncBack();
  DB.cm = cm; DB.cur = cur;
  loadScope(); refreshToggles();
  V.sel = null;
  save(); renderMBar();
}

/** Loading or creating a mission always lands on the map page. */
export function openScope(): void {
  renderMBar();
  showViewer();
  const fr = [...(S.slides || [])].reverse().find((x: Slide) => x.type === 'oad') || (STD().slides || []).find(x => x.type === 'oad');
  if (fr && fr.frame) jumpTo(fr.frame.c, map.getZoom(), fr.frame.c);
}

export function renderStart(): void {
  const m = STD();
  $('smaster').innerHTML = DB.masters.map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join('') + `<option value="__new">+ Create new master mission…</option>`;
  $('smaster').value = m.id;
  $('smname').textContent = m.name || '';
  $('smlist').innerHTML = m.missions.length ? m.missions.map(x => `<div class="mrow2"><div><b>${esc(x.name)}</b><small>${(x.slides || []).length} slide${(x.slides || []).length === 1 ? '' : 's'}</small></div><button class="pri" data-mload="${x.id}">Load</button><button data-mren="${x.id}">Rename</button>${DB.masters.length > 1 ? `<select data-mcopy="${x.id}" title="Copy to master mission"><option value="">Copy to</option>${DB.masters.filter(o => o !== m).map(o => `<option value="${o.id}">${esc(o.name || '')}</option>`).join('')}</select>` : ''}<button data-mdel="${x.id}" title="Delete mission">&times;</button></div>`).join('') : '';
  $<HTMLButtonElement>('smdel').disabled = DB.masters.length < 2;
}

export function goHome(): void { syncBack(); save(); renderStart(); show('start'); }

export function renderMBar(): void {
  const scope = isStd() ? `${esc(STD().name)} <i>master</i>` : `${esc(STD().name)} <span>›</span> ${esc(curM().name)}`;
  $('scopename').innerHTML = scope;
  $('vscope').innerHTML = scope;
  $<HTMLButtonElement>('vmopen').disabled = !(S.slides || []).some((x: Slide) => x.type === 'oad');
  $('mnote').textContent = '';
  const sl: Slide[] = S.slides || [];
  $('stabs').innerHTML = sl.map((s, i) => `<button class="tab${s.id === S.slide ? ' on' : ''}" data-sid="${s.id}"><b>${i + 1}</b> ${esc(s.name)}${s.type !== 'oad' ? ` <small>on ${esc((oadOf(s) || { name: '?' }).name)}</small>` : ''} <i data-sdel="${s.id}" title="Delete slide">&times;</i></button>`).join('');
  blockScopeNotes();
}

function blockScopeNotes(): void {
  for (const k of ['comm', 'stack', 'tpl', 'data']) {
    const n = document.getElementById('bs-' + k);
    if (!n) continue;
    if (isStd()) { n.innerHTML = ''; continue; }
    const own = curM()[k] != null;
    n.innerHTML = own ? `<a href="#" data-bs="${k}" data-to="std">Use master mission's</a>` : `<a href="#" data-bs="${k}" data-to="own">Make mission-specific</a>`;
  }
}

export function applySlide(): void {
  const b = oadOf(slideNow());
  if (b && b.frame !== S.frame) { S.frame = b.frame; openOAD(); return; } /* openOAD comes back here */
  const t = curSlide().type;
  if (V.NOTAB !== (t !== 'oad')) { V.NOTAB = t !== 'oad'; applyVis(); }
  if (t !== 'oad') {
    const sb = $<HTMLSelectElement>(t + 'base');
    sb.innerHTML = S.slides.filter((x: Slide) => x.type === 'oad').map((o: Slide) => `<option value="${o.id}">${esc(o.name)}</option>`).join('');
    sb.value = slideNow()!.base || '';
  }
  document.querySelectorAll<HTMLElement>('#side .sec[data-slide]').forEach(s => s.classList.toggle('show', s.dataset.slide === t));
  if (t === 'elev') fpEditor();
  if (t === 'los' || t === 'wez') vsEditor();
  if (t === 'oad') hmEditor();
  if (t === 'slap') slapEditor();
  if (t !== 'oad') {
    const s = document.querySelector<HTMLDetailsElement>(`#side .sec[data-slide="${t}"]`);
    if (s) { s.open = true; s.scrollIntoView({ block: 'start' }); }
  }
  drawElev();
  drawHM();
  drawSlap();
}

export function initSlides(): void {
  $('smaster').onchange = e => {
    const v = (e.target as HTMLSelectElement).value;
    if (v === '__new') {
      const n = (prompt('Name for the new master mission', '') || '').trim();
      if (!n) { renderStart(); return; }
      const M: any = newScope(null);
      M.name = n; M.missions = [];
      DB.masters.push(M);
      setScope(M.id, 'master'); renderStart();
      return;
    }
    setScope(v, 'master'); renderStart();
  };
  $('smren').onclick = () => { const m = STD(), n = (prompt('Rename master mission', m.name) || '').trim(); if (n) { m.name = n; save(); renderStart(); renderMBar(); } };
  $('smdel').onclick = () => {
    const m = STD();
    if (DB.masters.length < 2) return;
    if (!confirm(`Delete master mission "${m.name}" and its ${m.missions.length} missions?`)) return;
    DB.masters = DB.masters.filter(x => x !== m);
    DB.cm = DB.masters[0].id; DB.cur = 'master';
    loadScope(); refreshToggles(); save(); renderStart();
  };
  $('snew').onclick = () => {
    const n = $('snewname').value.trim() || ('Mission ' + (STD().missions.length + 1));
    syncBack();
    const M = newScope(STD());
    M.name = n;
    STD().missions.push(M);
    $('snewname').value = '';
    setScope(STD().id, M.id); openScope();
  };
  $('smlist').addEventListener('change', e => {
    const t = e.target as HTMLSelectElement, id = t.dataset.mcopy, to = DB.masters.find(o => o.id === t.value);
    if (!id || !to) return;
    syncBack();
    const x = STD().missions.find(q => q.id === id)!;
    (to.missions || (to.missions = [])).push(copyMission(x, STD(), uid()));
    save(); renderStart();
    flash(`Copied to ${to.name}.`);
  });
  $('snewname').onkeydown = e => { if (e.key === 'Enter') $('snew').click(); };
  $('smlist').addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const l = tg.closest('[data-mload]') as HTMLElement | null, r = tg.closest('[data-mren]') as HTMLElement | null, d = tg.closest('[data-mdel]') as HTMLElement | null, ms = STD().missions;
    if (l) { setScope(STD().id, l.dataset.mload!); openScope(); }
    if (r) { const M = ms.find(x => x.id === r.dataset.mren)!, n = (prompt('Rename mission', M.name) || '').trim(); if (n) { M.name = n; save(); renderStart(); } }
    if (d) {
      const M = ms.find(x => x.id === d.dataset.mdel)!;
      if (!confirm(`Delete mission "${M.name}"?`)) return;
      if (DB.cur === M.id) setScope(STD().id, 'master');
      ms.splice(ms.indexOf(M), 1);
      save(); renderStart();
    }
  });
  for (const id of ['home', 'vhome']) $(id).onclick = goHome;
  $('vmopen').onclick = () => {
    if (!slideNow() && S.slides.length) S.slide = S.slides[S.slides.length - 1].id;
    syncFrame();
    if (S.frame) { show('oad'); openOAD(); }
  };
  document.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest('[data-bs]') as HTMLElement | null;
    if (!a) return;
    e.preventDefault();
    const k = a.dataset.bs!;
    if (a.dataset.to === 'own') { S[k] = dc(STD()[k]); curM()[k] = S[k]; } else { curM()[k] = null; S[k] = STD()[k]; }
    save(); buildEditors(); renderAll(); blockScopeNotes(); renderMBar();
  });
  document.querySelectorAll<HTMLSelectElement>('#elevbase,.vsbase,#slapbase').forEach(x => {
    x.onchange = e => { const s = slideNow(); if (!s || s.type === 'oad') return; s.base = (e.target as HTMLSelectElement).value; save(); renderMBar(); applySlide(); };
  });
  $('stabs').addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const d = tg.closest('[data-sdel]') as HTMLElement | null;
    if (d) {
      e.stopPropagation();
      const s = S.slides.find((x: Slide) => x.id === d.dataset.sdel);
      if (!s) return;
      const dep = s.type === 'oad' ? S.slides.filter((x: Slide) => x.type !== 'oad' && x.base === s.id) : [];
      if (!confirm(`Delete slide "${s.name}"${dep.length ? ` and the ${dep.length} slide${dep.length > 1 ? 's' : ''} on it` : ''}?`)) return;
      S.slides = S.slides.filter((x: Slide) => x !== s && !dep.includes(x));
      if (!slideNow()) S.slide = S.slides[0] ? S.slides[0].id : null;
      save(); renderMBar();
      if (!S.slides.length) { S.frame = null; showViewer(); } else applySlide();
      return;
    }
    const b = tg.closest('[data-sid]') as HTMLElement | null;
    if (b) { S.slide = b.dataset.sid; save(); renderMBar(); applySlide(); }
  });
  $('sadd').onclick = e => {
    e.stopPropagation();
    $('saddmain').style.display = ''; $('saddpick').style.display = 'none';
    $('saddmenu').classList.toggle('open');
  };
  document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#saddmenu')) $('saddmenu').classList.remove('open'); });
  $('saddmenu').addEventListener('click', e => {
    e.stopPropagation();
    const b = (e.target as HTMLElement).closest('[data-st]') as HTMLElement | null;
    if (!b) return;
    const t = b.dataset.st!;
    $('saddmenu').classList.remove('open');
    if (t === 'oadnew') { showViewer(); drawViewerGrid(); return; }
    const oads: Slide[] = S.slides.filter((s: Slide) => s.type === 'oad');
    if (!oads.length) { flash('Build an OAD first.'); return; }
    /* ask which OAD the new slide sits on */
    if (!b.dataset.base) {
      $('saddpick').innerHTML = `<div class="ph">${SLIDE_TYPES[t]} on which OAD?</div>` + oads.map(o => `<button data-st="${t}" data-base="${o.id}">${esc(o.name)}<small>${esc(mgrsStr(o.frame!.c[0], o.frame!.c[1], 4))} · ${scaleText(o.frame!.scale)}</small></button>`).join('');
      $('saddmain').style.display = 'none'; $('saddpick').style.display = ''; $('saddmenu').classList.add('open');
      return;
    }
    const base = oads.find(o => o.id === b.dataset.base)!;
    const n = S.slides.filter((s: Slide) => s.type === t).length;
    const s: Slide = { id: uid(), type: t as Slide['type'], name: SLIDE_TYPES[t] + (n ? ' ' + (n + 1) : ''), fps: [], base: base.id };
    if (t === 'los' || t === 'wez') { s.vp = []; s.bands = dc(VS_BANDS[t]); }
    if (t === 'slap') { delete s.fps; s.slap = SLAP_DEF(); }
    S.slides.push(s); S.slide = s.id;
    $('saddmenu').classList.remove('open');
    save(); renderMBar(); applySlide();
  });
}
