/* Threats and comm points on analysis products are the Data page's threat and JTAC rows.
   Each product point keeps a ref to its row: the row holds where and what, the product point
   only its own analysis inputs (height). Placing or moving a point on a product writes the row. */
import type { CoveragePoint, DataRow, Scope } from './types';
import { mgrsStr, parseLoc } from '../lib/mgrs';
import { THREATS } from '../analysis/threats';

export type LinkList = 'threats' | 'jtacs';

const rowsOf = (sc: Scope, L: LinkList): DataRow[] => {
  if (!sc.rows) sc.rows = {};
  return sc.rows[L] || (sc.rows[L] = []);
};

const CATALOG = new Set([...THREATS.SAM, ...THREATS.ADA].map(t => t[0]));

/** Data rows of a list that have a usable location. */
export function placedRows(sc: Scope, L: LinkList): DataRow[] {
  return rowsOf(sc, L).filter(r => r.grid && parseLoc(r.grid));
}

const label = (r: DataRow, L: LinkList): string => (L === 'threats' ? r.sys : r.cs || r.role || '') || '';

/** Option label for a row. */
export const rowLabel = (r: DataRow, L: LinkList): string => `${label(r, L) || (L === 'threats' ? 'Threat' : 'JTAC')} ${r.grid}`;

/** Copies location, name and range from each point's row. Points whose row is gone are dropped. */
export function pull(sc: Scope, L: LinkList, vps: CoveragePoint[]): CoveragePoint[] {
  const rows = rowsOf(sc, L);
  return vps.filter(v => {
    if (!v.ref) return true;
    const r = rows.find(x => x.id === v.ref);
    if (!r) return false;
    const ll = r.grid ? parseLoc(r.grid) : null;
    if (!ll) return false;
    v.lat = ll[0]; v.lon = ll[1];
    const nm = label(r, L);
    if (nm) v.name = nm.toUpperCase();
    if (L === 'threats') {
      v.sys = CATALOG.has(r.sys) ? r.sys : '';
      const n = parseFloat(r.rng);
      v.rng = isNaN(n) ? '' : n;
    }
    return true;
  });
}

/** Writes each point back to its row, making a row for points that have none. */
export function push(sc: Scope, L: LinkList, vps: CoveragePoint[], uid: () => string): void {
  const rows = rowsOf(sc, L);
  for (const v of vps) {
    if (!Number.isFinite(v.lat)) continue;
    let r = v.ref ? rows.find(x => x.id === v.ref) : undefined;
    if (!r) { r = { id: uid() } as DataRow; if (L === 'jtacs') r.role = 'JTAC'; rows.push(r); v.ref = r.id; }
    r.grid = mgrsStr(v.lat, v.lon, 8);
    if (L === 'threats') {
      r.sys = v.sys || v.name || '';
      if (v.rng !== '' && v.rng != null) r.rng = String(v.rng); else delete r.rng;
      if (v.sys && !r.type) r.type = THREATS.SAM.some(t => t[0] === v.sys) ? 'SAM' : 'AAA';
    } else r.cs = v.name || '';
  }
}

/** A product point for a row. */
export function fromRow(sc: Scope, L: LinkList, r: DataRow, id: string): CoveragePoint | null {
  const v: CoveragePoint = { id, ref: r.id, name: '', lat: NaN, lon: NaN, ht: L === 'threats' ? 10 : 6 };
  return pull(sc, L, [v])[0] || null;
}
