/* Line-of-sight launch altitude along a terrain profile. */
import { ccAt, maxKm, modeRows, tofAt, type FireModes } from './firemodes';

/** Profile sample: [distance from launch point m, terrain ft MSL]. */
export type ProfileSample = [number, number];

export interface LosAnalysis {
  /** Launch-to-target distance, m. */
  D: number;
  prof: ProfileSample[];
  /** Terrain at the launch point, ft MSL. */
  g0: number;
  /** Terrain at the target, ft MSL. */
  tz: number;
  /** Lowest launch altitude with line of sight, ft MSL (not rounded). */
  need: number;
  /** Index of the controlling sample. */
  crit: number;
}

/** Lowest launch altitude A with line of sight to the target at tz:
    for every sample, A + (tz - A) * d/D >= h  ->  A >= (h - tz*d/D) / (1 - d/D).
    The last 75 m before the target are ignored. */
export function lowestLos(prof: ProfileSample[], D: number, tz: number): { need: number; crit: number } {
  let need = prof[0][1], crit = 0;
  for (let i = 1; i < prof.length; i++) {
    const d = prof[i][0];
    if (D - d < 75) break;
    const f = d / D, v = (prof[i][1] - tz * f) / (1 - f);
    if (v > need) { need = v; crit = i; }
  }
  return { need, crit };
}

/** One fire mode's numbers. Cloud clearance is ft MSL (launch altitude + table value). */
export interface ModeNumbers {
  tof: number | null;
  cc: number | null;
  /** True when the values come from the generic filler table. */
  generic: boolean;
}

/** Low mode past its maximum range: launch from the point at maximum range on the shot line. */
export interface LowPoint {
  /** Distance from the firing point, m. */
  d: number;
  km: number;
  msl: number;
  agl: number;
  hat: number;
}

export interface ShotNumbers {
  km: number;
  msl: number;
  agl: number;
  hat: number;
  losMin: number;
  hi: ModeNumbers;
  /** null when the low mode table is empty. */
  lo: (ModeNumbers & { at: LowPoint | null }) | null;
}

const c100 = (v: number) => Math.ceil(v / 100) * 100, r100 = (v: number) => Math.round(v / 100) * 100;

/** Firing-point numbers: altitude rounded up to 100 ft, AGL/HAT to the nearest 100 ft.
    High mode uses the full shot. Low mode past its last table distance is computed from the point
    at that distance from the target (line of sight over the remaining profile; ground = profile sample). */
export function shotNumbers(x: LosAnalysis, opts: { minAgl?: number; altOverride?: number; targetElev?: number | null; modes?: Partial<FireModes> | null }): ShotNumbers {
  const minAgl = opts.minAgl || 0;
  let msl = c100(Math.max(x.need, x.g0 + minAgl));
  if (opts.altOverride && opts.altOverride > 0) msl = opts.altOverride;
  const tel = typeof opts.targetElev === 'number' ? opts.targetElev : x.tz;
  const km = Math.round(x.D / 100) / 10;
  const H = modeRows(opts.modes, 'hi'), L = modeRows(opts.modes, 'lo');
  const hcc = ccAt(H.rows, km);
  const hi: ModeNumbers = { tof: tofAt(H.rows, km), cc: hcc != null ? msl + hcc : null, generic: H.generic };
  let lo: ShotNumbers['lo'] = null;
  const lmax = maxKm(L.rows);
  if (lmax > 0) {
    let at: LowPoint | null = null, lmsl = msl, lkm = km;
    if (km > lmax + 1e-9 && x.prof.length > 1) {
      const d0 = x.D - lmax * 1000;
      let j = x.prof.findIndex(p => p[0] >= d0);
      if (j < 0) j = x.prof.length - 1;
      const sub = x.prof.slice(j).map(([d, h]) => [d - x.prof[j][0], h] as ProfileSample), Ds = x.D - x.prof[j][0];
      const g = sub[0][1], need = lowestLos(sub, Ds, x.tz).need;
      lmsl = c100(Math.max(need, g + minAgl));
      lkm = lmax;
      at = { d: x.prof[j][0], km: lmax, msl: lmsl, agl: r100(lmsl - g), hat: r100(lmsl - tel) };
    }
    const lcc = ccAt(L.rows, lkm);
    lo = { tof: tofAt(L.rows, lkm), cc: lcc != null ? lmsl + lcc : null, generic: L.generic, at };
  }
  return { km, msl, agl: r100(msl - x.g0), hat: r100(msl - tel), losMin: c100(x.need), hi, lo };
}
