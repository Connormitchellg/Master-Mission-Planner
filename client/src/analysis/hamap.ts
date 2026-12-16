/* Holding area suitability. Basis: Air NTTP 3-22.3-H-1 para 7.2.3.1.1 (LOS comms with the TACP, sanctuary from threats,
   sensor acquisition of the TRPs). Every factor is built from one field per point: the lowest altitude at each cell
   that has line of sight to that point. */
import { bilinear } from './viewshed';

export interface HaSource {
  /** Grid position, cells. */
  x: number;
  y: number;
  /** Height above terrain, m. */
  htM: number;
  /** Maximum ground range, cells. */
  maxCells: number;
}

/** Lowest altitude (m MSL, never below terrain) at each cell with line of sight to the source.
    NaN beyond range. Radial ray sweep, 4/3-earth curvature. O: terrain used for masking (e.g. buffered),
    applied beyond nearM from the source; G is used inside it and for the cell's own terrain. */
export function minVisAlt(G: Float32Array, nx: number, ny: number, mpc: number, s: HaSource, O?: Float32Array, nearM = 75): Float32Array {
  const out = new Float32Array(nx * ny).fill(NaN), K2 = 1 / (2 * 6371000 * 4 / 3);
  const ox = s.x, oy = s.y, zo = (bilinear(G, nx, ny, ox, oy) || 0) + s.htM;
  const far = Math.min(s.maxCells, Math.max(Math.hypot(ox, oy), Math.hypot(nx - ox, oy), Math.hypot(ox, ny - oy), Math.hypot(nx - ox, ny - oy)));
  const oi = Math.round(ox), oj = Math.round(oy);
  if (oi >= 0 && oi < nx && oj >= 0 && oj < ny) out[oj * nx + oi] = G[oj * nx + oi];
  const nr = Math.ceil(2 * Math.PI * far / 0.6), stp = 0.5;
  for (let r = 0; r < nr; r++) {
    const an = r / nr * 2 * Math.PI, c = Math.cos(an), sn = Math.sin(an);
    let mx = -Infinity;
    for (let d = stp; d <= far; d += stp) {
      const px = ox + c * d, py = oy + sn * d, xx = Math.round(px), yy = Math.round(py);
      const inside = xx >= 0 && yy >= 0 && xx < nx && yy < ny;
      if (!inside && (px < -1 || py < -1 || px > nx || py > ny)) {
        /* outside the grid: keep going only if the ray can still come back in */
        if ((px < 0 && c <= 0) || (py < 0 && sn <= 0) || (px > nx && c >= 0) || (py > ny && sn >= 0)) break;
        continue;
      }
      const g = bilinear(G, nx, ny, px, py);
      if (!isFinite(g)) continue;
      const dm = d * mpc, cv = dm * dm * K2, gm = O && dm > nearM ? bilinear(O, nx, ny, px, py) : g;
      if (inside) {
        const id = yy * nx + xx, need = mx === -Infinity ? g : Math.max(g, zo + mx * dm + cv), o = out[id];
        if (!(o <= need)) out[id] = need;
      }
      const sg = (gm - cv - zo) / dm;
      if (sg > mx) mx = sg;
    }
  }
  return out;
}

/** Highest terrain within r m of each cell (square window), for conservative line of sight. */
export function buffered(G: Float32Array, nx: number, ny: number, mpc: number, r: number): Float32Array {
  const k = Math.round(r / mpc);
  if (k < 1) return G;
  const A = new Float32Array(nx * ny), B = new Float32Array(nx * ny);
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let m = -Infinity;
    for (let a = Math.max(0, i - k); a <= Math.min(nx - 1, i + k); a++) { const v = G[j * nx + a]; if (v > m) m = v; }
    A[j * nx + i] = m;
  }
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let m = -Infinity;
    for (let b = Math.max(0, j - k); b <= Math.min(ny - 1, j + k); b++) { const v = A[b * nx + i]; if (v > m) m = v; }
    B[j * nx + i] = m;
  }
  return B;
}

export interface HaTrp { x: number; y: number; /** Terrain, m MSL. */ z: number; /** Lowest altitude that sees this TRP. */ f: Float32Array }
export interface HaThreat { x: number; y: number; /** Range, cells. */ rc: number; /** Lowest altitude the threat sees (NaN out of range). */ f: Float32Array }

export interface HaInput {
  G: Float32Array;
  nx: number;
  ny: number;
  mpc: number;
  /** Selected TRPs: the aircraft must see all of them. */
  trps: HaTrp[];
  /** Comm nodes: line of sight to any one is enough. */
  com: Float32Array[];
  thr: HaThreat[];
}

export interface HaParams {
  /** Lowest and highest aircraft altitude, m AGL. */
  minAgl: number;
  maxAgl: number;
  /** Sensor slant range, m. */
  slantM: number;
}

/* Basis, Air NTTP 3-22.3-H-1:
   - 7.2.3.1.1: HA sanctuary from known threats by terrain masking or standoff from the WEZ; LOS comms with the
     TACP; not on prominent terrain (preplanned artillery targets).
   - 5.2.1.1.3.1: breaking LOS is the best denial of acquisition. 5.2.2.2.1.3: remain outside the WEZ.
   - Ch 14 and 15.8.3.7.1: HA allows target correlation and balances sensor performance against the threat.
   - 7.2.3.1.4.1: sensor range; equal or higher elevation than the target for acquisition.
   Joint model: no factor is primary. Every altitude from min to max is judged on all factors at once (TRP LOS and
   slant range, comms LOS, threat exposure or masking); a cell scores the best result one altitude achieves, lower
   altitude preferred among equals. Exposure inside a WEZ disqualifies the altitude outright (a cell with no masked
   altitude is red whatever the weights); other shortfalls cost in proportion to what is given up, weighted by the
   sliders. */

/** Mask margin below which the mask is thin (DEM and navigation error), m. */
export const MASK_MIN = 30;
/** Mask margin with full credit, m. */
const MASK_FULL = 150;
/** Shortfall in altitude at which a missed TRP or comms LOS earns nothing, m. */
const SHORT = 150;
/** Prominence at which a cell scores 0 on terrain, m. */
export const PROM_MAX = 60;
/** Altitude levels per cell. */
const LEVELS = 32;

export interface HaMeasure {
  I: HaInput;
  p: HaParams;
  /** Height above the mean terrain within 500 m, m. */
  prom: Float32Array;
  /** Altitude levels, m AGL. */
  alts: number[];
}

export function haMeasure(I: HaInput, p: HaParams): HaMeasure {
  const { G, nx, ny, mpc } = I, N = nx * ny, lo = p.minAgl, hi = Math.max(p.minAgl, p.maxAgl);
  const L = hi > lo ? LEVELS : 1, alts = Array.from({ length: L }, (_, k) => lo + (hi - lo) * k / Math.max(1, L - 1));
  const r = Math.max(1, Math.round(500 / mpc)), W = nx + 1, S = new Float64Array(W * (ny + 1)), prom = new Float32Array(N);
  for (let j = 0; j < ny; j++) { let row = 0; for (let i = 0; i < nx; i++) { row += isFinite(G[j * nx + i]) ? G[j * nx + i] : 0; S[(j + 1) * W + i + 1] = S[j * W + i + 1] + row; } }
  for (let j = 0; j < ny; j++) {
    const j0 = Math.max(0, j - r), j1 = Math.min(ny, j + r + 1);
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(0, i - r), i1 = Math.min(nx, i + r + 1);
      prom[j * nx + i] = G[j * nx + i] - (S[j1 * W + i1] - S[j0 * W + i1] - S[j1 * W + i0] + S[j0 * W + i0]) / ((j1 - j0) * (i1 - i0));
    }
  }
  return { I, p, prom, alts };
}

/** Best altitude for one cell and the factor values there. */
export interface HaCell {
  score: number;
  /** Altitude, m AGL. */
  agl: number;
  /** TRPs seen within slant range, and longest slant range to a seen TRP, m. */
  seen: number;
  slant: number;
  /** Comms LOS at that altitude; climb needed for comms, m (NaN = none within limits). */
  com: boolean | null;
  climb: number;
  /** Mask margin, m: Infinity outside every WEZ, negative when exposed. */
  margin: number | null;
}

let TV = new Float64Array(8), TH = new Float64Array(8), TZ = new Float64Array(8);

/** Weights 0..10 in the order comms, threat, sensor, terrain. */
export function haCellAt(M: HaMeasure, w: number[], id: number, detail = false): HaCell | number {
  const { I, p, prom, alts } = M, { G, nx, mpc } = I, g = G[id];
  if (!isFinite(g)) return 0;
  const i = id % nx, j = (id - i) / nx, span = Math.max(1, alts[alts.length - 1] - alts[0]);
  const nT = I.trps.length, hasC = I.com.length > 0, hasT = I.thr.length > 0;
  const wc = hasC ? w[0] : 0, wt = hasT ? Math.min(1, w[1] / 10) : 0, ws = nT ? w[2] : 0, wr = w[3] || 0, wq = wc + ws + wr;
  const ter = 1 - Math.max(0, Math.min(1, prom[id] / PROM_MAX));
  /* per-cell constants */
  let cNeed = Infinity;
  for (const f of I.com) { const v = f[id]; if (v < cNeed) cNeed = v; }
  const tz = nT ? Math.max(...I.trps.map(t => t.z)) : 0, rel = g - tz, below = nT && rel < 0 ? 1 - 0.15 * Math.min(1, -rel / 100) : 1;
  if (TV.length < nT) { TV = new Float64Array(nT); TH = new Float64Array(nT); TZ = new Float64Array(nT); }
  /* per-cell constants: TRP needs and horizontal distances, lowest altitude any in-range threat sees */
  const tv = TV, th2 = TH, tzz = TZ;
  for (let n = 0; n < nT; n++) { const t = I.trps[n], dx = (i - t.x) * mpc, dy = (j - t.y) * mpc; tv[n] = t.f[id]; th2[n] = dx * dx + dy * dy; tzz[n] = t.z; }
  let thMin = Infinity;
  for (const t of I.thr) { const v = t.f[id]; if (v < thMin) thMin = v; }
  const s2 = p.slantM * p.slantM, cw = wq ? 1 / wq : 0;
  let best = 0, bk = -1;
  for (let k = 0; k < alts.length; k++) {
    const a = alts[k], A = g + a;
    /* exposed inside a WEZ: the altitude is out */
    if (hasT && thMin - A <= 0) break;
    /* sensor: mean over TRPs; seen within slant range 1 less up to 25% for range; missed by d m of altitude
       0.5 x (1 - d / 150); out of slant range 0 */
    let sen = 1;
    if (nT) {
      let sum = 0;
      for (let n = 0; n < nT; n++) {
        const dz = A - tzz[n], d2 = th2[n] + dz * dz, v = tv[n];
        if (d2 > s2 || !(v <= Infinity)) continue;
        sum += v <= A ? 1 - 0.25 * Math.sqrt(d2) / p.slantM : 0.5 * Math.max(0, 1 - (v - A) / SHORT);
      }
      sen = sum / nT * below;
    }
    /* comms: LOS 1; missed by d m 0.5 x (1 - d / 150); none 0 */
    const com = !hasC ? 1 : cNeed <= A ? 1 : isFinite(cNeed) ? 0.5 * Math.max(0, 1 - (cNeed - A) / SHORT) : 0;
    /* threat: exposed disqualifies the altitude; outside every WEZ 1; masked 0.3 at no margin, 0.55 at the
       thin-mask limit, 1 at 150 m */
    let thr = 1;
    if (hasT && thMin < Infinity) {
      const m = thMin - A;
      thr = m < MASK_MIN ? 0.3 + 0.25 * m / MASK_MIN : 0.55 + 0.45 * Math.min(1, (m - MASK_MIN) / (MASK_FULL - MASK_MIN));
    }
    const q = wq ? (wc * com + ws * sen + wr * ter) * cw : 1;
    /* lower altitude preferred: up to 20% over the altitude band */
    const sc = q * (1 - wt * (1 - thr)) * (1 - 0.2 * (a - alts[0]) / span);
    if (sc > best + 1e-6) { best = sc; bk = k; }
  }
  if (!detail) return best;
  if (bk < 0) return { score: 0, agl: NaN, seen: 0, slant: 0, com: null, climb: NaN, margin: -1 };
  const a = alts[bk], A = g + a;
  let seen = 0, slant = 0, m: number | null = hasT ? Infinity : null;
  for (const t of I.trps) {
    const d = Math.hypot((i - t.x) * mpc, (j - t.y) * mpc, A - t.z);
    if (d <= p.slantM && t.f[id] <= A) { seen++; slant = Math.max(slant, d); }
  }
  for (const t of I.thr) { const v = t.f[id]; if (v - A < m!) m = v - A; }
  return { score: best, agl: a, seen, slant, com: hasC ? cNeed <= A : null, climb: hasC && isFinite(cNeed) ? Math.max(0, cNeed - A) : NaN, margin: m };
}

/** Score 0..1 per cell; null when no factor has input and weight. */
export function haScore(M: HaMeasure, w: number[]): Float32Array | null {
  const { I } = M, N = I.nx * I.ny;
  if (!((I.com.length && w[0]) || (I.thr.length && w[1]) || (I.trps.length && w[2]) || w[3])) return null;
  const sc = new Float32Array(N);
  for (let id = 0; id < N; id++) sc[id] = haCellAt(M, w, id) as number;
  return sc;
}

/** Score 0..1 to RGB: red, yellow, green. */
export function haColor(s: number): [number, number, number] {
  s = Math.max(0, Math.min(1, s));
  return s < 0.5 ? [220, Math.round(40 + 360 * s), 30] : [Math.round(220 - 400 * (s - 0.5)), 220, 30 + Math.round(40 * (s - 0.5))];
}
