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
    NaN beyond range. Radial ray sweep, 4/3-earth curvature. */
export function minVisAlt(G: Float32Array, nx: number, ny: number, mpc: number, s: HaSource): Float32Array {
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
      const dm = d * mpc, cv = dm * dm * K2;
      if (inside) {
        const id = yy * nx + xx, need = mx === -Infinity ? g : Math.max(g, zo + mx * dm + cv), o = out[id];
        if (!(o <= need)) out[id] = need;
      }
      const sg = (g - cv - zo) / dm;
      if (sg > mx) mx = sg;
    }
  }
  return out;
}

export interface HaTrp { x: number; y: number; /** Terrain, m MSL. */ z: number; /** Lowest altitude that sees this TRP. */ f: Float32Array }

export interface HaInput {
  G: Float32Array;
  nx: number;
  ny: number;
  mpc: number;
  /** Selected TRPs: the aircraft must see all of them. */
  trps: HaTrp[];
  /** Comm nodes: line of sight to any one is enough. */
  com: Float32Array[];
  /** Threats: masked from every threat whose range covers the cell (NaN = out of range). */
  thr: Float32Array[];
}

export interface HaParams {
  /** Lowest and highest aircraft altitude, m AGL. */
  minAgl: number;
  maxAgl: number;
  /** Sensor slant range, m. */
  slantM: number;
}

export interface HaFactors {
  /** Scores 0..1 per cell, or null when the factor has no input. */
  sen: Float32Array | null;
  com: Float32Array | null;
  thr: Float32Array | null;
  /** Aircraft altitude used at each cell, m AGL. */
  agl: Float32Array;
  /** Sensor: lowest altitude that sees every TRP in slant range, m AGL (NaN = none). */
  senAgl: Float32Array | null;
  /** Comms: 1 line of sight at agl. Threat: 0 clear, 1 masked, 2 exposed. */
  comOk: Uint8Array | null;
  thrSt: Uint8Array | null;
}

const COM_RAMP = 150, THR_MARGIN = 150;

export function haFactors(I: HaInput, p: HaParams): HaFactors {
  const { G, nx, ny, mpc } = I, N = nx * ny, span = Math.max(1, p.maxAgl - p.minAgl);
  const agl = new Float32Array(N).fill(p.minAgl);
  let sen: Float32Array | null = null, senAgl: Float32Array | null = null;
  if (I.trps.length) {
    sen = new Float32Array(N); senAgl = new Float32Array(N).fill(NaN);
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const id = j * nx + i, g = G[id];
      let need = -Infinity;
      for (const t of I.trps) { const v = t.f[id]; need = v > need ? v : isNaN(v) ? NaN : need; if (isNaN(need)) break; }
      if (isNaN(need) || !isFinite(g)) continue;
      const a = Math.max(p.minAgl, need - g);
      if (a > p.maxAgl) continue;
      let ok = true;
      for (const t of I.trps) {
        const h = Math.hypot((i - t.x) * mpc, (j - t.y) * mpc), v = g + a - t.z;
        if (h * h + v * v > p.slantM * p.slantM) { ok = false; break; }
      }
      if (!ok) continue;
      agl[id] = a; senAgl[id] = a;
      sen[id] = 1 - 0.8 * (a - p.minAgl) / span;
    }
  }
  let com: Float32Array | null = null, comOk: Uint8Array | null = null;
  if (I.com.length) {
    com = new Float32Array(N); comOk = new Uint8Array(N);
    for (let id = 0; id < N; id++) {
      let need = Infinity;
      for (const f of I.com) { const v = f[id]; if (v < need) need = v; }
      const A = G[id] + agl[id];
      if (need <= A) { com[id] = 1; comOk[id] = 1; } else if (isFinite(need)) com[id] = Math.max(0, 1 - (need - A) / COM_RAMP);
    }
  }
  let thr: Float32Array | null = null, thrSt: Uint8Array | null = null;
  if (I.thr.length) {
    thr = new Float32Array(N); thrSt = new Uint8Array(N);
    for (let id = 0; id < N; id++) {
      let ceil = Infinity;
      for (const f of I.thr) { const v = f[id]; if (v < ceil) ceil = v; }
      const A = G[id] + agl[id];
      if (!isFinite(ceil)) thr[id] = 1;
      else if (A < ceil) { thr[id] = 0.6 + 0.4 * Math.min(1, (ceil - A) / THR_MARGIN); thrSt[id] = 1; }
      else thrSt[id] = 2;
    }
  }
  return { sen, com, thr, agl, senAgl, comOk, thrSt };
}

/** Weighted mean of the factors that have input and weight; weights in the order comms, threat, sensor. */
export function haCombine(F: HaFactors, w: [number, number, number], N: number): Float32Array | null {
  const fs: Array<[Float32Array, number]> = [];
  ([F.com, F.thr, F.sen] as const).forEach((f, k) => { if (f && w[k] > 0) fs.push([f, w[k]]); });
  if (!fs.length) return null;
  const W = fs.reduce((a, [, x]) => a + x, 0), out = new Float32Array(N);
  for (let id = 0; id < N; id++) { let s = 0; for (const [f, x] of fs) s += f[id] * x; out[id] = s / W; }
  return out;
}

/** Score 0..1 to RGB: red, yellow, green. */
export function haColor(s: number): [number, number, number] {
  s = Math.max(0, Math.min(1, s));
  return s < 0.5 ? [220, Math.round(40 + 360 * s), 30] : [Math.round(220 - 400 * (s - 0.5)), 220, 30 + Math.round(40 * (s - 0.5))];
}
