/* Line-of-sight launch altitude along a terrain profile. */
import { CC_HI, CC_LO, ccFor, tofFor } from './hellfire';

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

export interface ShotNumbers {
  km: number;
  msl: number;
  agl: number;
  hat: number;
  tof: number | null;
  hi: number | null;
  lo: number | null;
  losMin: number;
}

/** Firing-point numbers: altitude rounded up to 100 ft, AGL/HAT to the nearest 100 ft. */
export function shotNumbers(x: LosAnalysis, opts: { minAgl?: number; altOverride?: number; targetElev?: number | null }): ShotNumbers {
  const c100 = (v: number) => Math.ceil(v / 100) * 100, r100 = (v: number) => Math.round(v / 100) * 100;
  const minA = x.g0 + (opts.minAgl || 0);
  let msl = c100(Math.max(x.need, minA));
  if (opts.altOverride && opts.altOverride > 0) msl = opts.altOverride;
  const tel = typeof opts.targetElev === 'number' ? opts.targetElev : x.tz;
  const km = Math.round(x.D / 100) / 10;
  const hi = ccFor(CC_HI, km), lo = ccFor(CC_LO, km);
  return {
    km, msl, agl: r100(msl - x.g0), hat: r100(msl - tel), tof: tofFor(km),
    hi: hi != null ? msl + hi : null, lo: lo != null ? msl + lo : null, losMin: c100(x.need),
  };
}
