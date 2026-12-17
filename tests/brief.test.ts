import { describe, expect, it } from 'vitest';
import { BRIEF, LISTS, FIELDS, isList, getField, setField, listItems, getCell, setCell, addItem, removeItem, nextPointNum } from '../client/src/data/brief';
import { buildDoc } from '../client/src/data/migrate';
import { gridOf } from '../client/src/lib/mgrs';
import type { OverlayLine, OverlayPoint, Scope } from '../client/src/data/types';

const scope = (): Scope => ({
  id: 'x', comm: [['', '', '', '', '']], stack: [['', '']], tpl: 'TPL', data: { oca: '', zoom: '', cntr: '', bingo: '', ver: '' },
  points: [], lines: [], els: {}, vis: {}, pw: 6, pt: 8, cint: 50, cidx: 5, mvOver: false, mvVal: '', obase: 'contour', slides: [], slide: null,
});
const NEAR: [number, number] = [33.07, -117.44];

describe('brief template', () => {
  it('has unique ids across fields and lists', () => {
    const ids = BRIEF.flatMap(s => s.items.map(i => i.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(Object.keys(LISTS).length + Object.keys(FIELDS).length).toBe(ids.length);
    for (const s of BRIEF) for (const it of s.items) if (isList(it)) expect(new Set(it.cols.map(c => c.id)).size).toBe(it.cols.length);
  });

  it('stores plain fields in scope.brief and linked fields at their path', () => {
    const sc = scope();
    setField(sc, FIELDS.general, 'Situation text');
    setField(sc, FIELDS.bingo, '900');
    setField(sc, FIELDS.tpl, 'TPL\n1) IDF');
    expect(sc.brief).toEqual({ general: 'Situation text' });
    expect(sc.data!.bingo).toBe('900');
    expect(sc.tpl).toBe('TPL\n1) IDF');
    expect(getField(sc, FIELDS.bingo)).toBe('900');
    setField(sc, FIELDS.general, '');
    expect(sc.brief).toEqual({});
  });

  it('adds data rows and edits their cells', () => {
    const sc = scope(), L = LISTS.threats;
    const r = addItem(sc, L, 'r1');
    expect(setCell(L, r, L.cols.find(c => c.id === 'sys')!, 'SA-8', NEAR).ok).toBe(true);
    setCell(L, r, L.cols.find(c => c.id === 'grid')!, '11S MS 60000 60000', NEAR);
    expect(sc.rows!.threats).toEqual([{ id: 'r1', sys: 'SA-8', grid: '11S MS 6000 6000' }]);
    removeItem(sc, L, r);
    expect(sc.rows!.threats).toEqual([]);
  });

  it('ACMs are the HA/BP overlay points: unplaced until a grid is given', () => {
    const sc = scope(), L = LISTS.acms;
    const p = addItem(sc, L, 'a1') as OverlayPoint;
    expect(p.kind).toBe('HA');
    expect(p.num).toBe('W30');
    expect(p.wk).toBe(1.6);
    expect(Number.isFinite(p.lat)).toBe(false);
    const g = L.cols.find(c => c.id === 'grid')!;
    expect(setCell(L, p, g, 'nonsense', NEAR).ok).toBe(false);
    const r = setCell(L, p, g, 'MS 605 605', NEAR);
    expect(r).toEqual({ ok: true, moved: true });
    expect(getCell(L, p, g)).toBe(gridOf(p.lat, p.lon));
    setCell(L, p, L.cols.find(c => c.id === 'size')!, '2 x 1.5', NEAR);
    expect([p.wk, p.hk]).toEqual([2, 1.5]);
    setCell(L, p, L.cols.find(c => c.id === 'kind')!, 'BP', NEAR);
    expect(p.kind).toBe('BP');
    expect(p.name).toBe('BP 30');
    expect(listItems(sc, L)).toEqual([p]);
    expect(listItems(sc, LISTS.targets)).toEqual([]);
  });

  it('shares W numbers between waypoints, LZs and ACMs, T numbers for targets', () => {
    const sc = scope();
    addItem(sc, LISTS.acms, 'a');
    addItem(sc, LISTS.points, 'b');
    expect(nextPointNum(sc.points, 'LZ')).toBe('W32');
    expect(nextPointNum(sc.points, 'T')).toBe('T60');
  });

  it('routes and phase lines are overlay lines of that kind', () => {
    const sc = scope(), L = LISTS.routes;
    const l = addItem(sc, L, 'r') as OverlayLine;
    expect(l.kind).toBe('route');
    expect(l.arrow).toBe(true);
    const g = L.cols.find(c => c.id === 'grids')!;
    expect(setCell(L, l, g, 'MS 570 580\nMS 590 590', NEAR).ok).toBe(true);
    expect(l.pts).toHaveLength(2);
    expect(setCell(L, l, g, 'MS 570 580\nbad', NEAR).ok).toBe(false);
    expect(l.pts).toHaveLength(2);
    sc.lines.push({ id: 'old', style: 'solid', name: '', pts: [], arrow: false, lpos: 'start' });
    expect(listItems(sc, L)).toEqual([l]);
    expect(listItems(sc, LISTS.pl)).toEqual([]);
  });

  it('comm plan and altitude stack edit the OAD blocks', () => {
    const sc = scope(), L = LISTS.comm;
    const r = addItem(sc, L, 'c');
    setCell(L, r, L.cols[2], 'VIPER 91', NEAR);
    expect(sc.comm![1]).toEqual(['', '', 'VIPER 91', '', '']);
    removeItem(sc, L, r);
    expect(sc.comm).toHaveLength(1);
  });
});

describe('local points', () => {
  it('seeds Southern California airfields once', () => {
    const d = buildDoc({}, 0);
    expect(d.mig7).toBe(1);
    expect(d.local!.length).toBeGreaterThan(90);
    const nkx = d.local!.find(a => a.ident === 'KNKX')!;
    expect(nkx.type).toBe('Military airfield');
    expect(nkx.lat).toBeCloseTo(32.87, 1);
    const kept = buildDoc({ v4: { ...d, local: [] } });
    expect(kept.local).toEqual([]);
  });
});
