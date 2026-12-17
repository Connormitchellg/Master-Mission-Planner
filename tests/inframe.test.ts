import { describe, it, expect } from 'vitest';
import { inPage, pathInPage, itemShown } from '../client/src/analysis/inframe';

const W = 1000, H = 750;

describe('OAD waypoint and route visibility', () => {
  it('a point shows on the page and its edge only', () => {
    expect(inPage(500, 300, W, H)).toBe(true);
    expect(inPage(0, 750, W, H)).toBe(true);
    expect(inPage(1001, 300, W, H)).toBe(false);
    expect(inPage(500, -1, W, H)).toBe(false);
  });
  it('a box counts when part of it is on the page', () => {
    expect(inPage(1040, 300, W, H, 100, 80)).toBe(true);
    expect(inPage(1060, 300, W, H, 100, 80)).toBe(false);
  });
  it('a route counts when any leg crosses the page', () => {
    expect(pathInPage([[-100, 300], [1100, 300]], W, H)).toBe(true);
    expect(pathInPage([[-100, -50], [500, 300]], W, H)).toBe(true);
    expect(pathInPage([[-100, 100], [100, -200]], W, H)).toBe(false);
    expect(pathInPage([[-100, 0], [-100, 700]], W, H)).toBe(false);
    expect(pathInPage([], W, H)).toBe(false);
  });
  it('a setting made by hand wins over the frame', () => {
    expect(itemShown(undefined, 'a', true)).toBe(true);
    expect(itemShown(undefined, 'a', false)).toBe(false);
    expect(itemShown({ a: false }, 'a', true)).toBe(false);
    expect(itemShown({ a: true }, 'a', false)).toBe(true);
    expect(itemShown({ a: true }, 'b', false)).toBe(false);
  });
});
