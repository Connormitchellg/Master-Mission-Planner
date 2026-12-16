import { describe, expect, it } from 'vitest';
import { minVisAlt, buffered, haMeasure, haCellAt, haScore, type HaCell } from '../client/src/analysis/hamap';

const NX = 201, NY = 21, MPC = 10;
const flat = (h = 100) => new Float32Array(NX * NY).fill(h);
/** 50 m wall across the grid at column 50. */
const ridge = () => { const G = flat(); for (let j = 0; j < NY; j++) for (let i = 49; i <= 51; i++) G[j * NX + i] = 150; return G; };
const at = (i: number) => 10 * NX + i;
const P = { minAgl: 30, maxAgl: 600, slantM: 1800 };

describe('lowest visible altitude', () => {
  it('flat ground: terrain everywhere in range, NaN beyond', () => {
    const f = minVisAlt(flat(), NX, NY, MPC, { x: 10, y: 10, htM: 2, maxCells: 100 });
    expect(f[at(60)]).toBeCloseTo(100, 0);
    expect(f[at(150)]).toBeNaN();
  });
  it('a ridge raises the altitude needed behind it', () => {
    const f = minVisAlt(ridge(), NX, NY, MPC, { x: 10, y: 10, htM: 0, maxCells: 1e9 });
    expect(f[at(160)]).toBeGreaterThan(100 + 50 * 1500 / 410);
    expect(f[at(160)]).toBeLessThan(100 + 50 * 1500 / 385 + 2);
    expect(f[at(30)]).toBeCloseTo(100, 0);
  });
  it('buffered terrain masks more, never less', () => {
    const G = ridge(), O = buffered(G, NX, NY, MPC, 50);
    expect(O[at(45)]).toBe(150);
    const a = minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 0, maxCells: 1e9 }), b = minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 0, maxCells: 1e9 }, O);
    expect(b[at(160)]).toBeGreaterThan(a[at(160)]);
  });
});

describe('joint altitude model', () => {
  /* TRP at column 10; threat at column 195 (range 1 km) behind the ridge at 50 */
  const G = ridge(), W = [5, 10, 7, 3];
  const trp = { x: 10, y: 10, z: 100, f: minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 2, maxCells: 1e9 }) };
  const thr = { x: 195, y: 10, rc: 100, f: minVisAlt(G, NX, NY, MPC, { x: 195, y: 10, htM: 3, maxCells: 100 }) };
  const cm = minVisAlt(G, NX, NY, MPC, { x: 10, y: 10, htM: 2, maxCells: 1e9 });
  const M = haMeasure({ G, nx: NX, ny: NY, mpc: MPC, trps: [trp], com: [cm], thr: [thr] }, P);
  const cell = (id: number) => haCellAt(M, W, id, true) as HaCell;
  it('in the open, out of the WEZ: lowest altitude, everything satisfied, green', () => {
    const c = cell(at(30));
    expect(c.agl).toBe(30);
    expect(c.com).toBe(true);
    expect(c.seen).toBe(1);
    expect(c.score).toBeGreaterThan(0.75);
  });
  it('behind the ridge: one altitude must satisfy TRP and comms together', () => {
    const c = cell(at(70));
    expect(c.agl).toBeGreaterThan(30);
    expect(c.seen).toBe(1);
    expect(c.com).toBe(true);
  });
  it('inside the WEZ with no masked altitude: straight red whatever the weights', () => {
    const c = cell(at(180));
    expect(c.score).toBe(0);
    expect((haCellAt(M, [10, 0, 10, 0], at(180)) as number)).toBe(0);
  });
  it('past slant range: TRP shortfall lowers the score', () => {
    const M2 = haMeasure({ G, nx: NX, ny: NY, mpc: MPC, trps: [trp], com: [], thr: [] }, { ...P, slantM: 1000 });
    expect(haCellAt(M2, W, at(150)) as number).toBeLessThan(0.35);
    expect(haCellAt(M2, W, at(40)) as number).toBeGreaterThan(0.7);
  });
  it('scores the grid', () => {
    const s = haScore(M, W)!;
    expect(s.length).toBe(NX * NY);
    expect(haScore(M, [0, 0, 0, 0])).toBeNull();
  });
});
