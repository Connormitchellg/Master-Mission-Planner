/* Terrarium elevation tiles (AWS open data). Values decode to meters. */
import { mercX, mercY } from '../lib/geo';

export const DEM_URL = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png';
export const demUrl = (z: number, x: number, y: number): string =>
  DEM_URL.replace('{z}', String(z)).replace('{x}', String(x)).replace('{y}', String(y));

export const decodeTerrarium = (r: number, g: number, b: number): number => r * 256 + g + b / 256 - 32768;

export function loadImg(u: string): Promise<HTMLImageElement> {
  return new Promise((res, rej) => {
    const i = new Image();
    i.crossOrigin = 'anonymous';
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('tile'));
    i.src = u;
  });
}

export type DemTile = Float32Array | null;
const cache: Record<string, Promise<DemTile>> = {};

/** One 256 x 256 tile of meters, or null if it failed (failures are not cached). */
export function demTileZ(z: number, x: number, y: number): Promise<DemTile> {
  const k = z + '/' + x + '/' + y;
  if (!cache[k]) cache[k] = loadImg(demUrl(z, x, y)).then(im => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    g.drawImage(im, 0, 0);
    const d = g.getImageData(0, 0, 256, 256).data, a = new Float32Array(65536);
    for (let i = 0; i < 65536; i++) a[i] = decodeTerrarium(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
    return a;
  }, () => { delete cache[k]; return null; });
  return cache[k];
}

/** Zoom 14 (~8 m pixels at mid latitudes) for point analysis. */
export const DEMZ = 14;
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

/** Bilinear terrain (m) at a point from a zoom-14 tile set; NaN where tiles are missing. */
export function demAt(T: TileSet, lat: number, lon: number): number {
  const [fx, fy] = tXY(lat, lon), px = fx * 256 - .5, py = fy * 256 - .5, x0 = Math.floor(px), y0 = Math.floor(py), tx = px - x0, ty = py - y0;
  const g = (X: number, Y: number) => { const a = T[Math.floor(X / 256) + '/' + Math.floor(Y / 256)]; return a ? a[(Y & 255) * 256 + (X & 255)] : NaN; };
  return (g(x0, y0) * (1 - tx) + g(x0 + 1, y0) * tx) * (1 - ty) + (g(x0, y0 + 1) * (1 - tx) + g(x0 + 1, y0 + 1) * tx) * ty;
}
