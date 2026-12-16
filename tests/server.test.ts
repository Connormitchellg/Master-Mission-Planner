import { describe, expect, it } from 'vitest';
import { PlannerDb } from '../server/src/db';

const doc = () => ({
  masters: [
    { id: 'm1', name: 'Master', comm: [['A']], missions: [{ id: 'x1', name: 'One', points: [{ id: 'p' }] }, { id: 'x2', name: 'Two', points: [] }] },
    { id: 'm2', name: 'Other', missions: [] },
  ],
  cm: 'm1', cur: 'x1', view: { zoom: 12 }, mig5: 1,
});

describe('planner database', () => {
  it('stores and returns the document', () => {
    const db = new PlannerDb(':memory:');
    expect(db.load()).toBeNull();
    db.save(doc());
    expect(db.load()).toEqual(doc());
  });

  it('removes deleted missions and masters and keeps order', () => {
    const db = new PlannerDb(':memory:');
    db.save(doc());
    const d = doc();
    d.masters[0].missions = [d.masters[0].missions[1]];
    d.masters = [d.masters[1], d.masters[0]];
    db.save(d);
    expect(db.load()).toEqual(d);
    d.masters = [d.masters[1]];
    db.save(d);
    expect(db.load()!.masters.map(m => m.id)).toEqual(['m1']);
  });

  it('rejects an empty document', () => {
    const db = new PlannerDb(':memory:');
    expect(() => db.save({ masters: [], cm: '', cur: '' })).toThrow();
  });
});
