/* JFIRE (Oct 2019) tables 83 and 84, km. SAM: maximum effective range. ADA: tactical range x 1.25. */

export const THREATS: Record<'SAM' | 'ADA', Array<[string, number]>> = {
  SAM: [['SA-2d', 43], ['SA-2f', 34], ['SA-3', 24], ['SA-5', 300], ['SA-6', 25], ['SA-7', 4.2], ['SA-8', 10], ['SA-9', 4.2], ['SA-10', 75], ['SA-11A', 32],
    ['SA-12A', 75], ['SA-12B', 100], ['SA-13', 5], ['SA-14', 6], ['SA-15', 12], ['SA-16', 5], ['SA-17', 32], ['SA-18', 5.2], ['SA-19', 12], ['SA-20', 200],
    ['SA-21', 120], ['SA-22', 20], ['SA-24', 8], ['SA-26', 28], ['Stinger Basic', 7.4], ['Roland II', 8], ['Crotale/Shahine', 28], ['Hawk', 40], ['CSA-2', 60],
    ['CSA-9', 100], ['QW1', 5]],
  ADA: [['2S6', 4.0], ['KS-12A', 10.2], ['KS-19', 13.7], ['M1985', 4.0], ['M38/M46', 1.0], ['M53/M59', 3.0], ['S-60/Type 59', 6.5], ['Type 80', 5.5],
    ['Twin 37', 4.0], ['ZPU-1/2/4', 1.4], ['ZSU 23-4', 2.5], ['ZSU 57-2', 4.0], ['ZU-23', 2.0]],
};

export const ADA_K = 1.25;

export function thRange(sys: string): number | null {
  for (const [n, r] of THREATS.SAM) if (n === sys) return r;
  for (const [n, r] of THREATS.ADA) if (n === sys) return Math.round(r * ADA_K * 100) / 100;
  return null;
}

/* ---------------- threat library presets ---------------- */

/** One system and its WEZ range, km. */
export interface ThreatSys { name: string; km: number }
/** A named list of systems, e.g. SAM. */
export interface ThreatGroup { id: string; name: string; items: ThreatSys[] }
export interface ThreatPreset { id: string; name: string; groups: ThreatGroup[] }
/** Document setting: saved presets and the preset in use ('generic' = built in). */
export interface ThreatLib { presets: ThreatPreset[]; cur: string }

export const TH_GENERIC = 'generic';

/** The built-in preset: JFIRE tables, ADA ranges already x 1.25. */
export const genericThreats = (): ThreatPreset => ({
  id: TH_GENERIC, name: 'Generic',
  groups: (['SAM', 'ADA'] as const).map(g => ({ id: g.toLowerCase(), name: g, items: THREATS[g].map(([name]) => ({ name, km: thRange(name)! })) })),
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
