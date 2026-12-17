/* Mission data on the planning map: ACMs, routes, phase lines, points, threats, shapes and the local points
   library. Drawn from the same records as the OAD and the Data page, in screen space like the grid. */
import type L from 'leaflet';
import { S, DB, PTS, LNS, SHP, save } from '../state';
import { $, esc, pathD } from '../lib/dom';
import { ll2utm, utm2ll, type LatLon } from '../lib/mgrs';
import type { OverlayPoint, OverlayShape } from '../data/types';
import { syncRoutes } from '../data/routes';
import { routeToolSvg } from './routeTool';
import { threatSvg } from './threatTool';

export const LAYERS: Record<string, string> = { acm: 'ACMs', route: 'Routes', pl: 'Phase lines', pts: 'Points', th: 'Threats', shp: 'Shapes', local: 'Local points' };

export function layerOn(k: string): boolean {
  if (!S.ml) S.ml = {};
  if (S.ml[k] === undefined) S.ml[k] = true;
  return !!S.ml[k];
}

/** Ground rectangle (km) around a center, square to the UTM grid, turned rot degrees. */
export function gridRect(c: LatLon, wk: number, hk: number, rot = 0): LatLon[] {
  const u = ll2utm(c[0], c[1]), a = rot * Math.PI / 180, cs = Math.cos(a), sn = Math.sin(a);
  return [[-1, 1], [1, 1], [1, -1], [-1, -1]].map(([x, y]) => {
    const dx = x * wk * 500, dy = y * hk * 500;
    return utm2ll(u.E + dx * cs + dy * sn, u.N - dx * sn + dy * cs, u.zone, u.south);
  });
}
function gridCircle(c: LatLon, dk: number): LatLon[] {
  const u = ll2utm(c[0], c[1]), r = dk * 500, out: LatLon[] = [];
  for (let i = 0; i <= 48; i++) { const t = i / 48 * Math.PI * 2; out.push(utm2ll(u.E + r * Math.cos(t), u.N + r * Math.sin(t), u.zone, u.south)); }
  return out;
}

const HALO = '#000';
const stroke = (d: string, col: string, w: number, dash = '') =>
  `<path d="${d}" fill="none" stroke="${HALO}" stroke-opacity=".75" stroke-width="${w + 2.5}" stroke-linejoin="round"/><path d="${d}" fill="none" stroke="${col}" stroke-width="${w}" stroke-linejoin="round" ${dash ? `stroke-dasharray="${dash}"` : ''}/>`;
const label = (x: number, y: number, t: string, col = '#fff') =>
  `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><rect x="${-(t.length * 3.6 + 5)}" y="-8" width="${t.length * 7.2 + 10}" height="16" rx="2" fill="#000" fill-opacity=".8"/><text y="4" text-anchor="middle" fill="${col}" font-family="Arial" font-weight="700" font-size="11.5">${esc(t)}</text></g>`;

/** Free-draw colors on the map: black would vanish on imagery, so it shows white. */
const mapColor = (c?: string): string => c && c !== '000000' && /^[0-9A-Fa-f]{6}$/.test(c) ? '#' + c : COL.shp;
const COL = { acm: '#00e5ff', route: '#9dff3a', pl: '#ffffff', pts: '#ffffff', trp: '#ff3b3b', shp: '#ffffff', local: '#ff6ef2' };

/** SVG markup for the planning map. */
export function drawMapLayers(map: L.Map): string {
  const px = (ll: LatLon): [number, number] => { const p = map.latLngToContainerPoint(ll); return [p.x, p.y]; };
  const z = map.getZoom(), sz = map.getSize(), on = (x: number, y: number, m = 60) => x > -m && y > -m && x < sz.x + m && y < sz.y + m;
  let o = '';
  syncRoutes(S.points, S.lines);
  if (layerOn('local') && z >= 7) {
    for (const a of DB.local || []) {
      if (!Number.isFinite(a.lat)) continue;
      const [x, y] = px([a.lat, a.lon]);
      if (!on(x, y)) continue;
      o += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><circle r="6.5" fill="none" stroke="${HALO}" stroke-width="4.5"/><circle r="6.5" fill="none" stroke="${COL.local}" stroke-width="2"/><path d="M-9 0H9" stroke="${HALO}" stroke-width="4.5"/><path d="M-9 0H9" stroke="${COL.local}" stroke-width="2"/></g>`;
      if (z >= 9) o += label(x, y + 17, a.ident || a.name, COL.local);
    }
  }
  if (layerOn('th')) o += threatSvg(px, (c, km) => gridCircle(c, km * 2));
  if (layerOn('shp')) for (const s of SHP() || []) o += shape(s, px);
  for (const l of LNS()) {
    const k = l.kind || 'line';
    if (l.pts.length < 2 || !layerOn(k === 'line' ? 'shp' : k)) continue;
    const pp = l.pts.map(px), d = pathD(pp);
    const col = k === 'route' ? COL.route : k === 'pl' ? COL.pl : mapColor(l.color);
    o += stroke(d, col, 2.5, l.style === 'dashed' ? '12 9' : l.style === 'dotted' ? '3 4' : '');
    if (l.arrow && pp.length > 1) {
      const [ax, ay] = pp[pp.length - 2], [bx, by] = pp[pp.length - 1], an = Math.atan2(by - ay, bx - ax) * 180 / Math.PI;
      o += `<g transform="translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${an.toFixed(1)})"><path d="M3 0L-11 6.5L-11 -6.5Z" fill="${col}" stroke="${HALO}" stroke-width="1.2"/></g>`;
    }
    if (l.name) {
      const t = k === 'pl' ? 'PL ' + l.name : l.name;
      o += label(pp[0][0], pp[0][1] - 14, t, col);
      if (k === 'pl') o += label(pp[pp.length - 1][0], pp[pp.length - 1][1] - 14, t, col);
    }
  }
  for (const p of PTS()) {
    const acm = p.kind === 'HA' || p.kind === 'BP';
    if (!layerOn(acm ? 'acm' : 'pts')) continue;
    o += point(p, px);
  }
  return o + routeToolSvg(px, layerOn('pts'));
}

function shape(s: OverlayShape, px: (ll: LatLon) => [number, number]): string {
  const c: LatLon = [s.lat, s.lon], dash = s.style === 'dashed' ? '12 9' : s.style === 'dotted' ? '3 4' : '', col = mapColor(s.color);
  let o = '';
  if (s.kind === 'rect') o = stroke(pathD(gridRect(c, s.w, s.h, s.rot).map(px)) + 'Z', col, 2.5, dash);
  else if (s.kind === 'circle') o = stroke(pathD(gridCircle(c, s.w).map(px)) + 'Z', col, 2.5, dash);
  else {
    const r = gridRect(c, s.w, s.w, s.rot).map(px), m = (a: number[], b: number[]) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    o = stroke(pathD([m(r[0], r[3]), m(r[1], r[2])]) + pathD([m(r[0], r[1]), m(r[3], r[2])]), col, 2.5, dash);
  }
  if (s.name) { const [x, y] = px(c); o += label(x, y, s.name); }
  return o;
}

function point(p: OverlayPoint, px: (ll: LatLon) => [number, number]): string {
  const [x, y] = px([p.lat, p.lon]);
  if (p.kind === 'HA' || p.kind === 'BP') {
    const r = gridRect([p.lat, p.lon], p.wk || 1.6, p.hk || 1.3).map(px);
    return stroke(pathD(r) + 'Z', COL.acm, 2.5) + label((r[0][0] + r[1][0]) / 2, (r[0][1] + r[1][1]) / 2, p.name, COL.acm);
  }
  let sym: string;
  const g = (inner: string, col: string) => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})" fill="none" stroke-linecap="square"><g stroke="${HALO}" stroke-width="5">${inner}</g><g stroke="${col}" stroke-width="2.4">${inner}</g></g>`;
  if (p.kind === 'T') sym = `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><path d="M0 -9Q1.3 -1.3 9 0Q1.3 1.3 0 9Q-1.3 1.3 -9 0Q-1.3 -1.3 0 -9Z" fill="${COL.trp}" stroke="${HALO}" stroke-width="1"/></g>`;
  else if (p.kind === 'LZ') sym = g('<path d="M0 -9V1M0 1L-7.5 8.5M0 1L7.5 8.5"/>', COL.pts);
  else if (p.kind === 'OP') sym = g('<path d="M0 -8L8 6L-8 6Z"/>', COL.pts);
  else if (p.kind === 'IP') sym = g('<circle r="6.5" stroke-dasharray="3.5 2.5"/>', COL.pts);
  else sym = g('<circle r="4.5"/>', COL.pts);
  return sym + label(x, y + 18, p.name, p.kind === 'T' ? COL.trp : COL.pts);
}

/** Layer menu in the map bar. */
export function initMapLayers(redraw: () => void): void {
  const box = $('vlayers');
  box.innerHTML = Object.keys(LAYERS).map(k => `<label class="tg"><input type="checkbox" data-ml="${k}" ${layerOn(k) ? 'checked' : ''}><span>${LAYERS[k]}</span></label>`).join('');
  box.onchange = e => { const t = e.target as HTMLInputElement; S.ml[t.dataset.ml!] = t.checked; save(); redraw(); };
  $('vlbtn').onclick = e => {
    e.stopPropagation();
    const r = $('vlbtn').getBoundingClientRect();
    box.style.left = Math.max(8, Math.min(innerWidth - 190, r.left)) + 'px';
    box.classList.toggle('open');
  };
  document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#vlayers,#vlbtn')) box.classList.remove('open'); });
}
