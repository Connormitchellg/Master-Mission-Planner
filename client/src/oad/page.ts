/* OAD page: the framed map rendered at chart scale with its layers and info blocks. */
import L from 'leaflet';
import { S, V, save } from '../state';
import { $, esc, show, busy } from '../lib/dom';
import { ll2utm, mgrsStr, D2R, type LatLon } from '../lib/mgrs';
import { pageMpp, zoomFor, PXIN, fitSlide, frameGround, coverSlide, scaleText } from '../lib/geo';
import { magvarAt, mvText } from '../lib/magvar';
import { mkTiles } from '../map/tiles';
import { gridLines, gridNorthAng, type GridLine } from '../map/grid';
import { pathD } from '../lib/dom';
import { drawOSua } from './airspace';
import { drawContours } from './contours';
import { applyBK, settle, renderCompass, ssShow } from './blocks';
import { buildEditors } from './editors';
import { drawPoints } from './overlays';
import { renderTables } from './tables';
import { renderMBar, applySlide } from '../slides/slides';
import { map, jumpTo, drawViewerGrid, showViewer } from '../map/viewer';

export let omap: L.Map;
/** Page size in page pixels (100 per inch). */
export let PW = 1000, PH = 750;
/** Screen scale of the page. */
export let PS = 1;
/** Frame center, UTM zone and hemisphere of the open OAD. */
export let fc: LatLon | null = null;
export let zone = 0, south = false;
/** Grid lines on the open OAD. */
export let OL: GridLine[] = [];
/** Map container size (covers the page at any rotation). */
export let OW = 1000, OH = 750;
/** Page angle of true north, degrees clockwise from page up. Grid north is page up unless the frame is true-north-up. */
export let ROT = 0;
let rc = 1, rs = 0;

export const EL: Record<string, string> = { comm: 'Comm card', stack: 'Altitude stack', tpl: 'TPL', wpt: 'Waypoint table', tgt: 'Target table', compass: 'Compass rose', data: 'Data block' };
const EXTRA: Record<string, string> = { gridlines: 'Grid lines', airspace: 'Restricted areas', gridlabels: 'Edge grid labels', points: 'Overlays', local: 'Local points' };
/** Toggles that start off. */
const OFF = ['airspace', 'local'];
export const ALLT: Record<string, string> = Object.assign({}, EL, EXTRA);
export const elIds = Object.keys(EL);
/** Block k is shown. Analysis slides show no info blocks except the compass. */
export const ON = (k: string): boolean => !!S.vis[k] && !(V.NOTAB && k !== 'compass');

/** Map container pixel to page pixel (rotation about the page center). */
export const c2p = (x: number, y: number): [number, number] => { const dx = x - OW / 2, dy = y - OH / 2; return [PW / 2 + dx * rc - dy * rs, PH / 2 + dx * rs + dy * rc]; };
/** Page pixel to map container pixel. */
export const p2c = (x: number, y: number): [number, number] => { const dx = x - PW / 2, dy = y - PH / 2; return [OW / 2 + dx * rc + dy * rs, OH / 2 - dx * rs + dy * rc]; };
/** Page pixel of a lat/lon. */
export const P = (lat: number, lon: number): [number, number] => { const c = omap.latLngToContainerPoint([lat, lon]); return c2p(c.x, c.y); };
/** Lat/lon of a page pixel. */
export const LL = (x: number, y: number): LatLon => { const l = omap.containerPointToLatLng(p2c(x, y)); return [l.lat, l.lng]; };
/** Page angle of a true bearing, degrees clockwise from page up. */
export const pageAng = (t: number): number => t + ROT;

/** Ground meters per page pixel. */
export const mpx = (): number => pageMpp(S.frame.scale);
/** Pointer position in page pixels. */
export const pagePt = (e: MouseEvent): [number, number] => { const r = $('page').getBoundingClientRect(); return [(e.clientX - r.left) / PS, (e.clientY - r.top) / PS]; };

/** Magnetic variation at the frame center, east positive (or the override). */
export function magvar(): number {
  if (S.mvOver && S.mvVal !== '' && !isNaN(parseFloat(S.mvVal))) return parseFloat(S.mvVal);
  return magvarAt(fc![0], fc![1]);
}
export const magOf = (t: number): number => t - magvar();

let oLayer: L.TileLayer | null = null;
export function setOBase(k: string): void {
  if (oLayer) { omap.removeLayer(oLayer); oLayer = null; busy('tiles', false); }
  const ct = k === 'contour';
  ['cintrow', 'cidxrow'].forEach(i => { $(i).style.display = ct ? '' : 'none'; });
  ['bri', 'con'].forEach(i => { ($(i).closest('.f') as HTMLElement).style.display = ct ? 'none' : ''; });
  $('tonebtns').style.display = ct ? 'none' : '';
  if (ct) { S.obase = k; save(); $('ocont').style.display = ''; drawContours(); return; }
  $('ocont').style.display = 'none';
  oLayer = mkTiles(k === 'topo' ? 'topo' : (S.isrc || 'img'), () => setOBase(S.obase), k === 'topo' ? null : { tileSize: 128, zoomOffset: 1 });
  oLayer.on('loading', () => busy('tiles', true)).on('load', () => busy('tiles', false)).addTo(omap);
  $('omap').classList.toggle('gray', k !== 'img');
  $('omap').classList.toggle('col', k === 'img');
  S.obase = k;
  save();
  applyTone();
}

/* image tone: lighter/darker and contrast, per base */
function toneDef() { return S.obase === 'img' ? { bri: 100, con: 100 } : { bri: 104, con: 125 }; }
function applyTone(): void {
  const d = toneDef(), t = (S.tone && S.tone[S.obase]) || d;
  $('bri').value = t.bri; $('con').value = t.con;
  $('omap').style.setProperty('--bri', String(t.bri / 100));
  $('omap').style.setProperty('--con', String(t.con / 100));
}
function setTone(): void { S.tone = S.tone || {}; S.tone[S.obase] = { bri: +$('bri').value, con: +$('con').value }; save(); applyTone(); }

export function refreshToggles(): void {
  for (const k in ALLT) if (S.vis[k] === undefined) S.vis[k] = !OFF.includes(k);
  $('toggles').querySelectorAll('input').forEach(i => { (i as HTMLInputElement).checked = !!S.vis[(i as HTMLInputElement).dataset.k!]; });
}

export function openOAD(): void {
  fc = S.frame.c;
  /* every OAD fills the standard slide; older frames grow to the slide shape and keep all they covered */
  const sf = fitSlide(...coverSlide(...frameGround({ scale: S.frame.scale, w: S.frame.w || 10, h: S.frame.h || 7.5 })));
  if (Math.abs(sf.w - (S.frame.w || 10)) > .005 || Math.abs(sf.h - (S.frame.h || 7.5)) > .005) Object.assign(S.frame, sf);
  const u = ll2utm(fc![0], fc![1]);
  zone = u.zone; south = u.south;
  PW = Math.round(S.frame.w * PXIN); PH = Math.round(S.frame.h * PXIN);
  $('page').style.width = PW + 'px'; $('page').style.height = PH + 'px';
  for (const id of ['ogrid', 'osua', 'ohm', 'opts', 'oelev', 'ovs', 'ovsx']) $(id).setAttribute('viewBox', `0 0 ${PW} ${PH}`);
  fit();
  /* lay the map out north-up first, then turn it so grid north is page up */
  sizeMap(0);
  omap.setView(fc!, zoomFor(fc![0], pageMpp(S.frame.scale)), { animate: false });
  if (S.frame.n !== 'true') {
    sizeMap(-gridNorthAng(fc!));
    omap.setView(fc!, zoomFor(fc![0], pageMpp(S.frame.scale)), { animate: false });
  }
  $('north').value = S.frame.n === 'true' ? 'true' : 'grid';
  $('obase').value = S.obase;
  setOBase(S.obase);
  $('fcenter').textContent = mgrsStr(fc![0], fc![1], 8);
  const [gw, gh] = frameGround(S.frame);
  $('fscale').textContent = `${scaleText(S.frame.scale)}  ${(gw / 1000).toFixed(1)} x ${(gh / 1000).toFixed(1)} km`;
  $('pw').value = S.pw; $('pt').value = S.pt;
  $('cint').value = S.cint; $('cidx').value = S.cidx;
  $('bscale').value = String(Math.round((S.bscale || 1) * 100));
  applyBK(); ssShow();
  buildEditors(); renderAll(); renderMBar(); applySlide();
}

/** Sizes the map container to cover the page when turned by rot degrees, and turns it. */
function sizeMap(rot: number): void {
  ROT = Math.abs(rot) < 1e-9 ? 0 : rot;
  rc = Math.cos(ROT * D2R); rs = Math.sin(ROT * D2R);
  const ac = Math.abs(rc), as = Math.abs(rs);
  OW = ROT ? Math.ceil(PW * ac + PH * as) + 4 : PW; OH = ROT ? Math.ceil(PW * as + PH * ac) + 4 : PH;
  const r = $('orot');
  r.style.width = OW + 'px'; r.style.height = OH + 'px';
  r.style.left = (PW - OW) / 2 + 'px'; r.style.top = (PH - OH) / 2 + 'px';
  r.style.transform = ROT ? `rotate(${ROT}deg)` : '';
  $('ocont').setAttribute('viewBox', `0 0 ${OW} ${OH}`);
  omap.invalidateSize({ pan: false });
}

export function fit(): void {
  const st = $('stage'), aw = st.clientWidth - 32, ah = st.clientHeight - 40 - ($('oreadout').offsetHeight + 10) - ($('slidebar').offsetHeight + 10);
  PS = Math.max(.2, Math.min(aw / PW, ah / PH));
  $('page').style.transform = `scale(${PS})`;
  $('pagewrap').style.width = PW * PS + 'px';
  $('pagewrap').style.height = PH * PS + 'px';
}

export function renderAll(): void {
  $('el-comm').firstElementChild!.innerHTML = `<tr>${['BTN', 'AGENCY', 'C/S', 'FREQ', 'COLOR'].map(h => `<th>${h}</th>`).join('')}</tr>`
    + S.comm.map((r: string[], i: number) => `<tr class="${i % 2 ? 'g' : ''}">${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('');
  $('el-stack').firstElementChild!.innerHTML = S.stack.map((r: string[]) => `<tr>${r.map(v => `<td>${esc(v)}</td>`).join('')}</tr>`).join('');
  $('el-tpl').textContent = S.tpl;
  const d = S.data, parts = [`OCA ${d.oca || '____'}FT.`, scaleText(S.frame.scale)];
  if (d.zoom) parts.push(d.zoom + '%');
  parts.push(`CNTR ${d.cntr || ''}.`);
  parts.push(`BINGO: ${d.bingo || '___'}#`);
  if (d.ver) parts.push(d.ver);
  $('el-data').textContent = parts.join(' ');
  const mv = magvar();
  $('mvshow').textContent = mvText(mv);
  renderCompass(mv); renderTables(); drawOGrid(); drawOSua(); drawPoints(); applyVis(true);
  requestAnimationFrame(() => settle());
}

export function drawOGrid(): void {
  OL = gridLines(P, LL, PW, PH, 1000, zone, south);
  $('ogrid').innerHTML = S.vis.gridlines ? OL.map(l => `<path d="${pathD(l.pts)}" fill="none" stroke="#000" stroke-width="1.3"/>`).join('') : '';
}

export function applyVis(quiet?: boolean): void {
  for (const k of elIds) $('el-' + k).classList.toggle('hide', !ON(k));
  if (!quiet) { drawOGrid(); drawOSua(); drawPoints(); requestAnimationFrame(() => settle()); }
}

export function initPage(): void {
  omap = L.map('omap', {
    zoomControl: false, attributionControl: false, dragging: false, scrollWheelZoom: false, doubleClickZoom: false, boxZoom: false, keyboard: false,
    touchZoom: false, zoomSnap: 0, fadeAnimation: false, zoomAnimation: false, inertia: false,
  });
  for (const k in ALLT) if (S.vis[k] === undefined) S.vis[k] = !OFF.includes(k);
  $('toggles').innerHTML = Object.keys(ALLT).map(k => `<label class="tg"><input type="checkbox" data-k="${k}" ${S.vis[k] ? 'checked' : ''}><span>${ALLT[k]}</span></label>`).join('');
  $('toggles').onchange = e => { const t = e.target as HTMLInputElement; S.vis[t.dataset.k!] = t.checked; save(); applyVis(); };
  $('back').onclick = () => {
    showViewer();
    setTimeout(() => { if (S.frame) jumpTo(S.frame.c, map.getZoom()); drawViewerGrid(); }, 0);
  };
  $('obase').onchange = e => setOBase((e.target as HTMLSelectElement).value);
  $('north').onchange = e => {
    if ((e.target as HTMLSelectElement).value === 'true') S.frame.n = 'true'; else delete S.frame.n;
    save(); openOAD();
  };
  $('collapse').onclick = () => { $('oad').classList.add('collapsed'); setTimeout(fit, 170); };
  $('opener').onclick = () => { $('oad').classList.remove('collapsed'); setTimeout(fit, 170); };
  window.addEventListener('resize', () => { if ($('oad').classList.contains('act')) fit(); });
  $('bri').oninput = setTone;
  $('con').oninput = setTone;
  $('tonereset').onclick = () => { if (S.tone) delete S.tone[S.obase]; save(); applyTone(); };
  $('cint').oninput = () => {
    const v = +$('cint').value;
    if (v >= 5) { S.cint = v; S.data.cntr = v + "'"; $('d-cntr').value = S.data.cntr; save(); renderAll(); drawContours(); }
  };
  $('cidx').oninput = () => { const v = +$('cidx').value; if (v >= 2) { S.cidx = v; save(); drawContours(); } };
}

/** Opens the OAD view on the current slide. */
export function showOAD(): void { show('oad'); openOAD(); }
