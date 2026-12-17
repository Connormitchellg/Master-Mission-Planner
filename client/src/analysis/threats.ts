/* Threat library: named lists of systems and WEZ ranges, saved as presets. */
/* ---------------- threat library presets ---------------- */

/** One system and its WEZ range, km. gen: filler range. */
export interface ThreatSys { name: string; km: number; gen?: boolean }
/** A named list of systems, e.g. SAM. */
export interface ThreatGroup { id: string; name: string; items: ThreatSys[] }
export interface ThreatPreset { id: string; name: string; groups: ThreatGroup[] }
/** Document setting: saved presets and the preset in use ('generic' = built in). */
export interface ThreatLib { presets: ThreatPreset[]; cur: string }

export const TH_GENERIC = 'generic';

/** The built-in preset: four generic systems. MANPAD 6 km; the other ranges are filler. */
export const genericThreats = (): ThreatPreset => ({
  id: TH_GENERIC, name: 'Generic',
  groups: [
    { id: 'sam', name: 'SAM', items: [{ name: 'Long range SAM', km: 40, gen: true }, { name: 'Short range SAM', km: 12, gen: true }] },
    { id: 'manpads', name: 'MANPADS', items: [{ name: 'MANPAD', km: 6 }] },
    { id: 'ada', name: 'ADA', items: [{ name: 'ADA', km: 4, gen: true }] },
  ],
});

export function threatLib(doc: { threatLib?: ThreatLib | null }): ThreatLib {
  if (!doc.threatLib || !Array.isArray(doc.threatLib.presets)) doc.threatLib = { presets: [], cur: TH_GENERIC };
  return doc.threatLib;
}

export function curThreats(lib: ThreatLib | null | undefined): ThreatPreset {
  return (lib && lib.cur !== TH_GENERIC && lib.presets.find(p => p.id === lib.cur)) || genericThreats();
}

/** Range of a system in a preset, km; the first group that lists it wins. */
export function presetRange(p: ThreatPreset, sys: string): number | null {
  for (const g of p.groups) for (const t of g.items) if (t.name === sys && Number.isFinite(t.km)) return t.km;
  return null;
}

/** Group of a system in a preset. */
export function presetGroup(p: ThreatPreset, sys: string): string | null {
  for (const g of p.groups) if (g.items.some(t => t.name === sys)) return g.name;
  return null;
}
