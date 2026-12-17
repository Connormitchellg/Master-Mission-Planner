import { describe, expect, it } from 'vitest';
import { GEN_HI, GEN_LO, activeModes, ccAt, curPreset, fireLib, genericPreset, maxKm, tofAt, type FireMode } from '../client/src/analysis/firemodes';
import { lowestLos, shotNumbers, type ProfileSample } from '../client/src/analysis/los';
import { curThreats, genericThreats, presetGroup, presetRange, threatLib } from '../client/src/analysis/threats';
import { viewshed } from '../client/src/analysis/viewshed';

describe('fire modes', () => {
  it('generic tables: low differs from high, low cloud clearance tops out at 500 ft', () => {
    expect(GEN_LO.map(r => r.tof)).not.toEqual(GEN_HI.slice(0, 7).map(r => r.tof));
    expect(Math.max(...GEN_LO.map(r => r.cc))).toBe(500);
    expect(maxKm(GEN_LO)).toBe(7);
    expect(maxKm(GEN_HI)).toBe(10);
  });
  it('interpolates and extrapolates time of flight', () => {
    const rows = [{ km: 2, tof: 6, cc: 100 }, { km: 4, tof: 16, cc: 200 }];
    expect(tofAt(rows, 1)).toBe(3);
    expect(tofAt(rows, 3)).toBe(11);
    expect(tofAt(rows, 6)).toBe(26);
    expect(tofAt(GEN_HI, 12.4)).toBe(62);
  });
  it('rounds cloud clearance distance up', () => {
    expect(ccAt(GEN_HI, 3)).toBe(1100);
    expect(ccAt(GEN_HI, 3.1)).toBe(1200);
    expect(ccAt(GEN_HI, 10.1)).toBeNull();
    expect(ccAt(GEN_LO, 6.9)).toBe(500);
  });
  it('generic preset holds High and Low; empty modes are left out', () => {
    const g = genericPreset();
    expect(g.modes.map(m => m.name)).toEqual(['High', 'Low']);
    expect(g.modes.every(m => m.gen)).toBe(true);
    const p = { id: 'p', name: 'P', modes: [{ id: 'a', name: 'A', rows: [{ km: 5, tof: 9, cc: 1 }, { km: 3, tof: 7, cc: 2 }, { km: NaN, tof: 1, cc: 1 }] }, { id: 'b', name: 'B', rows: [] }] };
    const m = activeModes(p);
    expect(m.map(x => x.name)).toEqual(['A']);
    expect(m[0].rows.map(r => r.km)).toEqual([3, 5]);
  });
  it('older settings become a Custom preset', () => {
    const doc: any = { fire: { lo: [{ km: 2, tof: 9, cc: 100 }], hi: null } };
    const lib = fireLib(doc);
    expect(doc.fireLib).toBe(lib);
    const p = curPreset(lib);
    expect(p.name).toBe('Custom');
    expect(p.modes[0]).toMatchObject({ name: 'High', gen: true });
    expect(p.modes[1]).toMatchObject({ name: 'Low', gen: false, move: true, rows: [{ km: 2, tof: 9, cc: 100 }] });
    expect(curPreset(fireLib({})).name).toBe('Generic');
  });
});

describe('line of sight', () => {
  const flat = (D: number, h: number): ProfileSample[] => Array.from({ length: D / 10 + 1 }, (_, i) => [i * 10, h]);

  it('flat ground needs only the launch terrain', () => {
    expect(lowestLos(flat(3000, 100), 3000, 100).need).toBeCloseTo(100, 6);
  });

  it('a ridge halfway raises the launch altitude', () => {
    const prof = flat(4000, 0);
    prof[200][1] = 500;
    const r = lowestLos(prof, 4000, 0);
    expect(r.need).toBeCloseTo(1000, 6);
    expect(r.crit).toBe(200);
  });

  it('ignores terrain in the last 75 m', () => {
    const prof = flat(1000, 0);
    prof[95][1] = 5000;
    expect(lowestLos(prof, 1000, 0).need).toBe(0);
  });

  it('rounds the shot numbers', () => {
    const n = shotNumbers({ D: 7300, prof: [], g0: 640, tz: 410, need: 1234, crit: 0 }, { targetElev: 400 });
    expect(n).toMatchObject({ km: 7.3, msl: 1300, agl: 700, hat: 900, losMin: 1300 });
    expect(n.modes[0]).toMatchObject({ name: 'High', tof: 37, cc: 2900, generic: true });
    expect(shotNumbers({ D: 3000, prof: [], g0: 640, tz: 410, need: 700, crit: 0 }, { minAgl: 300 }).msl).toBe(1000);
    expect(shotNumbers({ D: 3000, prof: [], g0: 640, tz: 410, need: 700, crit: 0 }, { altOverride: 2500 }).msl).toBe(2500);
  });

  it('low mode inside its range uses the firing point', () => {
    const n = shotNumbers({ D: 5000, prof: flat(5000, 100), g0: 100, tz: 100, need: 100, crit: 0 }, {});
    expect(n.modes[1]).toMatchObject({ name: 'Low', tof: 32, cc: 450, generic: true, at: null });
  });

  it('low mode past its range launches from the maximum range point', () => {
    const prof = flat(9000, 0);
    prof[100][1] = 2000; /* ridge 1 km out sets the full-length altitude */
    prof[700][1] = 500; /* ridge 7 km out, 2 km from the target */
    const x = { D: 9000, prof, g0: 0, tz: 0, ...lowestLos(prof, 9000, 0) };
    const modes: FireMode[] = [{ id: 'h', name: 'High', rows: GEN_HI }, { id: 'l', name: 'Low', move: true, rows: [{ km: 3, tof: 10, cc: 100 }, { km: 7, tof: 20, cc: 300 }] }];
    const n = shotNumbers(x, { modes });
    const lo = n.modes[1], hi = n.modes[0];
    expect(n.msl).toBe(2300);
    expect(lo.generic).toBe(false);
    expect(lo.at).toMatchObject({ d: 2000, km: 7, msl: 1800, agl: 1800, hat: 1800 });
    expect(lo).toMatchObject({ tof: 20, cc: 2100 });
    expect(hi).toMatchObject({ tof: 45, cc: 4000, at: null });
  });
});

describe('threat ranges', () => {
  it('generic threat preset holds four systems; MANPAD 6 km, the rest filler', () => {
    const g = genericThreats(), all = g.groups.flatMap(x => x.items);
    expect(all.map(t => t.name)).toEqual(['Long range SAM', 'Short range SAM', 'MANPAD', 'ADA']);
    expect(presetRange(g, 'MANPAD')).toBe(6);
    expect(all.filter(t => t.gen).map(t => t.name)).toEqual(['Long range SAM', 'Short range SAM', 'ADA']);
    expect(presetGroup(g, 'Short range SAM')).toBe('SAM');
    expect(presetRange(g, 'SA-8')).toBeNull();
  });
  it('saved presets are looked up by name', () => {
    const doc: any = {};
    const lib = threatLib(doc);
    lib.presets.push({ id: 'x', name: 'Range', groups: [{ id: 'm', name: 'MANPADS', items: [{ name: 'SA-18', km: 6 }] }] });
    lib.cur = 'x';
    expect(presetRange(curThreats(lib), 'SA-18')).toBe(6);
    expect(presetRange(curThreats(lib), 'SA-8')).toBeNull();
  });
});

describe('viewshed', () => {
  it('sees everything over flat ground and nothing behind a tall wall', () => {
    const nx = 41, ny = 41, G = new Float32Array(nx * ny);
    const obs = [{ x: 5, y: 20, htM: 2, maxCells: Infinity }];
    const [open] = viewshed(G, nx, ny, 25, obs, [{ altM: 100, msl: false }]);
    expect(open[20 * nx + 35]).toBe(1);
    for (let j = 0; j < ny; j++) G[j * nx + 10] = 500;
    const [walled] = viewshed(G, nx, ny, 25, obs, [{ altM: 100, msl: false }]);
    expect(walled[20 * nx + 35]).toBe(0);
    expect(walled[20 * nx + 7]).toBe(1);
  });

  it('respects the maximum range', () => {
    const nx = 41, ny = 41, G = new Float32Array(nx * ny);
    const [v] = viewshed(G, nx, ny, 25, [{ x: 20, y: 20, htM: 2, maxCells: 5 }], [{ altM: 100, msl: false }]);
    expect(v[20 * nx + 24]).toBe(1);
    expect(v[20 * nx + 30]).toBe(0);
  });
});
