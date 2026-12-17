/* Placing and editing overlays: one side-panel card per item; edits there move things on the OAD,
   and drags on the OAD update the panel. */
import { S, V, PTS, LNS, SHP, save } from '../state';
import { $, esc, flash, uid } from '../lib/dom';
import { R2D, gridOf, mgrsStr, parseLocNear, type LatLon } from '../lib/mgrs';
import { M2FT, pad3 } from '../lib/geo';
import type { LineKind, LineStyle, OverlayLine, OverlayPoint, OverlayShape, PointKind, ShapeKind } from '../data/types';
import { P, LL, PW, PH, ROT, fc, mpx, magvar, magOf, pagePt } from './page';
import { KN, KF, SK, drawDraft, drawPoints, ipHdg, nextNum, numOf, trps } from './overlays';
import { renderTables } from './tables';
import { settle } from './blocks';
import { addFP, pickFor } from '../slides/elevation';
import { addVP, VS_ADD } from '../slides/coverage';
import { addHmPoint, hmReadout, HM_ADD } from './hamap';
import { routePoints } from '../data/routes';
import { DRAW_COLORS } from '../data/drawing';

export interface AddMode { kind?: string; /** Place this existing (unplaced) point. */ pid?: string; line?: LineStyle; lk?: LineKind; shape?: ShapeKind }
export interface Draft { style: LineStyle; lk: LineKind; pts: LatLon[]; cur?: [number, number] }

const LK_NAME: Record<LineKind, string> = { line: 'Line', route: 'Route', pl: 'Phase line' };
const lkOf = (b: HTMLElement): LineKind => (b.dataset.lk as LineKind) || 'line';
const addlText = (b: HTMLElement): string => '+ ' + (lkOf(b) === 'line' ? b.dataset.addl![0].toUpperCase() + b.dataset.addl!.slice(1) : LK_NAME[lkOf(b)]);

export let adding: AddMode | null = null;
export let draft: Draft | null = null;
const GOPEN: Record<string, boolean> = {};

export function setMode(m: AddMode | null): void {
  if (!(m && m === adding)) draft = m && m.line ? { style: m.line, lk: m.lk || 'line', pts: [] } : null;
  adding = m;
  $('page').classList.toggle('adding', !!m);
  if ($('addfp')) $('addfp').classList.toggle('on', !!m && m.kind === 'FP');
  (['LP', 'TH'] as const).forEach(k => {
    const b = $('add' + k.toLowerCase());
    if (b) { const on = !!m && m.kind === k; b.classList.toggle('on', on); b.textContent = on ? 'Esc to cancel' : VS_ADD[k]; }
  });
  (['HC', 'HT'] as const).forEach(k => {
    const b = $('add' + k.toLowerCase());
    if (b) { const on = !!m && m.kind === k; b.classList.toggle('on', on); b.textContent = on ? 'Esc to cancel' : HM_ADD[k]; }
  });
  document.querySelectorAll<HTMLElement>('#ed-pts [data-addk]').forEach(b => {
    const on = !!m && !m.pid && b.dataset.addk === m.kind;
    b.classList.toggle('on', on);
    b.textContent = on ? 'Esc to cancel' : '+ Place on OAD';
  });
  document.querySelectorAll<HTMLElement>('#ed-pts [data-addl]').forEach(b => {
    const on = !!m && b.dataset.addl === m.line && lkOf(b) === (m.lk || 'line');
    b.classList.toggle('on', on);
    b.textContent = on ? 'Finish' : addlText(b);
  });
  document.querySelectorAll<HTMLElement>('#ed-pts [data-adds]').forEach(b => {
    const on = !!m && b.dataset.adds === m.shape;
    b.classList.toggle('on', on);
    b.textContent = on ? 'Esc to cancel' : '+ ' + SHAPE_NAME[b.dataset.adds!];
  });
  $('hint').textContent = !m ? '' : m.line ? `${m.lk && m.lk !== 'line' ? LK_NAME[m.lk] : m.line[0].toUpperCase() + m.line.slice(1) + ' line'}: Enter to finish, Esc to cancel` : `Place ${KN[m.kind || m.shape!]}: Esc to cancel`;
  drawPoints();
}

export function stopAdd(): void { if (draft && draft.pts.length >= 2) finishLine(); else setMode(null); }

function finishLine(): void {
  const d = draft;
  setMode(null);
  if (!d) return;
  const pts = d.pts.filter((q, i) => !i || Math.hypot(...P(...q).map((v, j) => v - P(...d.pts[i - 1])[j]) as [number, number]) > 3);
  if (pts.length < 2) { drawPoints(); return; }
  const L: OverlayLine = { id: uid(), kind: d.lk, style: d.style, name: '', pts, arrow: d.lk === 'route' || (d.lk === 'line' && d.style === 'dashed'), lpos: d.style === 'dotted' ? 'mid' : 'start' };
  if (d.lk === 'route') { L.rtype = 'Ingress'; L.name = 'RTE ' + (LNS().filter(l => l.kind === 'route').length + 1); }
  if (d.lk === 'pl') L.name = String(LNS().filter(l => l.kind === 'pl').length + 1);
  S.lines.push(L);
  V.sel = L.id;
  GOPEN[GRP_OF[d.lk]] = true;
  save(); ptEditor(); drawPoints();
}

const placed = (p: OverlayPoint): boolean => Number.isFinite(p.lat) && Number.isFinite(p.lon);
const SHAPE_NAME: Record<string, string> = { rect: 'Square', circle: 'Circle', cross: 'Cross' };
const GRP_OF: Record<LineKind, string> = { line: 'L', route: 'R', pl: 'PL' };

function addShape(kind: ShapeKind, lat: number, lon: number): void {
  const sh: OverlayShape = { id: uid(), kind, name: '', lat, lon, w: 1, h: 1, rot: 0, style: 'solid' };
  S.shapes.push(sh);
  V.sel = sh.id;
  GOPEN.L = true;
  save(); ptEditor(); drawPoints();
}

function addPoint(kind: PointKind, lat: number, lon: number): OverlayPoint {
  const num = nextNum(kind), n = numOf({ num });
  const p: OverlayPoint = { id: uid(), kind, num, name: (KN[kind] + ' ' + n), lat, lon, elev: null };
  if (kind === 'IP') { p.hdg = null; p.ref = ''; }
  if (kind === 'HA' || kind === 'BP') { p.wk = 1.6; p.hk = 1.3; p.fah = ''; p.ban = 'top'; p.a = ['', '', '', '']; }
  S.points.push(p);
  V.sel = p.id;
  GOPEN[kind] = true;
  save(); fetchElev(p); ptEditor(); drawPoints(); renderTables(); settle();
  return p;
}

export function fetchElev(p: OverlayPoint): void {
  p.elev = '…';
  fetch(`https://api.open-meteo.com/v1/elevation?latitude=${p.lat.toFixed(5)}&longitude=${p.lon.toFixed(5)}`)
    .then(r => r.json())
    .then(j => { p.elev = Math.round(j.elevation[0] * M2FT); save(); renderTables(); elevCell(p); settle(); document.dispatchEvent(new CustomEvent('mmp:elev', { detail: p.id })); })
    .catch(() => { p.elev = '—'; renderTables(); elevCell(p); });
}
function elevCell(p: OverlayPoint): void {
  const i = document.querySelector<HTMLInputElement>(`#ed-pts [data-id="${p.id}"] [data-f="elev"]`);
  if (i && document.activeElement !== i) i.value = typeof p.elev === 'number' ? String(p.elev) : String(p.elev ?? '');
}

function delItem(id: string): void {
  S.points = S.points.filter((p: OverlayPoint) => p.id !== id);
  S.lines = S.lines.filter((l: OverlayLine) => l.id !== id);
  S.shapes = S.shapes.filter((x: OverlayShape) => x.id !== id);
  if (V.sel === id) V.sel = null;
  save(); ptEditor(); drawPoints(); renderTables(); settle();
}

const GRPS: [string, string][] = [['T', 'TRPs'], ['IP', 'IPs'], ['HA', 'HAs'], ['BP', 'BPs'], ['W', 'Waypoints'], ['OP', 'OPs'], ['LZ', 'LZs'], ['R', 'Routes'], ['PL', 'Phase lines'], ['L', 'Shapes']];

export function ptEditor(): void {
  const n = S.points.length + LNS().length + SHP().length;
  $('ct-pts').textContent = n ? n + ' items' : '';
  const tg = trps();
  const card = (p: OverlayPoint) => {
    let x = `<div class="card${V.sel === p.id ? ' sel' : ''}" data-id="${p.id}">
      <div class="r"><span class="k ${p.kind}">${KN[p.kind]}</span><input data-f="num" value="${esc(p.num)}" style="width:52px" title="Number"><input data-f="name" value="${esc(p.name)}" style="flex:1" title="Name"><button class="x" data-pdel="${p.id}" title="Delete">&times;</button></div>
      <div class="r"><span class="lb">Grid</span><input class="mono${placed(p) ? '' : ' need'}" data-f="grid" value="${placed(p) ? gridOf(p.lat, p.lon) : ''}" placeholder="Grid" style="flex:1">${placed(p) ? '' : `<button data-place="${p.id}" style="padding:2px 7px;font-size:12px">Place</button>`}<span class="lb">Elev</span><input data-f="elev" value="${typeof p.elev === 'number' ? p.elev : esc(p.elev ?? '')}" style="width:58px"></div>`;
    if (p.kind === 'IP') {
      const auto = typeof p.hdg !== 'number';
      x += `<div class="r"><span class="lb">Arrow °M</span><input data-f="hdg" value="${pad3(magOf(ipHdg(p)))}" style="width:52px"><button data-f="auto" class="${auto ? 'on' : ''}" style="padding:2px 7px;font-size:12px" title="Target">Auto</button></div>
      <div class="r"><span class="lb">Target</span><select data-f="ref" style="flex:1"><option value="">${tg[0] ? 'First TRP' : 'None'}</option>${tg.map(t => `<option value="${t.id}" ${p.ref === t.id ? 'selected' : ''}>${esc(t.num + ' ' + t.name)}</option>`).join('')}</select></div>`;
    }
    if (p.kind === 'HA' || p.kind === 'BP') {
      x += `<div class="r"><span class="lb">FAH</span><input data-f="fah" value="${esc(p.fah)}" placeholder="090-120, 300-330" style="flex:1"><select data-f="ban" title="Banner"><option value="top" ${p.ban !== 'bottom' ? 'selected' : ''}>Top</option><option value="bottom" ${p.ban === 'bottom' ? 'selected' : ''}>Bottom</option></select></div>
      <div class="r"><span class="lb">Size km</span><input data-f="wk" value="${+(+p.wk!).toFixed(2)}" style="width:50px"><span class="lb">x</span><input data-f="hk" value="${+(+p.hk!).toFixed(2)}" style="width:50px"></div>
      <div class="r"><span class="lb">Corner alts</span>${['TL', 'TR', 'BL', 'BR'].map((c, i) => `<input data-f="a${i}" value="${esc(p.a![i])}" placeholder="${c}" style="width:0;flex:1">`).join('')}</div>`;
    }
    return x + '</div>';
  };
  const colorSel = (v?: string) => `<select data-f="color" title="Color">${Object.entries(DRAW_COLORS).map(([h, n]) => `<option value="${h}" ${(v || '000000') === h ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
  const styleSel = (v: string) => `<select data-f="style">${(['solid', 'dashed', 'dotted'] as const).map(o => `<option ${v === o ? 'selected' : ''} value="${o}">${o[0].toUpperCase() + o.slice(1)}</option>`).join('')}</select>`;
  const gridsBox = (l: OverlayLine) => `<div class="r"><textarea class="mono" data-f="lpts" title="Grids">${l.pts.map(q => gridOf(q[0], q[1])).join('\n')}</textarea></div>`;
  const lcard = (l: OverlayLine) => {
    const k = l.kind || 'line', head = (tag: string, extra: string) => `<div class="card${V.sel === l.id ? ' sel' : ''}" data-id="${l.id}"><div class="r"><span class="k L">${tag}</span>${extra}<button class="x" data-pdel="${l.id}" title="Delete">&times;</button></div>`;
    if (k === 'pl') return head('PL', `<input data-f="lname" value="${esc(l.name)}" placeholder="Name" style="flex:1">`) + gridsBox(l) + '</div>';
    if (k === 'route') return head('RTE', `<input data-f="lname" value="${esc(l.name)}" placeholder="Name" style="flex:1"><select data-f="rtype">${['Ingress', 'Egress', 'Alternate', 'Other'].map(o => `<option ${l.rtype === o ? 'selected' : ''}>${o}</option>`).join('')}</select>`)
      + `<div class="r"><span class="lb">Alt</span><input data-f="ralt" value="${esc(l.alt || '')}" style="flex:1"><span class="lb">Speed</span><input data-f="rspd" value="${esc(l.spd || '')}" style="flex:1"></div>`
      + `<div class="r">${styleSel(l.style)}<label class="lb" style="display:flex;gap:4px;align-items:center"><input type="checkbox" data-f="arrow" ${l.arrow ? 'checked' : ''}> Arrow</label></div>`
      + (l.wp ? `<div class="r"><span class="lb">${esc(routePoints(l, S.points, true).map(p => p.num).join(' - ') || 'No waypoints')}</span></div>` : gridsBox(l)) + '</div>';
    return head('LINE', styleSel(l.style) + colorSel(l.color) + `<input data-f="lname" value="${esc(l.name)}" placeholder="Label" style="flex:1">`)
      + `<div class="r"><label class="lb" style="display:flex;gap:4px;align-items:center"><input type="checkbox" data-f="arrow" ${l.arrow ? 'checked' : ''}> Arrow</label><span class="lb" style="margin-left:6px">Label at</span><select data-f="lpos"><option value="start" ${l.lpos === 'start' ? 'selected' : ''}>Start</option><option value="mid" ${l.lpos === 'mid' ? 'selected' : ''}>Middle</option><option value="end" ${l.lpos === 'end' ? 'selected' : ''}>End</option></select></div>
      <div class="r"><textarea data-f="lbox" placeholder="Data box">${esc(l.box || '')}</textarea></div>` + gridsBox(l) + '</div>';
  };
  const scard = (x: OverlayShape) => `<div class="card${V.sel === x.id ? ' sel' : ''}" data-id="${x.id}">
      <div class="r"><span class="k L">${SHAPE_NAME[x.kind].toUpperCase()}</span>${styleSel(x.style)}${colorSel(x.color)}<input data-f="sname" value="${esc(x.name)}" placeholder="Label" style="flex:1"><button class="x" data-pdel="${x.id}" title="Delete">&times;</button></div>
      <div class="r"><span class="lb">Center</span><input class="mono" data-f="sgrid" value="${gridOf(x.lat, x.lon)}" style="flex:1"></div>
      <div class="r"><span class="lb">${x.kind === 'circle' ? 'Diameter km' : 'Size km'}</span><input data-f="sw" value="${+x.w.toFixed(2)}" style="width:50px">${x.kind === 'rect' ? `<span class="lb">x</span><input data-f="sh" value="${+x.h.toFixed(2)}" style="width:50px">` : ''}${x.kind !== 'circle' ? `<span class="lb">Rotation</span><input data-f="srot" value="${+(x.rot || 0).toFixed(0)}" style="width:46px">` : ''}</div></div>`;
  const lineGrp: Record<string, LineKind> = { R: 'route', PL: 'pl', L: 'line' };
  $('ed-pts').innerHTML = GRPS.map(([k, t]) => {
    const lk = lineGrp[k];
    const its: Array<OverlayPoint | OverlayLine | OverlayShape> = lk ? [...(k === 'L' ? SHP() : []), ...LNS().filter(l => (l.kind || 'line') === lk)] : (S.points as OverlayPoint[]).filter(p => p.kind === k).sort((a, b) => numOf(a) - numOf(b));
    const tools = k === 'L'
      ? `<div class="btns"><button data-addl="solid">+ Solid</button><button data-addl="dashed">+ Dashed</button><button data-addl="dotted">+ Dotted</button></div><div class="btns"><button data-adds="rect">+ Square</button><button data-adds="circle">+ Circle</button><button data-adds="cross">+ Cross</button></div>`
      : k === 'R' ? ''
      : k === 'PL' ? `<div class="btns"><button data-addl="solid" data-lk="pl">+ Phase line</button></div>`
      : `<div class="btns"><button data-addk="${k}">+ Place on OAD</button></div><div class="r" style="display:flex;gap:4px;margin:0 0 6px"><input data-gin="${k}" placeholder="Grid" style="flex:1;min-width:0;padding:3px 6px;font-size:12.5px"><button data-gadd="${k}" style="padding:3px 8px;font-size:12.5px">Add</button></div>`;
    return `<details class="grp" data-g="${k}" ${GOPEN[k] ? 'open' : ''}><summary>${t}<span class="ct">${its.length || ''}</span></summary><div class="gb">${tools}${its.map(it => 'pts' in it ? lcard(it as OverlayLine) : lk ? scard(it as OverlayShape) : card(it as OverlayPoint)).join('')}</div></details>`;
  }).join('');
  if (adding) setMode(adding);
}

const itemOf = (el: HTMLElement): [any, HTMLElement | null] => {
  const c = el.closest('.card') as HTMLElement | null;
  if (!c) return [null, null];
  const id = c.dataset.id;
  return [(S.points as OverlayPoint[]).find(p => p.id === id) || LNS().find(l => l.id === id) || SHP().find(x => x.id === id), c];
};
function ipCard(p: OverlayPoint): void {
  const c = document.querySelector(`#ed-pts [data-id="${p.id}"]`);
  if (!c) return;
  const h = c.querySelector<HTMLInputElement>('[data-f="hdg"]'), a = c.querySelector('[data-f="auto"]');
  if (h && document.activeElement !== h) h.value = pad3(magOf(ipHdg(p)));
  if (a) a.classList.toggle('on', typeof p.hdg !== 'number');
}
function redrawAll(): void { save(); drawPoints(); renderTables(); settle(); }

export function initOverlayEditor(): void {
  $('ed-pts').addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const b = tg.closest('[data-addk]') as HTMLElement | null, l = tg.closest('[data-addl]') as HTMLElement | null, g = tg.closest('[data-gadd]') as HTMLElement | null;
    if (b) { const k = b.dataset.addk!; if (adding && adding.kind === k) setMode(null); else { if (draft) stopAdd(); setMode({ kind: k }); } }
    if (l) { const k = l.dataset.addl as LineStyle, lk = lkOf(l); if (adding && adding.line === k && (adding.lk || 'line') === lk) stopAdd(); else { if (draft) stopAdd(); setMode({ line: k, lk }); } }
    const pl = tg.closest('[data-place]') as HTMLElement | null;
    if (pl) { const p = (S.points as OverlayPoint[]).find(q => q.id === pl.dataset.place); if (p) { if (draft) stopAdd(); setMode({ kind: p.kind, pid: p.id }); } }
    const sb = tg.closest('[data-adds]') as HTMLElement | null;
    if (sb) { const k = sb.dataset.adds as ShapeKind; if (adding && adding.shape === k) setMode(null); else { if (draft) stopAdd(); setMode({ shape: k }); } }
    if (g) {
      const k = g.dataset.gadd as PointKind, inp = document.querySelector<HTMLInputElement>(`#ed-pts [data-gin="${k}"]`)!, r = parseLocNear(inp.value, fc!);
      if (!r) { flash('Invalid grid.'); return; }
      addPoint(k, r[0], r[1]);
    }
  });
  $('ed-pts').addEventListener('keydown', e => {
    const i = (e.target as HTMLElement).closest('[data-gin]') as HTMLElement | null;
    if (i && e.key === 'Enter') document.querySelector<HTMLElement>(`#ed-pts [data-gadd="${i.dataset.gin}"]`)!.click();
  });
  $('ed-pts').addEventListener('toggle', e => { const d = e.target as HTMLDetailsElement; if (d.dataset && d.dataset.g) GOPEN[d.dataset.g] = d.open; }, true);
  document.addEventListener('keydown', e => {
    const t = e.target as HTMLElement;
    if (t.matches && t.matches('input,textarea,select')) return;
    if (e.key === 'Escape') { if (draft) setMode(null); else stopAdd(); }
    else if (e.key === 'Enter' && draft) finishLine();
    else if ((e.key === 'Delete' || e.key === 'Backspace') && V.sel && $('oad').classList.contains('act')) delItem(V.sel);
  });
  $('page').addEventListener('pointermove', e => {
    if (!fc) return;
    const [x, y] = pagePt(e);
    if (x < 0 || y < 0 || x > PW || y > PH) return;
    const ll = LL(x, y);
    const hr = hmReadout(x, y);
    $('oreadout').textContent = `${mgrsStr(ll[0], ll[1], 10)}   ${ll[0].toFixed(5)}, ${ll[1].toFixed(5)}${hr ? '   ' + hr : ''}`;
    if (draft && draft.pts.length) { draft.cur = [x, y]; drawDraft(); }
  });
  $('page').addEventListener('click', e => {
    if (!adding || (e.target as HTMLElement).closest('.el')) return;
    const [x, y] = pagePt(e);
    if (draft) { draft.pts.push(LL(x, y)); drawDraft(); return; }
    const ll = LL(x, y), k = adding.kind!, sk = adding.shape, pid = adding.pid;
    setMode(null);
    if (pid) {
      const p = (S.points as OverlayPoint[]).find(q => q.id === pid);
      if (p) { p.lat = ll[0]; p.lon = ll[1]; V.sel = p.id; fetchElev(p); redrawAll(); ptEditor(); }
      return;
    }
    if (sk) { addShape(sk, ll[0], ll[1]); return; }
    if (k === 'FP') addFP(ll[0], ll[1]);
    else if (k === 'LP' || k === 'TH') addVP(k, ll[0], ll[1]);
    else if (k === 'HC' || k === 'HT') addHmPoint(k, ll[0], ll[1]);
    else addPoint(k as PointKind, ll[0], ll[1]);
  });
  $('page').addEventListener('dblclick', e => { if (draft) { e.preventDefault(); finishLine(); } });

  $('ed-pts').addEventListener('input', e => {
    const t = e.target as HTMLInputElement, [p] = itemOf(t);
    if (!p) return;
    const f = t.dataset.f, v = t.value;
    if (f === 'name') p.name = v.toUpperCase();
    else if (f === 'num') p.num = v.toUpperCase();
    else if (f === 'fah') p.fah = v;
    else if (f === 'lbox') p.box = v;
    else if (f && /^a\d$/.test(f)) p.a[+f[1]] = v;
    else if (f === 'lname' || f === 'sname') p.name = v.toUpperCase();
    else if (f === 'ralt') p.alt = v;
    else if (f === 'rspd') p.spd = v;
    else if (f === 'sw' || f === 'sh') { const n = parseFloat(v); if (n > 0) p[f === 'sw' ? 'w' : 'h'] = n; else return; }
    else if (f === 'srot') { const n = parseFloat(v); if (isNaN(n)) return; p.rot = n; }
    else if (f === 'wk' || f === 'hk') { const n = parseFloat(v); if (n > 0) p[f] = n; else return; }
    else if (f === 'elev') { const n = parseFloat(v); p.elev = isNaN(n) ? v : Math.round(n); }
    else return;
    redrawAll();
  });
  $('ed-pts').addEventListener('change', e => {
    const t = e.target as HTMLInputElement, [p] = itemOf(t);
    if (!p) return;
    const f = t.dataset.f, v = t.value;
    if (f === 'grid') {
      const r = parseLocNear(v, fc!);
      if (!r) { flash('Invalid grid.'); t.value = placed(p) ? gridOf(p.lat, p.lon) : ''; return; }
      p.lat = r[0]; p.lon = r[1]; fetchElev(p); t.value = gridOf(p.lat, p.lon); t.classList.remove('need'); ptEditor();
    } else if (f === 'hdg') { const n = parseFloat(v); if (isNaN(n)) return; p.hdg = ((n + magvar()) % 360 + 360) % 360; ipCard(p); }
    else if (f === 'ref') { p.ref = v; ipCard(p); }
    else if (f === 'ban') p.ban = v;
    else if (f === 'style') p.style = v;
    else if (f === 'color') p.color = v;
    else if (f === 'rtype') p.rtype = v;
    else if (f === 'sgrid') {
      const r = parseLocNear(v, fc!);
      if (!r) { flash('Invalid grid.'); t.value = gridOf(p.lat, p.lon); return; }
      p.lat = r[0]; p.lon = r[1]; t.value = gridOf(p.lat, p.lon);
    }
    else if (f === 'arrow') p.arrow = t.checked;
    else if (f === 'lpos') p.lpos = v;
    else if (f === 'lpts') {
      const out: LatLon[] = [], bad: string[] = [];
      for (const s of v.split(/\n+/).map(s => s.trim()).filter(Boolean)) { const r = parseLocNear(s, fc!); if (r) out.push(r); else bad.push(s); }
      if (bad.length) flash('Invalid grid: ' + bad.join(', '));
      if (out.length >= 2) p.pts = out;
      t.value = p.pts.map((q: LatLon) => gridOf(q[0], q[1])).join('\n');
    } else if (f === 'name' || f === 'lname' || f === 'sname' || f === 'num') t.value = f === 'num' ? p.num : p.name;
    else return;
    redrawAll();
  });
  $('ed-pts').addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const b = tg.closest('[data-pdel]') as HTMLElement | null;
    if (b) { delItem(b.dataset.pdel!); return; }
    const [p, c] = itemOf(tg);
    if (!p) return;
    if (tg.dataset.f === 'auto') { p.hdg = null; ipCard(p); redrawAll(); return; }
    if (V.sel !== p.id) {
      V.sel = p.id;
      document.querySelectorAll('#ed-pts .card').forEach(x => x.classList.toggle('sel', x === c));
      drawPoints();
    }
  });

  /* dragging: move, rotate an IP arrow, move a label, resize an HA/BP, move line points */
  let pdrag: any = null;
  $('opts').addEventListener('pointerdown', e => {
    if (adding || pickFor) return;
    const t = (e.target as Element).closest('[data-act]') as SVGElement | null;
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const id = t.dataset.id!, p = PTS().find(q => q.id === id), l = LNS().find(q => q.id === id), sh = SHP().find(q => q.id === id);
    pdrag = { act: t.dataset.act, id, p, l, sh, c: t.dataset.c, i: +t.dataset.i!, start: pagePt(e), moved: false };
    if (sh) pdrag.o = P(sh.lat, sh.lon);
    if (p) { pdrag.o = P(p.lat, p.lon); pdrag.lx = p.lx || 0; pdrag.ly = p.ly || 0; if (p.wk) { pdrag.w = p.wk * 1000 / mpx(); pdrag.h = p.hk! * 1000 / mpx(); } }
    if (l) { pdrag.o = l.pts.map(q => P(q[0], q[1])); pdrag.lx = l.bx || 0; pdrag.ly = l.by || 0; }
    $('opts').setPointerCapture(e.pointerId);
  });
  $('opts').addEventListener('pointermove', e => {
    if (!pdrag) return;
    const [x, y] = pagePt(e), dx = x - pdrag.start[0], dy = y - pdrag.start[1];
    if (!pdrag.moved && Math.hypot(dx, dy) < 3) return;
    pdrag.moved = true;
    const { act, p, l, sh } = pdrag;
    if (act === 'move') { const [ox, oy] = pdrag.o; const ll = LL(ox + dx, oy + dy); p.lat = ll[0]; p.lon = ll[1]; }
    else if (act === 'lbl') { p.lx = pdrag.lx + dx / (SK() * KF(p)); p.ly = pdrag.ly + dy / (SK() * KF(p)); }
    else if (act === 'lbox') { l.bx = pdrag.lx + dx / SK(); l.by = pdrag.ly + dy / SK(); }
    else if (act === 'rot') {
      const [ox, oy] = pdrag.o, m = 16 * SK() * KF(p), cx = Math.max(m, Math.min(PW - m, ox)), cy = Math.max(m, Math.min(PH - m, oy));
      p.hdg = ((Math.atan2(x - cx, -(y - cy)) * R2D - ROT) % 360 + 360) % 360;
    } else if (act === 'rs') {
      const [ox, oy] = pdrag.o, w = pdrag.w, h = pdrag.h, c = pdrag.c;
      const ax = c.includes('l') ? ox + w / 2 : ox - w / 2, ay = c.includes('t') ? oy + h / 2 : oy - h / 2;
      const nw = Math.max(12, Math.abs(x - ax)), nh = Math.max(12, Math.abs(y - ay));
      const cx = ax + (c.includes('l') ? -nw / 2 : nw / 2), cy = ay + (c.includes('t') ? -nh / 2 : nh / 2);
      const ll = LL(cx, cy);
      p.lat = ll[0]; p.lon = ll[1]; p.wk = nw * mpx() / 1000; p.hk = nh * mpx() / 1000;
    } else if (act === 'vx') { const [ox, oy] = pdrag.o[pdrag.i]; l.pts[pdrag.i] = LL(ox + dx, oy + dy); }
    else if (act === 'lmove') l.pts = pdrag.o.map(([ox, oy]: number[]) => LL(ox + dx, oy + dy));
    else if (act === 'smove') { const [ox, oy] = pdrag.o; const ll = LL(ox + dx, oy + dy); sh.lat = ll[0]; sh.lon = ll[1]; }
    else if (act === 'srs') {
      /* corner handle in the shape's own (rotated) axes */
      const [ox, oy] = pdrag.o, a = -(sh.rot || 0) * Math.PI / 180, rx = x - ox, ry = y - oy;
      const lx = Math.abs(rx * Math.cos(a) - ry * Math.sin(a)), ly = Math.abs(rx * Math.sin(a) + ry * Math.cos(a));
      if (sh.kind === 'rect') { sh.w = Math.max(.05, 2 * lx * mpx() / 1000); sh.h = Math.max(.05, 2 * ly * mpx() / 1000); }
      else sh.w = Math.max(.05, 2 * Math.hypot(rx, ry) * mpx() / 1000);
    }
    drawPoints();
    if (p && act !== 'lbl') renderTables();
    if (p) { const gi = document.querySelector<HTMLInputElement>(`#ed-pts [data-id="${p.id}"] [data-f="grid"]`); if (gi) gi.value = gridOf(p.lat, p.lon); }
  });
  $('opts').addEventListener('pointerup', () => {
    if (!pdrag) return;
    const { p, act, moved, id } = pdrag;
    pdrag = null;
    if (moved) { if (p && (act === 'move' || act === 'rs')) fetchElev(p); save(); settle(); }
    V.sel = id;
    ptEditor(); drawPoints(); renderTables();
    const c = document.querySelector(`#ed-pts [data-id="${id}"]`);
    if (c) {
      let d = c.closest('details') as HTMLDetailsElement | null;
      while (d) { d.open = true; if (d.dataset.g) GOPEN[d.dataset.g] = true; d = d.parentElement!.closest('details'); }
      c.scrollIntoView({ block: 'nearest' });
    }
  });
  $('page').addEventListener('pointerdown', e => {
    const t = e.target as HTMLElement;
    if (!adding && V.sel && !t.closest('#opts [data-act]') && !t.closest('#oelev [data-act]') && !t.closest('.el')) {
      V.sel = null;
      document.querySelectorAll('#ed-pts .card.sel').forEach(c => c.classList.remove('sel'));
      drawPoints();
    }
  });
}
