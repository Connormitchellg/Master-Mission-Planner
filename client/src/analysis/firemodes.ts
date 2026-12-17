/* Fire mode tables: time of flight and cloud clearance by distance.
   Generic tables are filler values; a user table replaces one mode. */

/** One table row: distance km, time of flight s, cloud clearance ft above launch altitude. */
export interface ModeRow { km: number; tof: number; cc: number }
export type ModeKey = 'lo' | 'hi';
/** Document setting: null = generic table. */
export interface FireModes { lo: ModeRow[] | null; hi: ModeRow[] | null }

const gen = (n: number, cc: (k: number) => number): ModeRow[] =>
  Array.from({ length: n }, (_, i) => ({ km: i + 1, tof: 5 * (i + 1), cc: cc(i + 1) }));
/** Generic low mode, 1-7 km. */
export const GEN_LO: ModeRow[] = gen(7, k => 100 + 50 * Math.ceil(k / 2));
/** Generic high mode, 1-10 km. */
export const GEN_HI: ModeRow[] = gen(10, k => 800 + 100 * k);
export const GENERIC: Record<ModeKey, ModeRow[]> = { lo: GEN_LO, hi: GEN_HI };

/** Usable rows: finite, positive distance, sorted by distance, one row per distance. */
export function cleanRows(rows: ReadonlyArray<Partial<ModeRow>>): ModeRow[] {
  const ok = rows.filter(r => r && Number.isFinite(r.km as number) && (r.km as number) > 0) as ModeRow[];
  const out: ModeRow[] = [];
  for (const r of [...ok].sort((a, b) => a.km - b.km)) if (!out.length || out[out.length - 1].km !== r.km) out.push(r);
  return out;
}

/** Rows for a mode and whether they are the generic filler values. */
export function modeRows(fm: Partial<FireModes> | null | undefined, k: ModeKey): { rows: ModeRow[]; generic: boolean } {
  const u = fm && fm[k];
  const rows = u ? cleanRows(u) : [];
  return rows.length ? { rows, generic: false } : { rows: GENERIC[k], generic: true };
}

/** Time of flight, s: linear through (0, 0) and the table rows; past the last row the last segment's rate continues. */
export function tofAt(rows: ModeRow[], km: number): number | null {
  const p = [{ km: 0, tof: 0 }, ...rows.filter(r => Number.isFinite(r.tof))];
  if (km <= 0 || p.length < 2) return null;
  let i = 1;
  while (i < p.length - 1 && p[i].km < km) i++;
  const a = p[i - 1], b = p[i];
  return Math.round(a.tof + (b.tof - a.tof) * (km - a.km) / (b.km - a.km));
}

/** Cloud clearance, ft: distance rounds UP to the next row; null past the last row. */
export function ccAt(rows: ModeRow[], km: number): number | null {
  const r = rows.find(x => km <= x.km + 1e-9 && Number.isFinite(x.cc));
  return r ? r.cc : null;
}

/** Maximum range of a mode, km: its last row. */
export const maxKm = (rows: ModeRow[]): number => rows.length ? rows[rows.length - 1].km : 0;
