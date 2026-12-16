import { describe, expect, it } from 'vitest';
import { tofFor, ccFor, CC_HI, CC_LO } from '../client/src/analysis/hellfire';
import { lowestLos, shotNumbers, type ProfileSample } from '../client/src/analysis/los';
import { thRange } from '../client/src/analysis/threats';
import { viewshed } from '../client/src/analysis/viewshed';

describe('Hellfire tables', () => {
  it('interpolates time of flight', () => {
    expect(tofFor(1)).toBe(4);
    expect(tofFor(7.3)).toBe(34);
    expect(tofFor(7)).toBe(32);
    expect(tofFor(8.1)).toBeNull();
  });
  it('rounds cloud clearance distance up', () => {
    expect(ccFor(CC_HI, 3)).toBe(900);
    expect(ccFor(CC_HI, 3.1)).toBe(1150);
    expect(ccFor(CC_HI, 7.3)).toBe(1500);
    expect(ccFor(CC_LO, 7.3)).toBeNull();
    expect(ccFor(CC_LO, 6.9)).toBe(300);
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
    expect(n).toMatchObject({ km: 7.3, msl: 1300, agl: 700, hat: 900, tof: 34, hi: 2800, lo: null, losMin: 1300 });
    expect(shotNumbers({ D: 3000, prof: [], g0: 640, tz: 410, need: 700, crit: 0 }, { minAgl: 300 }).msl).toBe(1000);
    expect(shotNumbers({ D: 3000, prof: [], g0: 640, tz: 410, need: 700, crit: 0 }, { altOverride: 2500 }).msl).toBe(2500);
  });
});

describe('threat ranges', () => {
  it('SAM max effective, ADA tactical x 1.25', () => {
    expect(thRange('SA-8')).toBe(10);
    expect(thRange('ZSU 23-4')).toBe(3.13);
    expect(thRange('Unknown')).toBeNull();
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
