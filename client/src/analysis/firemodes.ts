/* Fire mode tables: time of flight and cloud clearance by distance, grouped into named modes and presets.
   The Generic preset holds filler values; modes copied from it stay marked until edited. */

/** One table row: distance km, time of flight s, cloud clearance ft above launch altitude. */
export interface ModeRow { km: number; tof: number; cc: number }

/** A named fire mode. gen: filler values. move: past its last row the shot launches from the point at that range. */
export interface FireMode { id: string; name: string; rows: ModeRow[]; gen?: boolean; move?: boolean }
export interface FirePreset { id: string; name: string; modes: FireMode[] }
/** Document setting: saved presets and the preset in use ('generic' = built in). */
export interface FireLib { presets: FirePreset[]; cur: string }

/** Older document setting: a table per mode, null = generic. */
export type ModeKey = 'lo' | 'hi';
export interface FireModes { lo: ModeRow[] | null; hi: ModeRow[] | null }

const mk = (tof: number[], cc: number[]): ModeRow[] => tof.map((t, i) => ({ km: i + 1, tof: t, cc: cc[i] }));
/** Generic low mode, 1-7 km. Cloud clearance tops out at 500 ft. */
export const GEN_LO: ModeRow[] = mk([6, 12, 18, 25, 32, 40, 48], [150, 200, 250, 300, 350, 450, 500]);
/** Generic high mode, 1-10 km. */
export const GEN_HI: ModeRow[] = Array.from({ length: 10 }, (_, i) => ({ km: i + 1, tof: 5 * (i + 1), cc: 800 + 100 * (i + 1) }));
export const GENERIC: Record<ModeKey, ModeRow[]> = { lo: GEN_LO, hi: GEN_HI };

export const GENERIC_ID = 'generic';
const genMode = (k: ModeKey): FireMode => ({ id: k, name: k === 'hi' ? 'High' : 'Low', rows: GENERIC[k].map(r => ({ ...r })), gen: true, move: k === 'lo' });
/** The built-in preset. */
export const genericPreset = (): FirePreset => ({ id: GENERIC_ID, name: 'Generic', modes: [genMode('hi'), genMode('lo')] });

/** Usable rows: finite, positive distance, sorted by distance, one row per distance. */
export function cleanRows(rows: ReadonlyArray<Partial<ModeRow>>): ModeRow[] {
  const ok = rows.filter(r => r && Number.isFinite(r.km as number) && (r.km as number) > 0) as ModeRow[];
  const out: ModeRow[] = [];
  for (const r of [...ok].sort((a, b) => a.km - b.km)) if (!out.length || out[out.length - 1].km !== r.km) out.push(r);
  return out;
}

/** The document's preset library, built from older settings when needed. Changes doc only to add the library. */
export function fireLib(doc: { fireLib?: FireLib | null; fire?: Partial<FireModes> | null }): FireLib {
  if (doc.fireLib && Array.isArray(doc.fireLib.presets)) return doc.fireLib;
  const lib: FireLib = { presets: [], cur: GENERIC_ID };
  const f = doc.fire;
  if (f && (f.hi || f.lo)) {
    const mode = (k: ModeKey): FireMode => {
      const u = f[k] ? cleanRows(f[k]!) : [];
      return u.length ? { ...genMode(k), rows: u.map(r => ({ ...r })), gen: false } : genMode(k);
    };
    lib.presets.push({ id: 'custom', name: 'Custom', modes: [mode('hi'), mode('lo')] });
    lib.cur = 'custom';
  }
  doc.fireLib = lib;
  return lib;
}

/** The preset in use. */
export function curPreset(lib: FireLib): FirePreset {
  return (lib.cur !== GENERIC_ID && lib.presets.find(p => p.id === lib.cur)) || genericPreset();
}

/** Modes to compute: rows cleaned, empty modes left out. */
export function activeModes(p: FirePreset | null | undefined): FireMode[] {
  return (p ? p.modes : genericPreset().modes).map(m => ({ ...m, rows: cleanRows(m.rows) })).filter(m => m.rows.length);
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
