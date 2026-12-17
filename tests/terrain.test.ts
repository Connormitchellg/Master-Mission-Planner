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

describe('quick tiles', () => {
  const slow = (fill: number): Source => ({ ...src('lidar', (_g, o) => o.fill(fill)), slow: true });
  it('leave out slow sources and are not cached', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'terrain-'));
    try {
      const t = new Terrain({ fetch: noFetch, cacheDir: dir, sources: [slow(9), src('dem10', (_g, o) => o.fill(5))] });
      const q = await t.quickTile(16, 10, 10);
      expect(q.final).toBe(false);
      expect(q.data[0]).toBe(5);
      expect((await t.response(16, 10, 10, true)).headers.get('X-Terrain-Final')).toBe('0');
      const f = await t.tile(16, 10, 10);
      expect(f.data[0]).toBe(9);
      await new Promise(r => setTimeout(r, 100));
      const again = await new Terrain({ fetch: noFetch, cacheDir: dir, sources: [slow(1), src('dem10', (_g, o) => o.fill(2))] }).quickTile(16, 10, 10);
      expect(again.final).toBe(true);
      expect(again.data[0]).toBe(9);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
  it('are the final tile where no slow source covers', async () => {
    const t = new Terrain({ fetch: noFetch, sources: [{ ...slow(9), covers: () => false }, src('gsi', (_g, o) => o.fill(4))] });
    const q = await t.quickTile(16, 3, 3);
    expect(q.final).toBe(true);
    expect(q.data[0]).toBe(4);
    expect((await t.response(16, 3, 3, true)).headers.get('X-Terrain-Final')).toBe('1');
  });
});

describe('3DEP lidar requests', () => {
  /* zoom 16 block near Camp Pendleton */
  const X = 11394, Y = 26332;
  const tiff = async (B: number) => {
    const { writeArrayBuffer } = await import('geotiff');
    const v = new Float32Array(B * B);
    for (let j = 0; j < B; j++) for (let i = 0; i < B; i++) v[j * B + i] = i / 100 + 10 * j;
    return writeArrayBuffer(v, { width: B, height: B, BitsPerSample: [32], SampleFormat: [3], SamplesPerPixel: 1 }) as ArrayBuffer;
  };
  it('one 512 px request serves the 2 x 2 tile block on the same pixel grid', async () => {
    const buf = await tiff(512), urls: string[] = [];
    const f = async (u: string) => { urls.push(u); return new Response(buf, { headers: { 'Content-Type': 'image/tiff' } }); };
    const t = new Terrain({ fetch: f });
    const r = await Promise.all([[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => t.tile(16, X + i, Y + j)));
    expect(urls.length).toBe(1);
    expect(urls[0]).toContain('size=512,512');
    expect(r[0].sources).toEqual(['3dep']);
    expect(r[0].data[0]).toBe(0);
    expect(r[1].data[0]).toBeCloseTo(2.56, 4);
    expect(r[2].data[0]).toBe(2560);
    expect(r[3].data[T * T - 1]).toBeCloseTo(5.11 + 5110, 3);
    /* block bbox = the zoom 15 tile */
    const s = 40075016.68557849 / 2 ** 15, x0 = (X / 2) * s - 40075016.68557849 / 2;
    expect(Number(urls[0].match(/bbox=([-\d.]+)/)![1])).toBeCloseTo(x0, 3);
  });
  it('a failed block counts as one failure', async () => {
    let n = 0;
    const f = async (u: string) => { if (u.includes('nationalmap')) n++; throw new Error('down'); };
    const t = new Terrain({ fetch: f, sources: undefined });
    await Promise.allSettled([[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => t.tile(16, X + i, Y + j)));
    await Promise.allSettled([t.tile(16, X + 2, Y)]);
    expect(n).toBe(2);
  });
});

describe('GSI layers', () => {
  it('requests every layer at once and applies them in priority order', async () => {
    const { encode } = await import('fast-png');
    /* GSI PNG of constant height h (0.01 m units) */
    const png = (h: number) => {
      const d = new Uint8Array(256 * 256 * 3), x = Math.round(h * 100);
      for (let i = 0; i < 256 * 256; i++) { d[i * 3] = x >> 16; d[i * 3 + 1] = (x >> 8) & 255; d[i * 3 + 2] = x & 255; }
      return new Uint8Array(encode({ width: 256, height: 256, data: d, channels: 3 })).buffer as ArrayBuffer;
    };
    let inFlight = 0, peak = 0;
    const f = async (u: string) => {
      inFlight++; peak = Math.max(peak, inFlight);
      await new Promise(r => setTimeout(r, 20));
      inFlight--;
      if (u.includes('dem5a_png')) return new Response(png(12.5));
      if (u.includes('/dem_png/')) return new Response(png(99));
      return new Response('', { status: 404 });
    };
    const t = new Terrain({ fetch: f });
    /* zoom 16 tile at Okuma, Okinawa */
    const r = await t.tile(16, 56102, 27718);
    expect(r.data[1000]).toBeCloseTo(12.5, 2);
    expect(r.sources).toEqual(['gsi']);
    expect(peak).toBeGreaterThanOrEqual(4);
  });
});
