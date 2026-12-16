import { describe, it, expect } from 'vitest';
import { fitSlide, frameGround, coverSlide, scaleText } from '../client/src/lib/geo';

describe('OAD frame fits the slide', () => {
  it('a 4:3 frame fills the slide at its scale', () => {
    const f = fitSlide(12700, 9525);
    expect(f.w).toBe(10); expect(f.h).toBe(7.5); expect(f.scale).toBeCloseTo(50000, 3);
  });
  it('a wide frame keeps full width', () => {
    const f = fitSlide(20000, 5000);
    expect(f.w).toBe(10); expect(f.h).toBe(2.5);
    expect(frameGround(f)[0]).toBeCloseTo(20000, 0);
  });
  it('a tall frame keeps full height', () => {
    const f = fitSlide(5000, 10000);
    expect(f.h).toBe(7.5); expect(f.w).toBe(3.75);
    expect(frameGround(f)[1]).toBeCloseTo(10000, 0);
  });
  it('an old 14 x 10.5 in page keeps its ground area', () => {
    const g = frameGround({ scale: 50000, w: 14, h: 10.5 }), f = fitSlide(g[0], g[1]);
    expect(f.w).toBe(10); expect(f.scale).toBeCloseTo(70000, 3);
  });
  it('labels scale', () => { expect(scaleText(50000)).toBe('1:50k'); expect(scaleText(63500)).toBe('1:64k'); });
  it('older frames grow to the slide shape without losing ground', () => {
    expect(coverSlide(20000, 5000)).toEqual([20000, 15000]);
    expect(coverSlide(5000, 10000)).toEqual([10000 * 4 / 3, 10000]);
    const f = fitSlide(...coverSlide(20000, 5000));
    expect(f.w).toBe(10); expect(f.h).toBe(7.5);
  });
});
