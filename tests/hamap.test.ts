import { describe, expect, it } from 'vitest';
import { minVisAlt, haFactors, haCombine } from '../client/src/analysis/hamap';

const NX = 201, NY = 21, MPC = 10;
const flat = (h = 100) => new Float32Array(NX * NY).fill(h);
/** 50 m wall across the grid at column 50. */
const ridge = () => { const G = flat(); for (let j = 0; j < NY; j++) for (let i = 49; i <= 51; i++) G[j * NX + i] = 150; return G; };

describe('lowest visible altitude', () => {
  it('flat ground: terrain everywhere in range, NaN beyond', () => {
    const f = minVisAlt(flat(), NX, NY, MPC, { x: 10, y: 10, htM: 2, maxCells: 100 });
    expect(f[10 * NX + 60]).toBeCloseTo(100, 0);
    expect(f[10 * NX + 105]).toBeCloseTo(100, 0);
    expect(f[10 * NX + 150]).toBeNaN();
  });
  it('a ridge raises the altitude needed behind it along the line through its crest', () => {
    const f = minVisAlt(ridge(), NX, NY, MPC, { x: 10, y: 10, htM: 0, maxCells: 1e9 });
    /* source at 100 m, crest 50 m higher 400 m away (nearest crest sample 39 cells): at 1500 m need ~ 100 + 50 * 1500 / 390 */
    const v = f[10 * NX + 160];
    expect(v).toBeGreaterThan(100 + 50 * 1500 / 410);
    expect(v).toBeLessThan(100 + 50 * 1500 / 385 + 2);
    expect(f[10 * NX + 30]).toBeCloseTo(100, 0);
  });
});

describe('factor scores', () => {
  const G = ridge();
  const trp = { x: 10, y: 10, z: 100, f: minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 2, maxCells: 1e9 }) };
  const P = { minAgl: 30, maxAgl: 600, slantM: 1800 };
  it('sensor: low and close scores best; behind the ridge needs more altitude; past slant range scores 0', () => {
    const F = haFactors({ G, nx: NX, ny: NY, mpc: MPC, trps: [trp], com: [], thr: [] }, P);
    expect(F.sen![10 * NX + 30]).toBeCloseTo(1, 5);
    expect(F.senAgl![10 * NX + 120]).toBeGreaterThan(80);
    expect(F.sen![10 * NX + 120]).toBeLessThan(F.sen![10 * NX + 30]);
    expect(F.sen![10 * NX + 195]).toBe(0);
    expect(F.senAgl![10 * NX + 195]).toBeNaN();
  });
  it('threat: masked behind the ridge, exposed in the open, clear beyond range', () => {
    const th = minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 3, maxCells: 150 });
    const F = haFactors({ G, nx: NX, ny: NY, mpc: MPC, trps: [], com: [], thr: [th] }, P);
    expect(F.thrSt![10 * NX + 30]).toBe(2);
    expect(F.thr![10 * NX + 30]).toBe(0);
    expect(F.thrSt![10 * NX + 70]).toBe(1);
    expect(F.thr![10 * NX + 70]).toBeGreaterThan(0.6);
    expect(F.thr![10 * NX + 180]).toBe(1);
  });
  it('comms and weights', () => {
    const cm = minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 2, maxCells: 1e9 });
    const F = haFactors({ G, nx: NX, ny: NY, mpc: MPC, trps: [], com: [cm], thr: [] }, P);
    expect(F.comOk![10 * NX + 30]).toBe(1);
    expect(F.comOk![10 * NX + 60]).toBe(0);
    const s = haCombine(F, [10, 5, 5], NX * NY)!;
    expect(s[10 * NX + 30]).toBe(1);
    expect(haCombine(F, [0, 5, 5], NX * NY)).toBeNull();
  });
});
