/* Mission planning map: imagery, UTM grid, OAD frame, search. */
import L from 'leaflet';
import { S, save } from '../state';
import { $, flash, pathD } from '../lib/dom';
import { ll2utm, utm2ll, mgrsStr, parseLoc, type LatLon } from '../lib/mgrs';
import { mppAt, pageMpp, PXIN, distNM } from '../lib/geo';
import { mkTiles, resetGoogleSession } from './tiles';
import { gridLines, along, mapProj, gridNorthAng } from './grid';
import { initViewerAirspace } from '../oad/airspace';
import { openOAD } from '../oad/page';
import { show } from '../lib/dom';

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
  vsvg.innerHTML = html;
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

export function drawFrame(): void {
  const showIt = $('showframe').checked;
  fr.style.display = showIt ? 'block' : 'none';
  if (!showIt) return;
  const c = frameCenter(), scale = +$('scale').value, mppV = mppAt(c[0], map.getZoom()), mppP = pageMpp(scale);
  const p = map.latLngToContainerPoint(c);
  const wpx = S.fw * PXIN, hpx = S.fh * PXIN;
  fr.style.width = wpx * mppP / mppV + 'px'; fr.style.height = hpx * mppP / mppV + 'px';
  fr.style.left = p.x + 'px'; fr.style.top = p.y + 'px';
  /* OADs are built grid-north-up: the frame shows that footprint */
  fr.style.transform = `translate(-50%,-50%) rotate(${gridNorthAng(c).toFixed(3)}deg)`;
  fr.querySelector('span')!.textContent = `OAD frame  1:${scale / 1000}k  ${+(+S.fw).toFixed(2)} x ${+(+S.fh).toFixed(2)} in = ${(wpx * mppP / 1000).toFixed(1)} x ${(hpx * mppP / 1000).toFixed(1)} km  center ${mgrsStr(c[0], c[1], 8)}`;
  if (document.activeElement !== $('fw')) $('fw').value = S.fw;
  if (document.activeElement !== $('fh')) $('fh').value = S.fh;
}

const clampIn = (v: number) => Math.max(3, Math.min(24, Math.round(v * 4) / 4));

/* The frame rides on the screen, not the ground: pan or zoom and it keeps its place in the view,
   so Build OAD always takes what is inside the frame on screen. */
let fScr: L.Point | null = null;
let fdrag: { h: string; sx: number; sy: number; w: number; hh: number; p0: L.Point } | null = null;

export function jumpTo(ll: LatLon, z: number, fcen?: LatLon): void {
  map.setView(ll, z, { animate: false });
  fScr = null;
  S.fcen = fcen || [ll[0], ll[1]];
  drawFrame();
}
/** The frame never gets left behind: once it is off screen, it comes to the middle of the view. */
export const frameOff = (): boolean => !S.fcen || !map.getBounds().contains(L.latLng(S.fcen[0], S.fcen[1]));

export function showViewer(): void { show('viewer'); map.invalidateSize(); }

export function initViewer(): void {
  map = L.map('map', { zoomControl: false, worldCopyJump: true }).setView(S.center, S.zoom);
  L.control.zoom({ position: 'bottomright' }).addTo(map);
  vsvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  vsvg.id = 'vgrid';
  $('map').appendChild(vsvg);
  fr = document.createElement('div');
  fr.id = 'frame';
  fr.innerHTML = '<span></span><i class="h l" data-h="l"></i><i class="h r" data-h="r"></i><i class="h t" data-h="t"></i><i class="h b" data-h="b"></i><i class="h k tl" data-h="tl"></i><i class="h k tr" data-h="tr"></i><i class="h k bl" data-h="bl"></i><i class="h k br" data-h="br"></i><i class="h m" data-h="m" title="Move frame"></i>';
  $('map').appendChild(fr);

  $('gkey').value = S.gkey;
  $('gkeyset').onclick = () => { S.gkey = $('gkey').value.trim(); resetGoogleSession(); save(); setVBase('google'); };
  $('scale').value = String(S.scale);
  $('snap').checked = S.snap;
  $('vbase').value = S.vbase;

  /* resize the frame: side handles move only that side, corner handles keep the page shape */
  fr.addEventListener('pointerdown', e => {
    const t = e.target as HTMLElement, h = t.dataset.h;
    if (!h) return;
    e.preventDefault(); e.stopPropagation();
    t.setPointerCapture(e.pointerId);
    const p0 = map.latLngToContainerPoint(frameCenter());
    fdrag = { h, sx: e.clientX, sy: e.clientY, w: S.fw, hh: S.fh, p0 };
    map.dragging.disable();
  });
  fr.addEventListener('pointermove', e => {
    if (!fdrag) return;
    const c = frameCenter(), inPerPx = mppAt(c[0], map.getZoom()) / (+$('scale').value * 0.0254);
    const mx = e.clientX - fdrag.sx, my = e.clientY - fdrag.sy, h = fdrag.h;
    if (h === 'm') { const ll = map.containerPointToLatLng([fdrag.p0.x + mx, fdrag.p0.y + my]); S.fcen = [ll.lat, ll.lng]; drawFrame(); return; }
    const dx = mx * inPerPx, dy = my * inPerPx;
    let sx = 0, sy = 0;
    if (h.length === 2) {
      sx = h[1] === 'r' ? 1 : -1; sy = h[0] === 'b' ? 1 : -1;
      let f = Math.max((fdrag.w + sx * dx) / fdrag.w, (fdrag.hh + sy * dy) / fdrag.hh);
      f = Math.max(3 / Math.min(fdrag.w, fdrag.hh), Math.min(24 / Math.max(fdrag.w, fdrag.hh), f));
      S.fw = Math.round(fdrag.w * f * 100) / 100; S.fh = Math.round(fdrag.hh * f * 100) / 100;
    } else {
      if (h === 'r') { S.fw = clampIn(fdrag.w + dx); sx = 1; }
      if (h === 'l') { S.fw = clampIn(fdrag.w - dx); sx = -1; }
      if (h === 'b') { S.fh = clampIn(fdrag.hh + dy); sy = 1; }
      if (h === 't') { S.fh = clampIn(fdrag.hh - dy); sy = -1; }
    }
    const ox = sx * (S.fw - fdrag.w) / inPerPx / 2, oy = sy * (S.fh - fdrag.hh) / inPerPx / 2;
    const ll = map.containerPointToLatLng([fdrag.p0.x + ox, fdrag.p0.y + oy]);
    S.fcen = [ll.lat, ll.lng];
    drawFrame();
  });
  const fend = () => {
    if (!fdrag) return;
    if (fdrag.h === 'm') S.fcen = snapKm(S.fcen);
    fdrag = null; drawFrame(); map.dragging.enable(); save();
  };
  fr.addEventListener('pointerup', fend);
  fr.addEventListener('pointercancel', fend);
  $('fw').onchange = () => { S.fw = clampIn(+$('fw').value || 10); save(); drawFrame(); };
  $('fh').onchange = () => { S.fh = clampIn(+$('fh').value || 7.5); save(); drawFrame(); };
  $('f2v').onclick = frameToView;
  $('fsreset').onclick = () => { S.fw = 10; S.fh = 7.5; save(); drawFrame(); };
  setVBase(S.vbase);
  $('vbase').onchange = e => setVBase((e.target as HTMLSelectElement).value);
  map.on('move zoom resize', drawViewerGrid);
  map.on('movestart zoomstart', () => { if (!fdrag && S.fcen && !fScr) fScr = map.latLngToContainerPoint(S.fcen); });
  map.on('move zoom', () => { if (fScr && !fdrag) { const ll = map.containerPointToLatLng(fScr); S.fcen = [ll.lat, ll.lng]; drawFrame(); } });
  map.on('moveend', () => { if (fScr && !fdrag) { const ll = map.containerPointToLatLng(fScr); S.fcen = snapKm([ll.lat, ll.lng]); fScr = null; drawFrame(); save(); } });
  map.on('moveend', () => { const c = map.getCenter(); S.center = [c.lat, c.lng]; S.zoom = map.getZoom(); if (frameOff()) frameToView(); save(); });
  map.on('mousemove', (e: L.LeafletMouseEvent) => { const { lat, lng } = e.latlng; $('readout').textContent = `${mgrsStr(lat, lng, 10)}   ${lat.toFixed(5)}, ${lng.toFixed(5)}`; });
  $('scale').onchange = () => { S.scale = +$('scale').value; save(); drawFrame(); };
  $('snap').onchange = () => { S.snap = $('snap').checked; S.fcen = snapKm(frameCenter()); save(); drawFrame(); };
  $('showframe').onchange = drawFrame;
  const search = () => {
    const r = parseLoc($('q').value);
    if (!r) { flash('Invalid grid or coordinates.'); return; }
    jumpTo(r, Math.max(map.getZoom(), 13), snapKm(r)); save();
  };
  $('go').onclick = search;
  $('q').onkeydown = e => { if (e.key === 'Enter') search(); };

  /* every build makes a new OAD slide */
  $('build').onclick = () => {
    if (frameOff()) frameToView();
    const fc0 = frameCenter(), same = S.slides.find((s: any) => s.type === 'oad' && s.frame && distNM(s.frame.c, fc0) * 1852 < 300 && s.frame.scale === +$('scale').value);
    if (same) setTimeout(() => flash(`Same area as ${same.name}.`), 300);
    const n = S.slides.filter((s: any) => s.type === 'oad').length + 1;
    const sl = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), type: 'oad', name: 'OAD ' + n, frame: { c: frameCenter(), scale: +$('scale').value, w: S.fw, h: S.fh } };
    S.slides.push(sl); S.slide = sl.id; S.frame = sl.frame; S.obase = 'contour';
    save(); show('oad'); openOAD();
  };
  initViewerAirspace(map);
}
