/* Terrain on a regular grid of page pixels (the page may be turned to grid north). */
import { D2R } from '../lib/mgrs';
import { mercX, mercY } from '../lib/geo';
import { demTileZ, type DemTile } from '../terrain/dem';
import { LL, PW, PH, mpx } from './page';

export interface TerrainGrid {
  /** Terrain, m MSL, row-major. */
  G: Float32Array;
  nx: number;
  ny: number;
  /** Page pixel of cell 0,0 and page pixels per cell. */
  x0: number;
  y0: number;
  st: number;
  /** Meters per cell. */
  mpc: number;
}

/** Terrain over the page rectangle x0..x1, y0..y1 with about `cells` cells (never finer than 1.5 page px). */
export async function terrainGrid(x0: number, y0: number, x1: number, y1: number, cells: number): Promise<TerrainGrid> {
  const M = mpx();
  const st = Math.max(1.5, Math.sqrt((x1 - x0) * (y1 - y0) / cells)), nx = Math.ceil((x1 - x0) / st) + 1, ny = Math.ceil((y1 - y0) / st) + 1, mpc = st * M;
  const clat = LL(PW / 2, PH / 2)[0], z = Math.max(9, Math.min(16, Math.ceil(Math.log2(156543.03 * Math.cos(clat * D2R) / mpc)))), n = 2 ** z;
  /* page pixels map to web-mercator pixels by an affine transform */
  const W = (x: number, y: number): [number, number] => { const l = LL(x, y); return [mercX(l[1], n) * 256 - .5, mercY(l[0], n) * 256 - .5]; };
  const A0 = W(x0, y0), Ai = W(x0 + st * 64, y0), Aj = W(x0, y0 + st * 64);
  const ix = (Ai[0] - A0[0]) / 64, iy = (Ai[1] - A0[1]) / 64, jx = (Aj[0] - A0[0]) / 64, jy = (Aj[1] - A0[1]) / 64;
  const cxs = [0, nx - 1].flatMap(i => [0, ny - 1].map(j => A0[0] + i * ix + j * jx)), cys = [0, nx - 1].flatMap(i => [0, ny - 1].map(j => A0[1] + i * iy + j * jy));
  const tx0 = Math.floor(Math.min(...cxs) / 256), tx1 = Math.floor(Math.max(...cxs) / 256) + 1, ty0 = Math.floor(Math.min(...cys) / 256), ty1 = Math.floor(Math.max(...cys) / 256) + 1;
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 400) throw new Error('Area too large');
  const T: Record<string, DemTile> = {}, ps: Promise<void>[] = [];
  for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) ps.push(demTileZ(z, x, y).then(a => { T[x + '/' + y] = a; }));
  await Promise.all(ps);
  const gp = (X: number, Y: number) => { const a = T[Math.floor(X / 256) + '/' + Math.floor(Y / 256)]; return a ? a[(Y & 255) * 256 + (X & 255)] : NaN; };
  const G = new Float32Array(nx * ny);
  let bad = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const px = A0[0] + i * ix + j * jx, py = A0[1] + i * iy + j * jy, xx = Math.floor(px), yy = Math.floor(py), tx = px - xx, ty = py - yy;
      const v = (gp(xx, yy) * (1 - tx) + gp(xx + 1, yy) * tx) * (1 - ty) + (gp(xx, yy + 1) * (1 - tx) + gp(xx + 1, yy + 1) * tx) * ty;
      if (!isFinite(v)) bad++;
      G[j * nx + i] = v;
    }
  }
  if (bad > nx * ny * .02) throw new Error('Terrain tiles did not load');
  return { G, nx, ny, x0, y0, st, mpc };
}
