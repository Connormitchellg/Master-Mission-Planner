/* Terrain-masked coverage: radial ray sweep over a regular terrain grid, 4/3-earth curvature.
   A band cell is visible when the target altitude clears the steepest terrain slope seen so far. */

export interface ViewshedObserver {
  /** Grid position, cells. */
  x: number;
  y: number;
  /** Observer height above terrain, m. */
  htM: number;
  /** Maximum range, cells (Infinity for none). */
  maxCells: number;
}

export interface ViewshedBand {
  /** Altitude, m. */
  altM: number;
  /** true: altitude is MSL. false: above local terrain. */
  msl: boolean;
}

/** Bilinear terrain (m) at any grid position, clamped to the grid. */
export function bilinear(G: Float32Array, nx: number, ny: number, x: number, y: number): number {
  x = Math.max(0, Math.min(nx - 1.001, x));
  y = Math.max(0, Math.min(ny - 1.001, y));
  const i = Math.floor(x), j = Math.floor(y), a = x - i, b = y - j, q = j * nx + i;
  return (G[q] * (1 - a) + G[q + 1] * a) * (1 - b) + (G[q + nx] * (1 - a) + G[q + nx + 1] * a) * b;
}

/** Visibility per band (1 = covered), OR'ed over all observers. G is terrain in m, mpc is meters per cell. */
export function viewshed(G: Float32Array, nx: number, ny: number, mpc: number, observers: ViewshedObserver[], bands: ViewshedBand[]): Uint8Array[] {
  const V = bands.map(() => new Uint8Array(nx * ny)), K2 = 1 / (2 * 6371000 * 4 / 3);
  const ab = bands.map(b => b.altM), msl = bands.map(b => b.msl);
  for (const o of observers) {
    const ox = o.x, oy = o.y, oi = Math.round(ox), oj = Math.round(oy);
    const zo = (bilinear(G, nx, ny, ox, oy) || 0) + o.htM;
    const far = Math.min(o.maxCells, Math.max(Math.hypot(ox, oy), Math.hypot(nx - ox, oy), Math.hypot(ox, ny - oy), Math.hypot(nx - ox, ny - oy)));
    const nr = Math.ceil(2 * Math.PI * far / 0.6), stp = 0.5;
    if (oi >= 0 && oi < nx && oj >= 0 && oj < ny) for (const v of V) v[oj * nx + oi] = 1;
    for (let r = 0; r < nr; r++) {
      const an = r / nr * 2 * Math.PI, c = Math.cos(an), s = Math.sin(an);
      let mx = -1e9;
      for (let d = stp; d <= far; d += stp) {
        const xx = Math.round(ox + c * d), yy = Math.round(oy + s * d);
        if (xx < 0 || yy < 0 || xx >= nx || yy >= ny) continue;
        const id = yy * nx + xx, g = bilinear(G, nx, ny, ox + c * d, oy + s * d);
        if (!isFinite(g)) continue;
        const dm = d * mpc, cv = dm * dm * K2;
        for (let k = 0; k < ab.length; k++) {
          const zt = msl[k] ? ab[k] : g + ab[k];
          if (msl[k] && zt < g) continue;
          if ((zt - cv - zo) / dm >= mx) V[k][id] = 1;
        }
        const sg = (g - cv - zo) / dm;
        if (sg > mx) mx = sg;
      }
    }
  }
  return V;
}

/** 3x3 box smoothing of a 0/1 mask, for clean outlines. */
export function smoothMask(v: Uint8Array, nx: number, ny: number): Float64Array {
  const f = new Float64Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let s = 0, c = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const ii = i + a, jj = j + b;
      if (ii < 0 || jj < 0 || ii >= nx || jj >= ny) continue;
      s += v[jj * nx + ii]; c++;
    }
    f[j * nx + i] = s / c;
  }
  return f;
}
