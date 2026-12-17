import { describe, expect, it } from 'vitest';
import { exportLines, isFreeDraw, drawColor, DASH } from '../client/src/data/drawing';
import { dashPreset } from '../client/src/analysis/svgpath';

describe('free-draw features', () => {
  it('are product-only: kept out of JMPS / ATAK line exports', () => {
    const ls: any[] = [{ id: 'a', kind: 'line', pts: [] }, { id: 'b', pts: [] }, { id: 'c', kind: 'pl', pts: [] }, { id: 'd', kind: 'route', pts: [] }];
    expect(exportLines(ls).map(l => l.id)).toEqual(['c', 'd']);
    expect(isFreeDraw({ id: 's', kind: 'rect' } as any)).toBe(true);
  });
  it('draw dashed as a clearly broken line, also in PowerPoint', () => {
    const [on, off] = DASH.dashed.split(' ').map(Number);
    expect(off / on).toBeGreaterThanOrEqual(0.7);
    expect(dashPreset([on, off], 4)).toBe('dash');
  });
  it('fall back to black for a missing or bad color', () => {
    expect(drawColor({})).toBe('#000000'); expect(drawColor({ color: 'FF0000' })).toBe('#FF0000'); expect(drawColor({ color: 'red' })).toBe('#000000');
  });
});
