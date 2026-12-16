/* Hellfire employment parameters: time of flight by km and cloud clearance above launch altitude.
   Cloud clearance distance rounds UP to the next row. */

const HF_TOF = [0, 4, 7, 10, 15, 19, 25, 32, 40];

/** Seconds, interpolated between whole km; null beyond 8 km. */
export function tofFor(km: number): number | null {
  if (km > 8 || km <= 0) return null;
  const i = Math.min(7, Math.floor(km)), f = km - i;
  return Math.round(HF_TOF[i] + (HF_TOF[i + 1] - HF_TOF[i]) * f);
}

export type ClearanceTable = ReadonlyArray<readonly [number, number]>;
/** Mod LOAL-HI: km -> ft above launch MSL. */
export const CC_HI: ClearanceTable = [[3, 900], [5, 1150], [7, 1350], [8, 1500]];
/** Mod LOAL-LO: km -> ft above launch MSL. None past 7 km. */
export const CC_LO: ClearanceTable = [[3, 150], [5, 200], [7, 300]];

export const ccFor = (t: ClearanceTable, km: number): number | null => {
  const r = t.find(([k]) => km <= k + 1e-9);
  return r ? r[1] : null;
};
