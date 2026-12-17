import { describe, expect, it } from 'vitest';
import { parsePath, mapSegs, segBounds, decompose, dashPreset, cssColor, type Mat } from '../client/src/analysis/svgpath';

describe('svg path', () => {
  it('parses absolute and relative commands', () => {
    const s = parsePath('M10 20L30 40H50V60l5 5h-5v-5Z');
    expect(s).toEqual([
      { t: 'M', p: [10, 20] }, { t: 'L', p: [30, 40] }, { t: 'L', p: [50, 40] }, { t: 'L', p: [50, 60] },
      { t: 'L', p: [55, 65] }, { t: 'L', p: [50, 65] }, { t: 'L', p: [50, 60] }, { t: 'Z' },
    ]);
  });
  it('treats extra moveto pairs as lines and keeps curves', () => {
    const s = parsePath('M0 0 10 0Q1.6 -1.6 11 0C1 2 3 4 5 6');
    expect(s[1]).toEqual({ t: 'L', p: [10, 0] });
    expect(s[2]).toEqual({ t: 'Q', c: [1.6, -1.6], p: [11, 0] });
    expect(s[3]).toEqual({ t: 'C', c1: [1, 2], c2: [3, 4], p: [5, 6] });
  });
  it('handles relative shorthands used by chart arrows', () => {
    const s = parsePath('M100 50l-6 -3v6z');
    expect(s.map(x => x.t)).toEqual(['M', 'L', 'L', 'Z']);
    expect((s[2] as any).p).toEqual([94, 53]);
  });
  it('turns arcs into curves ending on the arc end', () => {
    const s = parsePath('M0 0A10 10 0 0 1 20 0');
    expect(s.slice(1).every(x => x.t === 'C')).toBe(true);
    expect((s[s.length - 1] as any).p).toEqual([20, 0]);
  });
  it('maps through a turn and scale', () => {
    const m: Mat = [0, 2, -2, 0, 100, 100];
    const s = mapSegs(parsePath('M1 0L0 1'), m);
    expect((s[0] as any).p).toEqual([100, 102]);
    expect((s[1] as any).p).toEqual([98, 100]);
    expect(segBounds(s)).toEqual({ x: 98, y: 100, w: 2, h: 2 });
    const d = decompose(m);
    expect(d.s).toBeCloseTo(2);
    expect(d.rot).toBeCloseTo(90);
    expect(d.similar).toBe(true);
    expect(decompose([1, 0, 0.5, 1, 0, 0]).similar).toBe(false);
  });
  it('picks preset dashes', () => {
    expect(dashPreset([], 4)).toBe('solid');
    expect(dashPreset([4.2, 4.2], 4.2)).toBe('sysDot');
    expect(dashPreset([18, 9], 4)).toBe('dash');
    expect(dashPreset([40, 10], 2)).toBe('lgDash');
  });
  it('reads css colors', () => {
    expect(cssColor('rgb(255, 0, 0)')).toEqual({ hex: 'FF0000', a: 1 });
    expect(cssColor('rgba(0, 0, 0, 0.25)')).toEqual({ hex: '000000', a: 0.25 });
    expect(cssColor('#fff')).toEqual({ hex: 'FFFFFF', a: 1 });
    expect(cssColor('none')).toBeNull();
    expect(cssColor('url("#p")')).toBeNull();
    expect(cssColor('rgba(0, 0, 0, 0)')).toBeNull();
  });
});
