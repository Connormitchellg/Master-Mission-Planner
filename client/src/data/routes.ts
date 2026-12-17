/* Routes are built from waypoints: a route holds the ids of its points in order (wp), and its line (pts)
   follows those points wherever they are moved: map, OAD or Data page. Pure, no DOM. */
import type { OverlayLine, OverlayPoint, PointKind } from './types';
import type { LatLon } from '../lib/mgrs';
import { nextPointNum, POINT_NAMES } from './brief';
import { distNM } from '../lib/geo';

const placed = (p: OverlayPoint): boolean => Number.isFinite(p.lat) && Number.isFinite(p.lon);
const numOf = (num: string): number => +String(num).replace(/\D/g, '') || 0;

/** Points a route passes through, in order. Deleted points are skipped; unplaced ones too unless all is set. */
export function routePoints(l: OverlayLine, points: OverlayPoint[], all = false): OverlayPoint[] {
  const by = new Map(points.map(p => [p.id, p]));
  return (l.wp || []).map(id => by.get(id)).filter((p): p is OverlayPoint => !!p && (all || placed(p)));
}

/** Brings every route line onto its waypoints and forgets waypoints that were deleted. */
export function syncRoutes(points: OverlayPoint[], lines: OverlayLine[]): void {
  const ids = new Set(points.map(p => p.id));
  for (const l of lines) {
    if (!l.wp) continue;
    if (l.wp.some(id => !ids.has(id))) l.wp = l.wp.filter(id => ids.has(id));
    l.pts = routePoints(l, points).map(p => [p.lat, p.lon] as LatLon);
  }
}

/** A new waypoint in the WPT series. */
export function newWaypoint(points: OverlayPoint[], ll: LatLon, id: string, kind: PointKind = 'W'): OverlayPoint {
  const num = nextPointNum(points, kind);
  const p: OverlayPoint = { id, kind, num, name: POINT_NAMES[kind] + ' ' + numOf(num), lat: ll[0], lon: ll[1], elev: null };
  points.push(p);
  return p;
}

/** Point within 30 m of a position that a route can pass through (not a TRP or ACM). */
export function routePointAt(points: OverlayPoint[], ll: LatLon, m = 30): OverlayPoint | null {
  let best: OverlayPoint | null = null, bd = m;
  for (const p of points) {
    if (!placed(p) || p.kind === 'T' || p.kind === 'HA' || p.kind === 'BP') continue;
    const d = distNM([p.lat, p.lon], ll) * 1852;
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}

/** Gives a route drawn as a bare line its own waypoints (ids made from the route id, so copies match). */
export function routeToWaypoints(l: OverlayLine, points: OverlayPoint[]): void {
  if (l.wp) return;
  l.wp = l.pts.map((ll, i) => (routePointAt(points, ll) || newWaypoint(points, ll, `${l.id}w${i}`)).id);
}

/** Route waypoints as text, one per line: "W30 WPT 30". */
export function routeText(l: OverlayLine, points: OverlayPoint[]): string {
  return routePoints(l, points, true).map(p => `${p.num} ${p.name}`.trim()).join('\n');
}
