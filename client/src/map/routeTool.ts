/* Building routes on the planning map, and dragging points there. A route is a chain of waypoints:
   a click on an existing waypoint, IP, OP or LZ uses that point; a click anywhere else makes a new
   waypoint. Points are shared records, so a move here shows on every OAD, table and route. */
import type L from 'leaflet';
import { S, LNS, save } from '../state';
import { $, uid, flash } from '../lib/dom';
import type { LatLon } from '../lib/mgrs';
import type { OverlayLine, OverlayPoint } from '../data/types';
import { newWaypoint, syncRoutes } from '../data/routes';
import { fetchElev } from '../oad/overlayEditor';

interface RDraft { ids: string[]; made: string[]; cur?: [number, number] }
let rd: RDraft | null = null;
let map: L.Map;
let redraw: () => void = () => {};

const ROUTE_COL = '#9dff3a';
const draggable = (p: OverlayPoint): boolean => Number.isFinite(p.lat) && p.kind !== 'HA' && p.kind !== 'BP';

/** Route draft and drag handles on the map SVG. */
export function routeToolSvg(px: (ll: LatLon) => [number, number], ptsOn: boolean): string {
  let o = '';
  if (rd) {
    const by = new Map((S.points as OverlayPoint[]).map(p => [p.id, p]));
    const q = rd.ids.map(id => by.get(id)).filter((p): p is OverlayPoint => !!p).map(p => px([p.lat, p.lon]));
    if (rd.cur && q.length) q.push(rd.cur);
    if (q.length > 1) o += `<path d="M${q.map(v => v[0].toFixed(1) + ' ' + v[1].toFixed(1)).join('L')}" fill="none" stroke="${ROUTE_COL}" stroke-width="2.5" stroke-dasharray="10 6" opacity=".85"/>`;
  }
  if (ptsOn || rd) for (const p of S.points as OverlayPoint[]) {
    if (!draggable(p)) continue;
    const [x, y] = px([p.lat, p.lon]);
    o += `<circle class="vh${rd ? ' pick' : ''}" data-pid="${p.id}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="10" fill="#000" fill-opacity="0"/>`;
  }
  return o;
}

function setBtn(): void {
  const b = $('vroute');
  b.classList.toggle('on', !!rd);
  b.textContent = rd ? 'Finish route' : 'Route';
  $('map').classList.toggle('routing', !!rd);
  if (rd) map.doubleClickZoom.disable(); else map.doubleClickZoom.enable();
}

function start(): void { rd = { ids: [], made: [] }; setBtn(); flash('Click points or the map. Enter to finish, Esc to cancel.'); }

function cancel(): void {
  if (!rd) return;
  const made = new Set(rd.made);
  S.points = (S.points as OverlayPoint[]).filter(p => !made.has(p.id));
  rd = null; setBtn(); save(); redraw();
}

function finish(): void {
  if (!rd) return;
  if (rd.ids.length < 2) { cancel(); return; }
  const l: OverlayLine = { id: uid(), kind: 'route', style: 'dashed', name: 'RTE ' + (LNS().filter(x => x.kind === 'route').length + 1), pts: [], arrow: true, lpos: 'start', rtype: 'Ingress', wp: rd.ids };
  S.lines.push(l);
  syncRoutes(S.points, [l]);
  for (const id of rd.made) { const p = (S.points as OverlayPoint[]).find(q => q.id === id); if (p) fetchElev(p); }
  rd = null; setBtn(); save(); redraw();
  flash(`${l.name} added.`);
}

function addPoint(p: OverlayPoint): void {
  if (!rd) return;
  if (rd.ids[rd.ids.length - 1] === p.id) return;
  rd.ids.push(p.id);
  redraw();
}

export function initRouteTool(m: L.Map, draw: () => void): void {
  map = m; redraw = draw;
  $('vroute').onclick = () => { if (rd) finish(); else start(); };
  map.on('click', (e: L.LeafletMouseEvent) => {
    if (!rd) return;
    if ((e.originalEvent.target as Element).closest?.('.vh')) return;
    const last = rd.ids.length ? (S.points as OverlayPoint[]).find(p => p.id === rd!.ids[rd!.ids.length - 1]) : null;
    if (last) { const a = map.latLngToContainerPoint([last.lat, last.lon]), b = e.containerPoint; if (Math.hypot(a.x - b.x, a.y - b.y) < 8) return; }
    const p = newWaypoint(S.points, [e.latlng.lat, e.latlng.lng], uid());
    rd.made.push(p.id);
    addPoint(p);
  });
  map.on('dblclick', () => { if (rd) finish(); });
  map.on('mousemove', (e: L.LeafletMouseEvent) => { if (rd && rd.ids.length) { rd.cur = [e.containerPoint.x, e.containerPoint.y]; redraw(); } });
  addEventListener('keydown', e => {
    if (!rd || !$('viewer').classList.contains('act')) return;
    if ((e.target as HTMLElement).closest?.('input,textarea,select')) return;
    if (e.key === 'Enter') { e.preventDefault(); finish(); }
    else if (e.key === 'Escape') { e.preventDefault(); cancel(); }
    else if (e.key === 'Backspace' && rd.ids.length) {
      e.preventDefault();
      const id = rd.ids.pop()!;
      if (rd.made.includes(id) && !rd.ids.includes(id)) { rd.made = rd.made.filter(x => x !== id); S.points = (S.points as OverlayPoint[]).filter(p => p.id !== id); }
      redraw();
    }
  });

  /* point handles: pick into the route while building, drag otherwise */
  const svg = $('vgrid') as unknown as SVGSVGElement;
  let drag: { p: OverlayPoint; id: number; moved: boolean; x: number; y: number } | null = null;
  svg.addEventListener('pointerdown', e => {
    const h = (e.target as Element).closest('.vh') as SVGElement | null;
    if (!h) return;
    const p = (S.points as OverlayPoint[]).find(q => q.id === h.dataset.pid);
    if (!p) return;
    e.preventDefault(); e.stopPropagation();
    if (rd) { addPoint(p); return; }
    drag = { p, id: e.pointerId, moved: false, x: e.clientX, y: e.clientY };
    map.dragging.disable();
    svg.setPointerCapture(e.pointerId);
  });
  svg.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 3) return;
    drag.moved = true;
    const r = $('map').getBoundingClientRect(), ll = map.containerPointToLatLng([e.clientX - r.left, e.clientY - r.top]);
    drag.p.lat = ll.lat; drag.p.lon = ll.lng;
    syncRoutes(S.points, S.lines);
    redraw();
  });
  const end = (e: PointerEvent) => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    drag = null;
    map.dragging.enable();
    if (d.moved) { fetchElev(d.p); save(); redraw(); }
  };
  svg.addEventListener('pointerup', end);
  svg.addEventListener('pointercancel', end);
}
