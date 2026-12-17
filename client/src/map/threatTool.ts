/* Threats on the planning map: the Data page's threat rows, drawn with their WEZ ring.
   "Threat" picks a system from the threat library in use, then a click places it as a new row.
   Dragging a threat moves its row, so the Data page and every WEZ product follow. */
import type L from 'leaflet';
import { S, save } from '../state';
import { $, esc, uid, flash } from '../lib/dom';
import { mgrsStr, parseLoc, type LatLon } from '../lib/mgrs';
import type { DataRow, Scope } from '../data/types';
import { placedRows, threatType } from '../data/links';
import { presetGroup } from '../analysis/threats';
import { activeThreats } from '../slides/threatLib';

const COL = '#ff3b3b', HALO = '#000';
let map: L.Map;
let redraw: () => void = () => {};
/** System being placed; '' = custom. null = not placing. */
let placing: string | null = null;

const rows = (): DataRow[] => {
  const sc = S as unknown as Scope;
  if (!sc.rows) sc.rows = {};
  return sc.rows.threats || (sc.rows.threats = []);
};

/** Threat symbols, WEZ rings and drag handles. */
export function threatSvg(px: (ll: LatLon) => [number, number], ring: (c: LatLon, km: number) => LatLon[]): string {
  let o = '';
  for (const r of placedRows(S as unknown as Scope, 'threats')) {
    const ll = parseLoc(r.grid)!, [x, y] = px(ll), km = parseFloat(r.rng);
    if (km > 0) {
      const d = ring(ll, km).map(px).map((p, i) => `${i ? 'L' : 'M'}${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join('') + 'Z';
      o += `<path d="${d}" fill="${COL}" fill-opacity=".08" stroke="${HALO}" stroke-opacity=".6" stroke-width="4"/><path d="${d}" fill="none" stroke="${COL}" stroke-width="2" stroke-dasharray="10 6"/>`;
    }
    o += `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)})"><path d="M0 -10L10 0L0 10L-10 0Z" fill="${COL}" stroke="${HALO}" stroke-width="1.5"/></g>`;
    const t = (r.sys || 'Threat').toUpperCase() + (km > 0 ? ` ${km} KM` : '');
    o += `<g transform="translate(${x.toFixed(1)} ${(y + 20).toFixed(1)})"><rect x="${-(t.length * 3.6 + 5)}" y="-8" width="${t.length * 7.2 + 10}" height="16" rx="2" fill="#000" fill-opacity=".8"/><text y="4" text-anchor="middle" fill="${COL}" font-family="Arial" font-weight="700" font-size="11.5">${esc(t)}</text></g>`;
    o += `<circle class="vth" data-tid="${esc(r.id)}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="11" fill="#000" fill-opacity="0"/>`;
  }
  return o;
}

function menuHtml(): string {
  const p = activeThreats();
  return p.groups.filter(g => g.items.length).map(g => `<b>${esc(g.name)}</b>${g.items.map(t => `<button data-sys="${esc(t.name)}">${esc(t.name)}</button>`).join('')}`).join('') + `<b>Other</b><button data-sys="">Custom</button>`;
}

function setMode(sys: string | null): void {
  placing = sys;
  $('vthreat').classList.toggle('on', sys != null);
  $('map').classList.toggle('placing', sys != null);
  $('vthmenu').classList.remove('open');
}

function place(ll: LatLon): void {
  const sys = placing || '', p = activeThreats(), g = sys ? presetGroup(p, sys) : null;
  const r = { id: uid(), sys, grid: mgrsStr(ll[0], ll[1], 8) } as DataRow;
  const ty = g ? threatType(g) : null;
  if (ty) r.type = ty;
  if (sys) { for (const gg of p.groups) for (const t of gg.items) if (t.name === sys && Number.isFinite(t.km)) r.rng = String(t.km); }
  rows().push(r);
  setMode(null);
  save(); redraw();
}

export function initThreatTool(m: L.Map, draw: () => void): void {
  map = m; redraw = draw;
  const menu = $('vthmenu');
  $('vthreat').onclick = e => {
    e.stopPropagation();
    if (placing != null) { setMode(null); return; }
    menu.innerHTML = menuHtml();
    const r = $('vthreat').getBoundingClientRect();
    menu.style.left = Math.max(8, Math.min(innerWidth - 210, r.left)) + 'px';
    menu.classList.toggle('open');
  };
  menu.onclick = e => {
    const b = (e.target as HTMLElement).closest('[data-sys]') as HTMLElement | null;
    if (!b) return;
    setMode(b.dataset.sys!);
    flash('Click the map to place the threat. Esc to cancel.');
  };
  document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#vthmenu,#vthreat')) menu.classList.remove('open'); });
  map.on('click', (e: L.LeafletMouseEvent) => { if (placing != null) place([e.latlng.lat, e.latlng.lng]); });
  addEventListener('keydown', e => { if (placing != null && e.key === 'Escape' && $('viewer').classList.contains('act')) { e.preventDefault(); setMode(null); } });

  const svg = $('vgrid') as unknown as SVGSVGElement;
  let drag: { r: DataRow; id: number; moved: boolean; x: number; y: number } | null = null;
  svg.addEventListener('pointerdown', e => {
    const h = (e.target as Element).closest('.vth') as SVGElement | null;
    if (!h || placing != null) return;
    const r = rows().find(q => q.id === h.dataset.tid);
    if (!r) return;
    e.preventDefault(); e.stopPropagation();
    drag = { r, id: e.pointerId, moved: false, x: e.clientX, y: e.clientY };
    map.dragging.disable();
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
    drag.moved = true;
    const b = $('map').getBoundingClientRect(), ll = map.containerPointToLatLng([e.clientX - b.left, e.clientY - b.top]);
    drag.r.grid = mgrsStr(ll.lat, ll.lng, 8);
    redraw();
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    map.dragging.enable();
    if (d.moved) { save(); redraw(); }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
}
