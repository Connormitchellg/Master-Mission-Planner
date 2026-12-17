/* Elevation tiles. 256 x 256 Web Mercator tiles of meters from the planner's elevation service (/api/terrain),
   which picks the best source per area (USGS 3DEP lidar, Japan GSI lidar, Copernicus GLO-30) and caches on disk.
   The single-file build composes tiles in the page from the sources that allow it (3DEP, GSI, Terrarium).
   Without either, AWS Terrarium tiles are decoded in the page. */
import { mercX, mercY } from '../lib/geo';

export const TERRARIUM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const terrariumUrl = (z: number, x: number, y: number): string =>
  TERRARIUM_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

export const decodeTerrarium = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

/** Highest zoom the service serves (~1-2 m pixels). */
export const MAX_DEM_Z = 17;

function loadImg(u: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('tile'));
    i.src = u;
  });
}

/** Terrarium fallback: zoom 15 at most, finer zooms resampled from it. */
async function terrariumTile(z: number, x: number, y: number): Promise<Float32Array> {
  const L = Math.min(15, z), s = 2 ** (z - L), X = Math.floor(x / s), Y = Math.floor(y / s);
  const im = await loadImg(terrariumUrl(L, X, Y));
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.drawImage(im, 0, 0);
  const d = g.getImageData(0, 0, 256, 256).data, src = new Float32Array(65536);
  for (let i = 0; i < 65536; i++) src[i] = decodeTerrarium(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
  if (s === 1) return src;
  const a = new Float32Array(65536), ox = (x - X * s) * 256, oy = (y - Y * s) * 256;
  for (let j = 0; j < 256; j++) for (let i = 0; i < 256; i++) {
    const fx = Math.min(255, Math.max(0, (ox + i + .5) / s - .5)), fy = Math.min(255, Math.max(0, (oy + j + .5) / s - .5));
    const x0 = Math.min(254, Math.floor(fx)), y0 = Math.min(254, Math.floor(fy)), tx = fx - x0, ty = fy - y0;
    a[j * 256 + i] = (src[y0 * 256 + x0] * (1 - tx) + src[y0 * 256 + x0 + 1] * tx) * (1 - ty) + (src[(y0 + 1) * 256 + x0] * (1 - tx) + src[(y0 + 1) * 256 + x0 + 1] * tx) * ty;
  }
  return a;
}

let service = !__STANDALONE__;

/* in-page composer for the single-file build */
let local: Promise<import('../../../shared/terrain').Terrain> | null = null;
const inPage = () => (local ??= import('../../../shared/terrain').then(m => new m.Terrain({ fetch: (u, i) => fetch(u, i), browser: true })));

export type DemTile = Float32Array | null;
const cache = new Map<string, Promise<DemTile>>();
/** Keys of cache entries that resolved to a tile. */
const done = new Set<string>();
/** Sources used per tile, e.g. "3dep" or "gsi,glo30". */
export const demSources = new Map<string, string>();

/** One 256 x 256 tile of meters, or null if it failed (failures are not cached). */
export function demTileZ(z: number, x: number, y: number): Promise<DemTile> {
  z = Math.min(MAX_DEM_Z, z);
  const k = z + '/' + x + '/' + y;
  let p = cache.get(k);
  if (p) return p;
  p = (async () => {
    if (__STANDALONE__) {
      /* some mobile browsers block fetch from a page opened as a file; images still load */
      const r = await (await inPage()).tile(z, x, y).catch(() => null);
      if (r) { demSources.set(k, r.sources.join(',')); return r.data; }
    } else if (service) {
      try {
        const r = await fetch(`/api/terrain/${k}`);
        if (r.ok) {
          const a = new Float32Array(await r.arrayBuffer());
          if (a.length === 65536) { demSources.set(k, r.headers.get('X-Terrain-Source') || ''); return a; }
        }
        if (r.status === 404 || r.status === 405) service = false;
        else return null;
      } catch {
        return null;
      }
    }
    const a = await terrariumTile(z, x, y);
    demSources.set(k, 'terrarium');
    return a;
  })().catch(() => null);
  p.then(a => { if (!a) cache.delete(k); else done.add(k); });
  if (cache.size > 3000) { const o = cache.keys().next().value!; cache.delete(o); done.delete(o); }
  cache.set(k, p);
  return p;
}

/** A tile for a first answer: without US lidar unless it is cached. final = same as demTileZ. */
export async function demQuickTile(z: number, x: number, y: number): Promise<{ a: DemTile; final: boolean }> {
  z = Math.min(MAX_DEM_Z, z);
  const k = z + '/' + x + '/' + y;
  if (__STANDALONE__ || !service || done.has(k)) return { a: await demTileZ(z, x, y), final: true };
  try {
    const r = await fetch(`/api/terrain/${k}?quick=1`);
    if (!r.ok) return { a: null, final: false };
    const a = new Float32Array(await r.arrayBuffer());
    if (a.length !== 65536) return { a: null, final: false };
    const final = r.headers.get('X-Terrain-Final') !== '0';
    if (final && !cache.has(k)) { cache.set(k, Promise.resolve(a)); done.add(k); demSources.set(k, r.headers.get('X-Terrain-Source') || ''); }
    return { a, final };
  } catch {
    return { a: null, final: false };
  }
}

/** Zoom 16 (~2 m pixels at mid latitudes) for point analysis. */
export const DEMZ = 16;
export type TileSet = Record<string, DemTile>;

const tXY = (lat: number, lon: number): [number, number] => {
  const n = 2 ** DEMZ;
  return [mercX(lon, n), mercY(lat, n)];
};

export async function demLoad(la0: number, lo0: number, la1: number, lo1: number): Promise<TileSet> {
  const [xa, ya] = tXY(la1, lo0), [xb, yb] = tXY(la0, lo1), T: TileSet = {}, ps: Promise<void>[] = [];
  for (let x = Math.floor(xa); x <= Math.floor(xb); x++) for (let y = Math.floor(ya); y <= Math.floor(yb); y++)
    ps.push(demTileZ(DEMZ, x, y).then(a => { T[x + '/' + y] = a; }));
  await Promise.all(ps);
  return T;
}

/** Tile keys along the line a-b, widened by m meters either side. */
function lineKeys(a: [number, number], b: [number, number], m: number): string[] {
  const [xa, ya] = tXY(a[0], a[1]), [xb, yb] = tXY(b[0], b[1]);
  const mt = m / (40075016.7 * Math.cos(a[0] * Math.PI / 180) / 2 ** DEMZ), keys = new Set<string>();
  const L = Math.hypot(xb - xa, yb - ya), N = Math.max(1, Math.ceil(L * 8));
  for (let i = 0; i <= N; i++) {
    const x = xa + (xb - xa) * i / N, y = ya + (yb - ya) * i / N;
    for (let X = Math.floor(x - mt); X <= Math.floor(x + mt); X++) for (let Y = Math.floor(y - mt); Y <= Math.floor(y + mt); Y++) keys.add(X + '/' + Y);
  }
  return [...keys];
}

/** Tiles along the line a-b, widened by m meters either side. */
export async function demLoadLine(a: [number, number], b: [number, number], m: number): Promise<TileSet> {
  const T: TileSet = {};
  await Promise.all(lineKeys(a, b, m).map(k => { const [x, y] = k.split('/').map(Number); return demTileZ(DEMZ, x, y).then(t => { T[k] = t; }); }));
  return T;
}

/** demLoadLine from quick tiles; final when every tile is the final one. */
export async function demLoadLineQuick(a: [number, number], b: [number, number], m: number): Promise<{ T: TileSet; final: boolean }> {
  const T: TileSet = {};
  let final = true;
  await Promise.all(lineKeys(a, b, m).map(k => { const [x, y] = k.split('/').map(Number); return demQuickTile(DEMZ, x, y).then(t => { T[k] = t.a; if (!t.final) final = false; }); }));
  return { T, final };
}

/** Bilinear terrain (m) at a point from a zoom-16 tile set; NaN where tiles are missing. */
export function demAt(T: TileSet, lat: number, lon: number): number {
  const [fx, fy] = tXY(lat, lon), px = fx * 256 - .5, py = fy * 256 - .5, x0 = Math.floor(px), y0 = Math.floor(py), tx = px - x0, ty = py - y0;
  const g = (X: number, Y: number) => { const a = T[Math.floor(X / 256) + '/' + Math.floor(Y / 256)]; return a ? a[(Y & 255) * 256 + (X & 255)] : NaN; };
  return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
}
