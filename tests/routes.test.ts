import { describe, expect, it } from 'vitest';
import { syncRoutes, routeToWaypoints, routeText, newWaypoint } from '../client/src/data/routes';
import { LISTS, setCell, getCell } from '../client/src/data/brief';
import { buildDoc } from '../client/src/data/migrate';
import { mgrsStr } from '../client/src/lib/mgrs';

const pt = (id: string, num: string, lat: number, lon: number, kind = 'W'): any => ({ id, kind, num, name: 'WPT ' + num.slice(1), lat, lon, elev: 100 });

describe('routes from waypoints', () => {
  it('follows its waypoints and forgets deleted ones', () => {
    const points = [pt('a', 'W30', 33, -115), pt('b', 'W31', 33.1, -115.1)], l: any = { id: 'r', kind: 'route', pts: [], wp: ['a', 'b'] };
    syncRoutes(points, [l]);
    expect(l.pts).toEqual([[33, -115], [33.1, -115.1]]);
    points[1].lat = 33.2; syncRoutes(points, [l]);
    expect(l.pts[1][0]).toBe(33.2);
    syncRoutes([points[0]], [l]);
    expect(l.wp).toEqual(['a']); expect(l.pts).toHaveLength(1);
  });
  it('turns a drawn route into waypoints, reusing a point already there', () => {
    const points = [pt('ip', 'W30', 33, -115, 'IP')], l: any = { id: 'r', kind: 'route', pts: [[33, -115], [33.1, -115.1], [33.2, -115.2]] };
    routeToWaypoints(l, points);
    expect(l.wp).toEqual(['ip', 'rw1', 'rw2']);
    expect(points.map(p => p.num)).toEqual(['W30', 'W31', 'W32']);
    expect(routeText(l, points)).toBe('W30 WPT 30\nW31 WPT 31\nW32 WPT 32');
  });
  it('edits a route on the Data page by point number, name or grid', () => {
    const sc: any = { points: [pt('a', 'W30', 33, -115), { ...pt('b', 'W31', 33.1, -115.1), name: 'BRAVO' }], lines: [] };
    const l: any = { id: 'r', kind: 'route', pts: [], wp: [] }, c = LISTS.routes.cols.find(x => x.id === 'grids')!;
    let n = 0;
    const r = setCell(LISTS.routes, l, c, `w30\nbravo\n${mgrsStr(33.2, -115.2, 10)}`, null, sc, () => 'n' + n++);
    expect(r.ok).toBe(true); expect(r.made).toHaveLength(1);
    expect(l.wp).toEqual(['a', 'b', 'n0']); expect(sc.points[2].num).toBe('W32');
    expect(getCell(LISTS.routes, l, c, sc).split('\n')[1]).toBe('W31 BRAVO');
    expect(setCell(LISTS.routes, l, c, 'nowhere', null, sc, () => 'x').ok).toBe(false);
    expect(l.wp).toEqual(['a', 'b', 'n0']);
  });
  it('gives existing routes waypoints when a document loads', () => {
    const d = buildDoc({ v4: { masters: [{ id: 'm', name: 'M', points: [], lines: [{ id: 'r', kind: 'route', style: 'dashed', name: 'RTE 1', pts: [[33, -115], [33.1, -115.1]], arrow: true, lpos: 'start' }], slides: [], missions: [] }], cm: 'm', cur: 'master', mig5: 1, mig6: 1, mig7: 1 } });
    const m: any = d.masters[0];
    expect(m.lines[0].wp).toEqual(['rw0', 'rw1']); expect(m.points).toHaveLength(2); expect(d.mig9).toBe(1);
  });
  it('numbers new waypoints in the WPT series', () => {
    const pts: any[] = [pt('t', 'T60', 0, 0, 'T')];
    expect(newWaypoint(pts, [1, 1], 'x').num).toBe('W30');
  });
});
