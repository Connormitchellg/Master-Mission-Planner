import { describe, expect, it } from 'vitest';
import { TEMPLATES, TPL, BASE_DECK, REF_ORDER, refInsertAt, libraryGroups, entryPages, textLines, fmtDate, type Ctx } from '../client/src/deck/templates';
import type { Scope } from '../client/src/data/types';

const scope = (rows: Record<string, any[]> = {}, brief: Record<string, string> = {}): Scope => ({
  id: 'm', comm: [['AAT', 'JTAC', 'SEMINOLE 21', '251.2', 'RED']], stack: [], tpl: '', data: null, points: [], lines: [], els: {}, vis: {},
  pw: 6, pt: 8, cint: 50, cidx: 5, mvOver: false, mvVal: '', obase: 'contour', slides: [], slide: null, rows, brief,
} as unknown as Scope);
const ctx = (sc: Scope): Ctx => ({ sc, mission: 'M1', master: 'Road to War', slides: [], caps: new Map() });
const texts = (nodes: any[]): string => JSON.stringify(nodes);

describe('brief deck templates', () => {
  it('standard deck uses only known templates', () => {
    for (const id of [...BASE_DECK, ...REF_ORDER]) expect(TPL[id], id).toBeTruthy();
  });
  it('starter deck is the minimal set', () => {
    expect(BASE_DECK).toEqual(['cover', 'p-slap', 'threats', 'conops', 'p-oad', 'admin']);
  });
  it('library lists every template once, grouped', () => {
    const ids = libraryGroups().flatMap(g => g.items.map(t => t.id));
    expect(ids.sort()).toEqual(TEMPLATES.map(t => t.id).sort());
  });
  it('adds library slides in briefing order', () => {
    const deck = BASE_DECK.map(t => ({ t }));
    expect(refInsertAt(deck, 'wx')).toBe(1);
    expect(refInsertAt(deck, 'acms')).toBe(5);
    expect(refInsertAt(deck, 'questions')).toBe(6);
    expect(refInsertAt([], 'cover')).toBe(0);
    expect(new Set(TEMPLATES.map(t => t.id)).size).toBe(TEMPLATES.length);
  });
  it('every template lays out an empty mission', () => {
    for (const t of TEMPLATES) {
      const pg = entryPages(ctx(scope()), { id: 'x', t: t.id });
      expect(pg.length, t.id).toBeGreaterThan(0);
      for (const v of t.variants || []) expect(entryPages(ctx(scope()), { id: 'x', t: t.id, v: v.id }).length).toBeGreaterThan(0);
    }
  });
  it('fills the threat table and drafts a highlighted conclusion', () => {
    const sc = scope({ threats: [{ id: 'a', sys: 'SA-8', rng: '10', lvl: 'H' }, { id: 'b', sys: 'ZSU', lvl: 'M' }] });
    const pg = entryPages(ctx(sc), { id: 'x', t: 'threats' });
    expect(pg).toHaveLength(1);
    const s = texts(pg[0].nodes);
    expect(s).toContain('SA-8'); expect(s).toContain('10 km'); expect(s).toContain('HIGH');
    expect(s).toContain('Overall threat is HIGH'); expect(s).toContain('FFFF00');
    const own = entryPages(ctx(scope({ threats: [{ id: 'a', sys: 'SA-8', lvl: 'H' }] }, { thconc: 'Mitigated to MED' })), { id: 'x', t: 'threats' });
    expect(texts(own[0].nodes)).toContain('Mitigated to MED');
    expect(texts(own[0].nodes)).not.toContain('FFFF00');
  });
  it('puts 1, 2 or 4 items on a page', () => {
    const efst = Array.from({ length: 5 }, (_, i) => ({ id: 'e' + i, task: 'T' + i }));
    const n = (v: string) => entryPages(ctx(scope({ efst })), { id: 'x', t: 'efst', v }).length;
    expect(n('1')).toBe(5); expect(n('2')).toBe(3); expect(n('4')).toBe(2);
  });
  it('carries long tables onto more pages', () => {
    const risk = Array.from({ length: 40 }, (_, i) => ({ id: 'r' + i, hazard: 'Hazard ' + i, mit: 'Mitigation text '.repeat(6) }));
    const pg = entryPages(ctx(scope({ risk })), { id: 'x', t: 'risk' });
    expect(pg.length).toBeGreaterThan(2);
    const rows = pg.flatMap(p => p.nodes.filter((n: any) => n.k === 'table').map((n: any) => n.rows.length - 1)).reduce((a, b) => a + b, 0);
    expect(rows).toBe(40);
  });
  it('fills the comm plan from the comm card', () => {
    expect(texts(entryPages(ctx(scope()), { id: 'x', t: 'comm' })[0].nodes)).toContain('SEMINOLE 21');
  });
  it('lists ACMs placed on the OAD or added on the Data page', () => {
    const sc = scope();
    (sc as any).points = [{ id: 'h', kind: 'HA', num: 'W30', name: 'HA WENDY', lat: 33.25, lon: -115.33, elev: 800, wk: 2, hk: 1.5, fah: '090-120', alt: '300-800' },
      { id: 'b', kind: 'BP', num: 'W31', name: 'BP SALLY', lat: NaN, lon: NaN, elev: null }];
    expect(REF_ORDER).toContain('acms');
    const s = texts(entryPages(ctx(sc), { id: 'x', t: 'acms' })[0].nodes);
    expect(s).toContain('HA WENDY'); expect(s).toContain('090-120'); expect(s).toContain('2 x 1.5'); expect(s).toContain('BP SALLY');
  });
  it('marks missing product slides', () => {
    const pg = entryPages(ctx(scope()), { id: 'x', t: 'p-oad' });
    expect(pg[0].ph).toBe(true);
  });
  it('helpers', () => {
    expect(textLines('a'.repeat(100), 100, 10)).toBeGreaterThan(5);
    expect(fmtDate('2026-04-04')).toBe('4 APR 2026');
  });
});
