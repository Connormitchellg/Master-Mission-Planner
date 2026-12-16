/* UTM grid lines in screen space for a Leaflet map. */
import type L from 'leaflet';
import { ll2utm, utm2ll, type LatLon } from '../lib/mgrs';
import { brg } from '../lib/geo';

export interface GridLine { v: number; kind: 'e' | 'n'; pts: number[][] }

type ToPx = (lat: number, lon: number) => [number, number];
type ToLL = (x: number, y: number) => LatLon;

/** Screen projection of a Leaflet map, for gridLines. */
export const mapProj = (map: L.Map): [ToPx, ToLL] => [
  (lat, lon) => { const p = map.latLngToContainerPoint([lat, lon]); return [p.x, p.y]; },
  (x, y) => { const l = map.containerPointToLatLng([x, y]); return [l.lat, l.lng]; },
];

/** UTM grid lines over a w x h pixel area; toPx / toLL map lat/lon to that area's pixels and back. */
export function gridLines(toPx: ToPx, toLL: ToLL, w: number, h: number, step: number, zone: number, south: boolean): GridLine[] {
  const corners = [[0, 0], [w, 0], [0, h], [w, h], [w / 2, 0], [w / 2, h], [0, h / 2], [w, h / 2]].map(p => {
    const ll = toLL(p[0], p[1]);
    return ll2utm(ll[0], ll[1], zone);
  });
  const Es = corners.map(c => c.E), Ns = corners.map(c => c.N);
  const e0 = Math.floor(Math.min(...Es) / step) * step - step, e1 = Math.ceil(Math.max(...Es) / step) * step + step;
  const n0 = Math.floor(Math.min(...Ns) / step) * step - step, n1 = Math.ceil(Math.max(...Ns) / step) * step + step;
  if ((e1 - e0) / step > 400 || (n1 - n0) / step > 400) return [];
  const P = (E: number, N: number) => { const [la, lo] = utm2ll(E, N, zone, south); return toPx(la, lo); };
  const out: GridLine[] = [], segs = 8;
  for (let e = e0; e <= e1; e += step) { const pts: number[][] = []; for (let i = 0; i <= segs; i++) pts.push(P(e, n0 + (n1 - n0) * i / segs)); out.push({ v: e, kind: 'e', pts }); }
  for (let n = n0; n <= n1; n += step) { const pts: number[][] = []; for (let i = 0; i <= segs; i++) pts.push(P(e0 + (e1 - e0) * i / segs, n)); out.push({ v: n, kind: 'n', pts }); }
  return out;
}

/** Where a polyline crosses x (axis 'x') or y (axis 'y'): the other coordinate, or null. */
export function along(pts: number[][], val: number, axis: 'x' | 'y'): number | null {
  const a = axis === 'y' ? 1 : 0, b = 1 - a;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i], q = pts[i + 1];
    const lo = Math.min(p[a], q[a]), hi = Math.max(p[a], q[a]);
    if (val >= lo && val <= hi && hi > lo) { const t = (val - p[a]) / (q[a] - p[a]); return p[b] + t * (q[b] - p[b]); }
  }
  return null;
}

/** Clockwise angle of grid north from true north at c (screen angle on a north-up web-mercator map, which is conformal). */
export function gridNorthAng(c: LatLon): number {
  const u = ll2utm(c[0], c[1]), b = brg(utm2ll(u.E, u.N - 500, u.zone, u.south), utm2ll(u.E, u.N + 500, u.zone, u.south));
  return b > 180 ? b - 360 : b;
}
