/* Mission planning map: imagery, UTM grid, OAD frame, search. */
import L from 'leaflet';
import { S, save } from '../state';
import { $, flash, pathD } from '../lib/dom';
import { ll2utm, utm2ll, mgrsStr, parseLoc, type LatLon } from '../lib/mgrs';
import { mppAt, distNM, fitSlide, frameGround, coverSlide, scaleText, FRAME_MIN_M, FRAME_MAX_M } from '../lib/geo';
import { mkTiles, resetGoogleSession } from './tiles';
import { gridLines, along, mapProj, gridNorthAng } from './grid';
import { initViewerAirspace } from '../oad/airspace';
import { drawMapLayers, initMapLayers } from './layers';
import { initRouteTool } from './routeTool';
import { initThreatTool } from './threatTool';
import { openOAD } from '../oad/page';
import { show } from '../lib/dom';
import type { Frame, Slide } from '../data/types';

export let map: L.Map;
let vsvg: SVGSVGElement;
let fr: HTMLDivElement;
let vLayer: L.TileLayer | undefined;

function setVBase(k: string): void {
  $('gkeybox').style.display = k === 'google' ? 'flex' : 'none';
  if (k === 'google' && !S.gkey) { flash('Google Maps API key required.'); return; }
  if (vLayer) map.removeLayer(vLayer);
  vLayer = mkTiles(k, () => setVBase(S.vbase)).addTo(map);
  S.vbase = k;
  if (k !== 'topo') S.isrc = k;
  save();
  drawViewerGrid();
}

export function drawViewerGrid(): void {
  const sz = map.getSize(), z = map.getZoom(), c = map.getCenter();
  vsvg.setAttribute('viewBox', `0 0 ${sz.x} ${sz.y}`);
  const step = z >= 12 ? 1000 : z >= 9 ? 10000 : z >= 6 ? 100000 : 0;
  let html = '';
  if (step) {
    const u = ll2utm(c.lat, c.lng), ls = gridLines(...mapProj(map), sz.x, sz.y, step, u.zone, u.south), col = S.vbase !== 'topo' ? '#ffffff' : '#000000';
    for (const l of ls) {
      const major = l.v % (step * 10) === 0;
      html += `<path d="${pathD(l.pts)}" fill="none" stroke="${col}" stroke-opacity="${major ? .9 : .55}" stroke-width="${major ? 1.6 : 1}"/>`;
      if (step === 100000) continue;
      const lab = String(Math.floor(l.v / 1000) % 100).padStart(2, '0');
      if (l.kind === 'e') {
        const x = along(l.pts, 4, 'y');
        if (x != null && x > 14 && x < sz.x - 14) html += `<rect x="${x - 12}" y="2" width="24" height="17" fill="#000"/><text x="${x}" y="15" fill="#fff" font-size="12" font-weight="700" text-anchor="middle" font-family="Arial">${lab}</text>`;
      } else {
        const y = along(l.pts, 4, 'x');
        if (y != null && y > 14 && y < sz.y - 60) html += `<rect x="2" y="${y - 9}" width="24" height="17" fill="#000"/><text x="14" y="${y + 4}" fill="#fff" font-size="12" font-weight="700" text-anchor="middle" font-family="Arial">${lab}</text>`;
      }
    }
  }
  vsvg.innerHTML = html + drawMapLayers(map);
  drawFrame();
}

function snapKm(ll: LatLon): LatLon {
  if (!S.snap) return ll;
  const u = ll2utm(ll[0], ll[1]);
  return utm2ll(Math.round(u.E / 1000) * 1000, Math.round(u.N / 1000) * 1000, u.zone, u.south);
}
export function frameCenter(): LatLon {
  if (!S.fcen) { const c = map.getCenter(); S.fcen = snapKm([c.lat, c.lng]); }
  return S.fcen;
}
export function frameToView(): void { const c = map.getCenter(); S.fcen = snapKm([c.lat, c.lng]); save(); drawFrame(); }

type Rect = { c: LatLon; gw: number; gh: number };

/** Place a ground rectangle on the map: centered, sized to the zoom, turned to grid north. */
function placeRect(el: HTMLElement, r: Rect): void {
  const mppV = mppAt(r.c[0], map.getZoom()), p = map.latLngToContainerPoint(r.c);
  el.style.width = r.gw / mppV + 'px'; el.style.height = r.gh / mppV + 'px';
  el.style.left = p.x + 'px'; el.style.top = p.y + 'px';
  /* OADs are built grid-north-up: the rectangle shows that footprint */
  el.style.transform = `translate(-50%,-50%) rotate(${gridNorthAng(r.c).toFixed(3)}deg)`;
}

const HANDLES = '<i class="h k tl" data-h="tl"></i><i class="h k tr" data-h="tr"></i><i class="h k bl" data-h="bl"></i><i class="h k br" data-h="br"></i><i class="h m" data-h="m" title="Move"></i>';

export function drawFrame(): void {
  drawFootprints();
  const showIt = $('showframe').checked;
  fr.style.display = showIt ? 'block' : 'none';
  if (!showIt) return;
  const c = frameCenter(), [gw, gh] = ground();
  placeRect(fr, { c, gw, gh });
  fr.querySelector('span')!.textContent = `OAD frame  ${(gw / 1000).toFixed(1)} x ${(gh / 1000).toFixed(1)} km  ${scaleText(fitSlide(gw, gh).scale)}  center ${mgrsStr(c[0], c[1], 8)}`;
}

/* Footprints: one orange rectangle per OAD slide of the open scope, the exact area of its frame. */
let fpBox: HTMLDivElement;
const fpEls = new Map<string, HTMLDivElement>();

const oadSlides = (): Slide[] => ((S.slides || []) as Slide[]).filter(s => s.type === 'oad' && s.frame);

function drawFootprints(): void {
  const showIt = $<HTMLInputElement>('showfp').checked, live = new Set<string>();
  fpBox.style.display = showIt ? 'block' : 'none';
  if (!showIt) return;
  for (const sl of oadSlides()) {
    live.add(sl.id);
    let el = fpEls.get(sl.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'fp';
      el.innerHTML = '<span></span>' + HANDLES;
      const id = sl.id;
      rectDrag(el, () => { const f = oadSlides().find(x => x.id === id)!.frame!, [gw, gh] = frameGround(f); return { c: f.c, gw, gh }; }, (r, done) => setFootprint(id, r, done));
      fpBox.appendChild(el);
      fpEls.set(sl.id, el);
    }
    const [gw, gh] = frameGround(sl.frame!);
    placeRect(el, { c: sl.frame!.c, gw, gh });
    el.querySelector('span')!.textContent = sl.name;
  }
  for (const [id, el] of fpEls) if (!live.has(id)) { el.remove(); fpEls.delete(id); }
}

/** Moving or resizing a footprint changes that OAD's frame. */
function setFootprint(id: string, r: Rect, done: boolean): void {
  const sl = oadSlides().find(x => x.id === id);
  if (!sl) return;
  const old = sl.frame!, c = done ? snapKm(r.c) : r.c;
  const nf: Frame = { ...old, c, ...fitSlide(r.gw, r.gh) };
  sl.frame = nf;
  if (S.frame === old) S.frame = nf;
  drawFrame();
  if (done) save();
}

/** Drag a ground rectangle: the center handle moves it; a corner resizes it, the opposite corner stays put and the shape stays 4:3. */
function rectDrag(el: HTMLElement, get: () => Rect, set: (r: Rect, done: boolean) => void): void {
  let d: { h: string; sx: number; sy: number; r: Rect; p0: L.Point } | null = null;
  el.addEventListener('pointerdown', e => {
    const t = e.target as HTMLElement, h = t.dataset.h;
    if (!h) return;
    e.preventDefault(); e.stopPropagation();
    t.setPointerCapture(e.pointerId);
    const r = get();
    d = { h, sx: e.clientX, sy: e.clientY, r, p0: map.latLngToContainerPoint(r.c) };
    map.dragging.disable();
  });
  let last: Rect | null = null;
  el.addEventListener('pointermove', e => {
    if (!d) return;
    const mPerPx = mppAt(d.r.c[0], map.getZoom());
    const mx = e.clientX - d.sx, my = e.clientY - d.sy, h = d.h;
    if (h === 'm') {
      const ll = map.containerPointToLatLng([d.p0.x + mx, d.p0.y + my]);
      last = { c: [ll.lat, ll.lng], gw: d.r.gw, gh: d.r.gh };
    } else {
      const sx = h[1] === 'r' ? 1 : -1, sy = h[0] === 'b' ? 1 : -1;
      let f = Math.max((d.r.gw + sx * mx * mPerPx) / d.r.gw, (d.r.gh + sy * my * mPerPx) / d.r.gh);
      f = Math.max(FRAME_MIN_M / Math.min(d.r.gw, d.r.gh), Math.min(FRAME_MAX_M / Math.max(d.r.gw, d.r.gh), f));
      const gw = Math.round(d.r.gw * f), gh = Math.round(d.r.gw * f * 0.75);
      const ox = sx * (gw - d.r.gw) / mPerPx / 2, oy = sy * (gh - d.r.gh) / mPerPx / 2;
      const ll = map.containerPointToLatLng([d.p0.x + ox, d.p0.y + oy]);
      last = { c: [ll.lat, ll.lng], gw, gh };
    }
    set(last, false);
  });
  const end = () => {
    if (!d) return;
    set(last || d.r, true);
    d = null; last = null;
    map.dragging.enable();
  };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

/** Frame ground size, meters, always slide-shaped. Older documents stored page inches at a chart scale. */
function ground(): [number, number] {
  if (!(S.fgw > 0 && S.fgh > 0)) [S.fgw, S.fgh] = frameGround({ scale: S.scale || 50000, w: S.fw || 10, h: S.fh || 7.5 });
  if (Math.abs(S.fgw * 3 - S.fgh * 4) > 4) [S.fgw, S.fgh] = coverSlide(S.fgw, S.fgh).map(Math.round);
  return [S.fgw, S.fgh];
}

/* The frame stays on its spot on the ground while the map moves. */
/** Move the map; the frame comes along only when a new center for it is given. */
export function jumpTo(ll: LatLon, z: number, fcen?: LatLon): void {
  map.setView(ll, z, { animate: false });
  if (fcen) S.fcen = fcen;
  drawFrame();
}
/** True when the frame is not on screen. */
export const frameOff = (): boolean => !S.fcen || !map.getBounds().contains(L.latLng(S.fcen[0], S.fcen[1]));

export function showViewer(): void { show('viewer'); map.invalidateSize(); drawFrame(); }

export function initViewer(): void {
  map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView(S.center, S.zoom);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  vsvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  vsvg.id = 'vgrid';
  $('map').appendChild(vsvg);
  fr = document.createElement('div');
  fr.id = 'frame';
  fr.innerHTML = '<span></span>' + HANDLES;
  $('map').appendChild(fr);
  fpBox = document.createElement('div');
  fpBox.id = 'fps';
  $('map').appendChild(fpBox);

  $('gkey').value = S.gkey;
  $('gkeyset').onclick = () => { S.gkey = $('gkey').value.trim(); resetGoogleSession(); save(); setVBase('google'); };
  $('snap').checked = S.snap;
  $('vbase').value = S.vbase;

  rectDrag(fr, () => { const [gw, gh] = ground(); return { c: frameCenter(), gw, gh }; }, (r, done) => {
    S.fgw = r.gw; S.fgh = r.gh; S.fcen = done ? snapKm(r.c) : r.c;
    drawFrame();
    if (done) save();
  });
  setVBase(S.vbase);
  $('vbase').onchange = e => setVBase((e.target as HTMLSelectElement).value);
  map.on('move zoom resize', drawViewerGrid);
  map.on('moveend', () => { const c = map.getCenter(); S.center = [c.lat, c.lng]; S.zoom = map.getZoom(); save(); });
  map.on('mousemove', (e: L.LeafletMouseEvent) => { const { lat, lng } = e.latlng; $('readout').textContent = `${mgrsStr(lat, lng, 10)}   ${lat.toFixed(5)}, ${lng.toFixed(5)}`; });
  $('snap').onchange = () => { S.snap = $('snap').checked; S.fcen = snapKm(frameCenter()); save(); drawFrame(); };
  $('showframe').onchange = drawFrame;
  $('showfp').onchange = drawFrame;
  const search = () => {
    const r = parseLoc($('q').value);
    if (!r) { flash('Invalid grid or coordinates.'); return; }
    jumpTo(r, Math.max(map.getZoom(), 13), snapKm(r)); save();
  };
  $('go').onclick = search;
  $('q').onkeydown = e => { if (e.key === 'Enter') search(); };

  /* every build makes a new OAD slide */
  $('build').onclick = () => {
    if (frameOff() || !$<HTMLInputElement>('showframe').checked) { $<HTMLInputElement>('showframe').checked = true; frameToView(); flash('Frame moved to view.'); return; }
    const fc0 = frameCenter(), [gw, gh] = ground(), fit = fitSlide(gw, gh);
    const same = S.slides.find((s: any) => s.type === 'oad' && s.frame && distNM(s.frame.c, fc0) * 1852 < 300 && Math.abs(frameGround(s.frame)[0] - gw) < 100 && Math.abs(frameGround(s.frame)[1] - gh) < 100);
    if (same) setTimeout(() => flash(`Same area as ${same.name}.`), 300);
    const n = S.slides.filter((s: any) => s.type === 'oad').length + 1;
    const sl = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: 'oad', name: 'OAD ' + n, frame: { c: fc0, scale: fit.scale, w: fit.w, h: fit.h } };
    S.slides.push(sl); S.slide = sl.id; S.frame = sl.frame; S.obase = 'contour';
    save(); show('oad'); openOAD();
  };
  initViewerAirspace(map);
  initMapLayers(drawViewerGrid);
  initRouteTool(map, drawViewerGrid);
  initThreatTool(map, drawViewerGrid);
}
