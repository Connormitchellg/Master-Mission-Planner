import { describe, it, expect } from 'vitest';
import { push, pull, placedRows, fromRow } from '../client/src/data/links';
import type { CoveragePoint, Scope } from '../client/src/data/types';

let n = 0;
const uid = () => 'r' + ++n;

describe('product points linked to Data rows', () => {
  it('placing a threat on a product makes a Data threat row', () => {
    const sc = {} as Scope;
    const v: CoveragePoint = { id: 'a', name: 'SHORT RANGE SAM', sys: 'Short range SAM', lat: 33.3, lon: -116.4, ht: 10, rng: 10 };
    push(sc, 'threats', [v], uid);
    const r = sc.rows!.threats[0];
    expect(v.ref).toBe(r.id);
    expect(r.sys).toBe('Short range SAM');
    expect(r.rng).toBe('10');
    expect(r.type).toBe('SAM');
    expect(placedRows(sc, 'threats')).toHaveLength(1);
  });

  it('editing the row moves the product point; deleting it drops the point', () => {
    const sc = {} as Scope;
    const v: CoveragePoint = { id: 'a', name: 'JTAC', lat: 33.3, lon: -116.4, ht: 6 };
    push(sc, 'jtacs', [v], uid);
    const r = sc.rows!.jtacs[0];
    r.cs = 'Hammer 11';
    r.grid = '11S NS 00000 00000';
    const out = pull(sc, 'jtacs', [v]);
    expect(out[0].name).toBe('HAMMER 11');
    expect(out[0].lat).not.toBeCloseTo(33.3, 3);
    sc.rows!.jtacs = [];
    expect(pull(sc, 'jtacs', [v])).toHaveLength(0);
  });

  it('a Data row becomes a product point with its location and range', () => {
    const sc = { rows: { threats: [{ id: 't1', sys: 'ADA', grid: '11S NS 12345 67890', rng: '2' }] } } as unknown as Scope;
    const v = fromRow(sc, 'threats', sc.rows!.threats[0], 'p1')!;
    expect(v.ref).toBe('t1');
    expect(v.rng).toBe(2);
    expect(v.sys).toBe('ADA');
    expect(Number.isFinite(v.lat)).toBe(true);
  });
});
