import { describe, it, expect } from 'vitest';
import { edgeExit } from '../client/src/analysis/offmap';

describe('off-map edge exit', () => {
  it('is null on the page', () => {
    expect(edgeExit(500, 375, 1000, 750)).toBeNull();
    expect(edgeExit(0, 750, 1000, 750)).toBeNull();
  });
  it('leaves through the east edge', () => {
    expect(edgeExit(1500, 375, 1000, 750)).toEqual([1000, 375]);
  });
  it('leaves through the north edge', () => {
    expect(edgeExit(500, -200, 1000, 750)).toEqual([500, 0]);
  });
  it('leaves through the nearer edge on a diagonal', () => {
    const e = edgeExit(1500, -1125, 1000, 750)!;
    expect(e[0]).toBeCloseTo(750, 6); expect(e[1]).toBeCloseTo(0, 6);
  });
  it('leaves through the west edge below center', () => {
    const e = edgeExit(-500, 625, 1000, 750)!;
    expect(e[0]).toBeCloseTo(0, 6); expect(e[1]).toBeCloseTo(375 + 250 * 0.5, 6);
  });
});
