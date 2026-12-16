import { describe, it, expect } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Terrain, tileGeo, bilinear, decodeGsi, decodeTerrarium, pack, unpack, parseTerrainPath, latOfPx, lonOfPx, T, type Source } from '../server/src/terrain.ts';

const noFetch = () => Promise.reject(new Error('no network'));
const src = (id: string, fill: (g: ReturnType<typeof tileGeo>, out: Float32Array) => void, covers = () => true): Source =>
  ({ id, covers, fill: async (g, out) => fill(g, out) });

describe('tile geometry', () => {
  it('pixel centers match Web Mercator', () => {
    expect(lonOfPx(0, 0)).toBeCloseTo(-180);
    expect(lonOfPx(128, 0)).toBeCloseTo(0);
    expect(latOfPx(128, 0)).toBeCloseTo(0);
    const g = tileGeo(1, 1, 0);
    expect(g.w).toBeCloseTo(0);
    expect(g.e).toBeCloseTo(180);
    expect(g.s).toBeCloseTo(0);
    expect(g.lat[0]).toBeLessThan(g.n);
    expect(g.lat[0]).toBeGreaterThan(g.lat[255]);
  });
});

describe('sampling and decoding', () => {
  it('bilinear interpolates and skips missing cells', () => {
    const a = [0, 10, 20, 30];
    expect(bilinear(a, 2, 2, .5, .5)).toBeCloseTo(15);
    expect(bilinear([0, NaN, 20, 30], 2, 2, .5, .5)).toBeCloseTo((0 + 20 + 30) / 3);
    expect(Number.isNaN(bilinear([NaN, NaN, NaN, NaN], 2, 2, .5, .5))).toBe(true);
  });
  it('decodes GSI and Terrarium pixels', () => {
    expect(decodeGsi(0, 39, 16, 255)).toBeCloseTo(100);
    expect(decodeGsi(255, 255, 156, 255)).toBeCloseTo(-1);
    expect(Number.isNaN(decodeGsi(128, 0, 0, 255))).toBe(true);
    expect(Number.isNaN(decodeGsi(0, 39, 16, 0))).toBe(true);
    expect(decodeTerrarium(128, 100, 128, 255)).toBeCloseTo(100.5);
  });
  it('cache encoding keeps centimeters', () => {
    const a = new Float32Array([0, 123.456, -5.5, 4000.01, 3999.99]);
    const b = unpack(pack(a));
    a.forEach((v, i) => expect(b[i]).toBeCloseTo(v, 2));
  });
  it('parses tile paths', () => {
    expect(parseTerrainPath('/api/terrain/16/56115/27711')).toEqual([16, 56115, 27711]);
    expect(parseTerrainPath('/api/terrain/16/x/1')).toBeNull();
    expect(parseTerrainPath('/index.html')).toBeNull();
  });
});

describe('source chain', () => {
  it('fills each pixel from the first source that has it', async () => {
    const half = src('best', (_g, out) => { for (let i = 0; i < T * T / 2; i++) out[i] = 1; });
    const rest = src('global', (_g, out) => { for (let i = 0; i < T * T; i++) if (Number.isNaN(out[i])) out[i] = 2; });
    const unused = src('never', () => { throw new Error('should not run'); });
    const t = new Terrain({ fetch: noFetch, sources: [half, rest, unused] });
    const r = await t.tile(10, 5, 5);
    expect(r.data[0]).toBe(1);
    expect(r.data[T * T - 1]).toBe(2);
    expect(r.sources).toEqual(['best', 'global']);
  });
  it('skips sources that do not cover the tile', async () => {
    const t = new Terrain({ fetch: noFetch, sources: [src('local', (_g, o) => o.fill(5), () => false), src('global', (_g, o) => o.fill(7))] });
    expect((await t.tile(3, 1, 1)).sources).toEqual(['global']);
  });
  it('falls back when a source fails and does not cache that tile', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'terrain-'));
    try {
      let n = 0;
      const flaky = src('best', () => { n++; throw new Error('down'); });
      const t = new Terrain({ fetch: noFetch, cacheDir: dir, sources: [flaky, src('global', (_g, o) => o.fill(3))] });
      expect((await t.tile(12, 1, 1)).data[0]).toBe(3);
      await new Promise(r => setTimeout(r, 50));
      const t2 = new Terrain({ fetch: noFetch, cacheDir: dir, sources: [flaky, src('global', (_g, o) => o.fill(4))] });
      expect((await t2.tile(12, 1, 1)).data[0]).toBe(4);
      expect(n).toBe(2);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('serves complete tiles from the disk cache', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'terrain-'));
    try {
      const t = new Terrain({ fetch: noFetch, cacheDir: dir, sources: [src('global', (_g, o) => o.fill(12.34))] });
      await t.tile(12, 2, 2);
      await new Promise(r => setTimeout(r, 100));
      const t2 = new Terrain({ fetch: noFetch, cacheDir: dir, sources: [src('global', () => { throw new Error('network used'); })] });
      const r = await t2.tile(12, 2, 2);
      expect(r.data[100]).toBeCloseTo(12.34, 2);
      expect(r.sources).toEqual(['global']);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('rejects incomplete tiles and bad requests', async () => {
    const t = new Terrain({ fetch: noFetch, sources: [src('half', (_g, o) => { o[0] = 1; })] });
    await expect(t.tile(5, 1, 1)).rejects.toThrow();
    expect((await t.response(5, 1, 1)).status).toBe(502);
    expect((await t.response(5, 1, 99)).status).toBe(400);
    expect((await t.response(30, 1, 1)).status).toBe(400);
  });
  it('responds with little-endian Float32 meters', async () => {
    const t = new Terrain({ fetch: noFetch, sources: [src('global', (_g, o) => o.fill(42))] });
    const r = await t.response(8, 3, 3);
    expect(r.headers.get('X-Terrain-Source')).toBe('global');
    const a = new Float32Array(await r.arrayBuffer());
    expect(a.length).toBe(T * T);
    expect(a[7]).toBe(42);
  });
});

describe('failing sources', () => {
  it('rests a source after repeated failures', async () => {
    let n = 0;
    const down = src('best', () => { n++; throw new Error('down'); });
    const t = new Terrain({ fetch: noFetch, sources: [down, src('global', (_g, o) => o.fill(1))] });
    for (let i = 0; i < 6; i++) await t.tile(10, i, 1);
    expect(n).toBe(3);
  });
});
