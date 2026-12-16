import { describe, expect, it } from 'vitest';
import { buildDoc, fixSlides, isPristine, mergeDocs, parseImport, EXPORT_FORMAT, LEGACY_EXPORT_FORMAT } from '../client/src/data/migrate';

const v4 = () => ({
  masters: [{ id: 'm1', name: 'Generic Road to War', points: [], lines: [], slides: [], missions: [{ id: 'x1', name: 'One', points: [], lines: [], slides: [{ id: 's1', type: 'oad', name: 'OAD 1', frame: { c: [33, -117], scale: 50000, w: 10, h: 7.5 } }], slide: 's1' }] }],
  cm: 'm1', cur: 'master', mig5: 1,
});

describe('documents', () => {
  it('starts a new document with one default master mission', () => {
    const d = buildDoc({}, 0);
    expect(d.masters).toHaveLength(1);
    expect(d.masters[0].name).toBe('Generic Road to War');
    expect(d.masters[0].missions).toEqual([]);
    expect(d.masters[0].comm![0]).toEqual(['', '', '', '', '']);
    expect(d.masters[0].tpl).toBe('TPL');
    expect(isPristine(d)).toBe(true);
  });

  it('moves master overlays into an "Earlier work" mission once', () => {
    const d = buildDoc({ v4: { masters: [{ id: 'm1', name: 'M', points: [{ id: 'p' }], lines: [], slides: [], frame: { c: [1, 2], scale: 50000, w: 10, h: 7.5 }, missions: [] }], cm: 'm1', cur: 'master' } });
    expect(d.mig5).toBe(1);
    expect(d.masters[0].points).toEqual([]);
    expect(d.masters[0].missions[0].name).toBe('Earlier work');
    expect(d.masters[0].missions[0].slides[0].type).toBe('oad');
  });

  it('upgrades the oldest storage format', () => {
    const d = buildDoc({ v3: { std: { points: [], lines: [], slides: [] }, missions: [{ id: 'a', name: 'A' }], view: { zoom: 9 } } });
    expect(d.masters[0].missions.map(m => m.name)).toEqual(['A']);
    expect(d.view).toEqual({ zoom: 9 });
  });

  it('repairs slides', () => {
    const M: any = { slides: [{ id: 'e', type: 'elev', name: 'E', base: 'gone' }, { id: 'o', type: 'oad', name: 'OAD', frame: { c: [0, 0] } }], slide: 'missing' };
    fixSlides(M, M);
    expect(M.slides[0].base).toBe('o');
    expect(M.slides[1].name).toBe('OAD 1');
    expect(M.slide).toBe('e');
  });
});

describe('import', () => {
  it('reads the old app export, this app export and a bare document', () => {
    const legacy = { format: LEGACY_EXPORT_FORMAT, storage: { 'oadbuilder.v4': JSON.stringify(v4()), 'oadbuilder.v2': null, 'oadbuilder.v3': null } };
    expect(parseImport(legacy).masters[0].missions[0].name).toBe('One');
    expect(parseImport({ format: EXPORT_FORMAT, doc: v4() }).masters[0].id).toBe('m1');
    expect(parseImport(v4()).cm).toBe('m1');
    expect(() => parseImport({ hello: 1 })).toThrow();
    expect(() => parseImport({ format: LEGACY_EXPORT_FORMAT, storage: {} })).toThrow();
  });

  it('replaces a pristine document and merges into one in use', () => {
    const inc = buildDoc({ v4: v4() });
    const fresh = buildDoc({}, 0);
    expect(mergeDocs(fresh, inc).doc.masters.map(m => m.id)).toEqual(['m1']);
    const used = buildDoc({ v4: { masters: [{ id: 'm0', name: 'Mine', missions: [{ id: 'q', name: 'Q' }] }], cm: 'm0', cur: 'master', mig5: 1 } });
    const r = mergeDocs(used, inc);
    expect(r.doc.masters.map(m => m.id)).toEqual(['m0', 'm1']);
    expect(r.added).toBe(1);
    expect(mergeDocs(r.doc, inc).replaced).toBe(1);
  });
});
