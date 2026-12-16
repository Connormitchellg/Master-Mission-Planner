import { describe, expect, it } from 'vitest';
import { ll2utm, utm2ll, mgrs, mgrsStr, parseLoc, parseLocNear, gridOf } from '../client/src/lib/mgrs';
import { brg, distNM, pad3 } from '../client/src/lib/geo';

describe('UTM / MGRS', () => {
  it('round-trips lat/lon through UTM', () => {
    for (const [lat, lon] of [[33.3, -117.4], [-33.9, 151.2], [64.1, -21.9], [0.5, 0.5]]) {
      const u = ll2utm(lat, lon);
      const [la, lo] = utm2ll(u.E, u.N, u.zone, u.south);
      expect(la).toBeCloseTo(lat, 7);
      expect(lo).toBeCloseTo(lon, 7);
    }
  });

  it('matches an independent MGRS library', () => {
    expect(mgrsStr(38.8977, -77.0365, 10)).toBe('18S UJ 23394 07395');
    expect(mgrsStr(-33.9, 151.2, 10)).toBe('56H LH 33568 47473');
    expect(mgrsStr(64.1, -21.9, 10)).toBe('27W VM 56137 08467');
    expect(mgrs(33.3, -117.4, 8)).toEqual({ gzd: '11S', sq: 'MS', e: '6276', n: '8461' });
    expect(gridOf(33.3, -117.4)).toBe('MS 6276 8461');
  });

  it('parses MGRS to the cell center and lat, lon text', () => {
    const r = parseLoc('11SMS6271085190')!;
    expect(mgrsStr(r[0], r[1], 10)).toBe('11S MS 62710 85190');
    expect(parseLoc('33.3, -117.4')).toEqual([33.3, -117.4]);
    expect(parseLoc('11SMS627')).toBeNull();
    expect(parseLoc('nonsense')).toBeNull();
  });

  it('fills in zone and square from a reference point', () => {
    const ref: [number, number] = [33.3, -117.4];
    expect(gridOf(...parseLocNear('MS 6271 8519', ref)!)).toBe('MS 6271 8519');
    expect(gridOf(...parseLocNear('6271 8519', ref)!)).toBe('MS 6271 8519');
  });
});

describe('geodesy', () => {
  it('bearing and distance', () => {
    expect(brg([0, 0], [1, 0])).toBeCloseTo(0, 6);
    expect(brg([0, 0], [0, 1])).toBeCloseTo(90, 6);
    expect(distNM([0, 0], [1, 0])).toBeCloseTo(60.04, 1);
  });
  it('three-digit headings', () => {
    expect(pad3(0)).toBe('000');
    expect(pad3(-10)).toBe('350');
    expect(pad3(359.6)).toBe('000');
  });
});

import { gridNorthAng } from '../client/src/map/grid';
describe('grid convergence', () => {
  it('is zero on the central meridian and matches atan(tan(dlon) sin(lat)) elsewhere', () => {
    expect(Math.abs(gridNorthAng([35, -117]))).toBeLessThan(1e-3);
    for (const [lat, lon, l0] of [[35.3, -116.2, -117], [26.7, 127.8, 129], [-33.9, 151.2, 153]]) {
      const g = Math.atan(Math.tan((lon - l0) * Math.PI / 180) * Math.sin(lat * Math.PI / 180)) * 180 / Math.PI;
      expect(gridNorthAng([lat, lon])).toBeCloseTo(g, 2);
    }
  });
});
