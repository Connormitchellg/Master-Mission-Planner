import { describe, expect, it } from 'vitest';
import { buildDoc, fixSlides, isPristine, mergeDocs, parseImport, EXPORT_FORMAT, LEGACY_EXPORT_FORMAT, copyMission, missionFrom, fillGeneric } from '../client/src/data/migrate';
import { GEN_STACK, GEN_TPL } from '../client/src/data/defaults';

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
    expect(d.masters[0].tpl).toBe(GEN_TPL);
    expect(d.masters[0].stack).toEqual(GEN_STACK);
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

describe('sample info blocks', () => {
  it('clears untouched sample values, refills the generic stack and TPL, keeps edited ones', () => {
    const sample = { comm: [['A3*', 'DASC / TAC(A)', 'BLACKLIST / SCARFACE 74', 'F914', 'BOLT'], ['A4*', 'TAD PRI', 'SEMINOLE 21', 'F919', 'CARBON'], ['26*', 'TAD ALT', 'SEMINOLE 21', '253.25', 'BRASS'], ['A1*', 'INTFLT', 'VIPER 91', 'A01.225', 'NICKEL']],
      stack: [['24-28K', 'UAS'], ['23K', 'FW OUT'], ['22K', 'FW IN'], ['10-21K', 'FW CAS/DAS'], ["6000' MSL", 'COORD LVL'], ['SFC-6K MSL', 'RW']],
      tpl: 'TPL\n1) IDF\n2) ARMOR\n3) MECH\n4) SAM/ADA*\n5) TECH & PERS', data: { oca: '500', ver: 'v1.0' } };
    const edited = { comm: [['A1', 'MINE', 'X 11', '123.4', 'RED']], tpl: 'TPL\n1) ARMOR', data: { ver: 'v2' } };
    const d = buildDoc({ v4: { masters: [{ id: 'm', name: 'M', points: [], lines: [], slides: [], ...sample, missions: [{ id: 'x', name: 'X', points: [], lines: [], slides: [], ...edited }] }], cm: 'm', cur: 'master', mig5: 1 } });
    const m: any = d.masters[0], x: any = m.missions[0];
    expect(m.comm[0]).toEqual(['', '', '', '', '']); expect(m.stack).toEqual(GEN_STACK);
    expect(m.tpl).toBe(GEN_TPL); expect(m.data).toEqual({ oca: '500', ver: '' });
    expect(x.comm).toEqual(edited.comm); expect(x.tpl).toBe(edited.tpl); expect(x.data.ver).toBe('v2');
    expect(d.mig6).toBe(1);
    expect(d.mig10).toBe(1);
  });
  it('fills only blank stack and TPL', () => {
    const blank: any = { stack: [['', ''], ['', '']], tpl: 'TPL' }, own: any = { stack: [['5K', 'RW']], tpl: 'TPL\n1) ARMOR' };
    fillGeneric(blank); fillGeneric(own);
    expect(blank.stack).toEqual(GEN_STACK); expect(blank.tpl).toBe(GEN_TPL);
    expect(own.stack).toEqual([['5K', 'RW']]); expect(own.tpl).toBe('TPL\n1) ARMOR');
  });
});

describe('copy mission to another master', () => {
  it('keeps its overlays and the blocks it took from its old master', () => {
    const from: any = { id: 'm1', comm: [['A1', 'X', 'Y', '1', 'RED']], stack: [['1K', 'RW']], tpl: 'TPL\n1) IDF', data: { ver: 'v3' } };
    const x: any = { id: 'x', name: 'Op', comm: null, stack: [['2K', 'FW']], tpl: null, data: null, points: [{ id: 'p' }], lines: [], slides: [{ id: 's' }] };
    const c: any = copyMission(x, from, 'y');
    expect(c.id).toBe('y'); expect(c.name).toBe('Op');
    expect(c.comm).toEqual(from.comm); expect(c.stack).toEqual([['2K', 'FW']]); expect(c.tpl).toBe(from.tpl); expect(c.data).toEqual({ ver: 'v3' });
    expect(c.points).toEqual([{ id: 'p' }]); expect(c.slides).toEqual([{ id: 's' }]);
    c.comm[0][0] = 'Z'; expect(from.comm[0][0]).toBe('A1'); expect(x.comm).toBeNull();
  });
});

describe('master only pre-fills', () => {
  const master = (): any => ({ id: 'm', name: 'M', comm: [['A1', 'DASC', 'X', '1', 'RED']], stack: [['1K', 'RW']], tpl: 'TPL\n1) IDF', data: { oca: '500' },
    points: [{ id: 'p', kind: 'HA' }], lines: [{ id: 'l', kind: 'route' }], slides: [{ id: 's' }], brief: { event: 'E' },
    rows: { assets: [{ id: 'a', cs: 'LUKY 11', cat: 'Contingency' }] } });
  it('gives existing missions their own copy of blocks they took live, and tags master copies', () => {
    const m = master();
    m.missions = [{ id: 'x', name: 'X', comm: null, stack: [['2K', 'FW']], tpl: null, data: null, points: [{ id: 'p' }, { id: 'q' }], lines: [{ id: 'l' }], slides: [],
      rows: { assets: [{ id: 'a', cs: 'LUKY 11' }, { id: 'b', cs: 'VIPER 21' }] } }];
    const d = buildDoc({ v4: { masters: [m], cm: 'm', cur: 'master', mig5: 1, mig6: 1, mig7: 1 } });
    const x: any = d.masters[0].missions[0];
    expect(x.comm).toEqual(m.comm); expect(x.tpl).toBe(m.tpl); expect(x.data).toEqual({ oca: '500' }); expect(x.stack).toEqual([['2K', 'FW']]);
    expect(x.points.map((p: any) => !!p.fm)).toEqual([true, false]); expect(x.lines[0].fm).toBe(true);
    expect(x.rows.assets.map((r: any) => r.fm)).toEqual(['1', undefined]);
    expect(d.mig8).toBe(1);
  });
  it('copies everything but slides into a new mission; later master edits do not reach it', () => {
    const m = master(), x: any = missionFrom(m, 'n');
    expect(x.comm).toEqual(m.comm); expect(x.slides).toEqual([]); expect(x.brief).toEqual({ event: 'E' });
    expect(x.rows.assets[0]).toMatchObject({ cs: 'LUKY 11', fm: '1' }); expect(x.points[0].fm).toBe(true);
    m.comm[0][2] = 'CHANGED'; m.rows.assets[0].cs = 'CHANGED';
    expect(x.comm[0][2]).toBe('X'); expect(x.rows.assets[0].cs).toBe('LUKY 11');
    expect(m.rows.assets[0].fm).toBeUndefined();
  });
});
