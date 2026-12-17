/* Builds and upgrades the planner document, including data saved by the single-file OAD Builder
   (browser storage keys oadbuilder.v2 / v3 / v4). */
import { DEF, MK, INH, DEFAULT_MASTER_NAME, GEN_STACK, GEN_TPL } from './defaults';
import type { LocalPoint, Master, PlannerDoc, Scope } from './types';
import { SOCAL_AIRFIELDS } from './localSeed';
import { routeToWaypoints } from './routes';

const dc = <T>(o: T): T => (o == null ? o : JSON.parse(JSON.stringify(o)));

/** Raw values of the old app's browser storage keys. */
export interface LegacyStorage { v2?: any; v3?: any; v4?: any }

/** Working state seeded from defaults plus the oldest settings key. */
export function seedState(v2: any): Record<string, any> {
  const S = dc(DEF);
  if (v2 && typeof v2 === 'object') {
    if (v2.vbase === 'img' && !v2.isrc) v2.vbase = 'clarity';
    Object.assign(S, v2);
  }
  return S;
}

/** Sample info-block values that earlier versions put in every new master mission. */
const SAMPLE = {
  comm: [['A3*', 'DASC / TAC(A)', 'BLACKLIST / SCARFACE 74', 'F914', 'BOLT'], ['A4*', 'TAD PRI', 'SEMINOLE 21', 'F919', 'CARBON'],
    ['26*', 'TAD ALT', 'SEMINOLE 21', '253.25', 'BRASS'], ['A1*', 'INTFLT', 'VIPER 91', 'A01.225', 'NICKEL']],
  stack: [['24-28K', 'UAS'], ['23K', 'FW OUT'], ['22K', 'FW IN'], ['10-21K', 'FW CAS/DAS'], ["6000' MSL", 'COORD LVL'], ['SFC-6K MSL', 'RW']],
  tpl: 'TPL\n1) IDF\n2) ARMOR\n3) MECH\n4) SAM/ADA*\n5) TECH & PERS',
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Blanks info blocks that still hold the untouched sample values. Edited blocks are kept. */
export function clearSamples(sc: Scope): void {
  const s = sc as any;
  if (same(s.comm, SAMPLE.comm)) s.comm = dc(DEF.comm);
  if (same(s.stack, SAMPLE.stack)) s.stack = Array.from({ length: 6 }, () => ['', '']);
  if (s.tpl === SAMPLE.tpl) s.tpl = 'TPL';
  if (s.data && s.data.ver === 'v1.0') s.data.ver = '';
}

/** Document from whatever was stored; applies the one-time "Earlier work" move (mig5). */
export function buildDoc(src: LegacyStorage, now: number = Date.now()): PlannerDoc {
  let DB: PlannerDoc | null = src.v4 && src.v4.masters ? dc(src.v4) : null;
  if (!DB) {
    const S = seedState(dc(src.v2));
    const old = src.v3 ? dc(src.v3) : null;
    let m: any;
    if (old && old.std) { m = old.std; m.missions = old.missions || []; }
    else { m = {}; for (const k of MK) m[k] = dc(S[k]); m.missions = []; }
    m.id = 'm' + now.toString(36);
    m.name = DEFAULT_MASTER_NAME;
    DB = { masters: [m as Master], cm: m.id, cur: 'master', view: old && old.view };
  }
  if (!DB.mig5) {
    for (const m of DB.masters) {
      const pts = m.points || [], lns = m.lines || [], sl = m.slides || [];
      if (pts.length || lns.length || sl.length) {
        m.missions = m.missions || [];
        const E: any = { id: 'mig' + now.toString(36) };
        for (const k of ['comm', 'stack', 'tpl', 'data', 'els', 'vis', 'pw', 'pt', 'cint', 'cidx', 'mvOver', 'mvVal', 'bscale', 'sscale', 'obase', 'tone']) E[k] = null;
        for (const k of ['els', 'vis', 'pw', 'pt', 'cint', 'cidx', 'mvOver', 'mvVal', 'bscale', 'sscale', 'obase', 'tone']) E[k] = dc(m[k]);
        if (!sl.length && m.frame) sl.push({ id: 'oad', type: 'oad', name: 'OAD 1', frame: dc(m.frame) });
        Object.assign(E, { name: 'Earlier work', points: pts, lines: lns, slides: sl, slide: m.slide });
        m.missions.unshift(E);
        m.points = []; m.lines = []; m.slides = []; m.slide = null;
      }
    }
    DB.mig5 = 1;
  }
  for (const m of DB.masters) if (!m.missions) m.missions = [];
  if (!DB.mig6) {
    for (const m of DB.masters) { clearSamples(m); for (const x of m.missions) clearSamples(x); }
    DB.mig6 = 1;
  }
  if (!DB.mig7) {
    if (!DB.local) DB.local = seedLocal();
    DB.mig7 = 1;
  }
  if (!DB.mig9) {
    for (const m of DB.masters) for (const x of [m, ...m.missions]) {
      if (!x.points) x.points = [];
      for (const l of x.lines || []) if (l.kind === 'route' && l.pts && l.pts.length) routeToWaypoints(l, x.points);
    }
    DB.mig9 = 1;
  }
  if (!DB.mig8) {
    for (const m of DB.masters) for (const x of m.missions) { ownBlocks(x, m); tagFromMaster(x, m); }
    DB.mig8 = 1;
  }
  if (!DB.mig10) {
    for (const m of DB.masters) for (const x of [m, ...m.missions]) fillGeneric(x);
    DB.mig10 = 1;
  }
  if (!DB.local) DB.local = [];
  if (!DB.masters.some(m => m.id === DB!.cm)) DB.cm = DB.masters[0].id;
  return DB;
}

/** Blank altitude stack and TPL get the generic content back. Edited blocks are kept. */
export function fillGeneric(sc: Scope): void {
  const s = sc as any;
  if (Array.isArray(s.stack) && s.stack.every((r: string[]) => Array.isArray(r) && r.every(v => !String(v || '').trim()))) s.stack = dc(GEN_STACK);
  if (typeof s.tpl === 'string' && (!s.tpl.trim() || s.tpl.trim() === 'TPL')) s.tpl = GEN_TPL;
}

/** Local points library seed: Southern California airfields. */
export function seedLocal(): LocalPoint[] {
  return SOCAL_AIRFIELDS.map(([ident, name, type, lat, lon, elev], i) => ({ id: 'af' + i, ident, name, type, lat, lon, elev }));
}

/** Info blocks that earlier versions took live from the master: the mission keeps the values it showed. */
function ownBlocks(x: Scope, master: Scope): void {
  for (const k of INH) if (x[k] == null) x[k] = dc(master[k] ?? DEF[k]);
}

/** Marks the list entries, points and lines a mission holds as copies of its master's (same id). */
export function tagFromMaster(x: Scope, master: Scope): void {
  const ids = (a: { id: string }[] | undefined) => new Set((a || []).map(q => q.id));
  const mp = ids(master.points), ml = ids(master.lines);
  for (const p of x.points || []) if (mp.has(p.id)) p.fm = true;
  for (const l of x.lines || []) if (ml.has(l.id)) l.fm = true;
  for (const [k, rows] of Object.entries(x.rows || {})) {
    const mr = ids(master.rows?.[k]);
    for (const r of rows) if (mr.has(r.id)) r.fm = '1';
  }
}

/** New mission under a master: a copy of everything the master holds except its slides. The master only
    pre-fills; after this the two are independent. Copied list entries carry fm. */
export function missionFrom(master: Scope, id: string): Scope {
  const M: any = { id };
  for (const k of MK) M[k] = master[k] == null ? dc(DEF[k]) : dc(master[k]);
  M.points = dc(master.points || []); M.lines = dc(master.lines || []);
  M.slides = []; M.slide = null;
  tagFromMaster(M, master);
  return M;
}

/** Copy of a mission for another master mission: its own overlays and slides, and the info blocks
    it took from its old master kept as they were. The target master's data is not merged in. */
export function copyMission(x: Scope, from: Scope, id: string): Scope {
  const c = dc(x);
  c.id = id;
  for (const k of INH) if (c[k] == null) c[k] = dc(from[k] ?? DEF[k]);
  return c;
}

/** Every OAD is its own slide with its own frame; analysis slides sit on one OAD (base). */
export function fixSlides(M: Scope, master: Scope): void {
  if (!M.slides) M.slides = [];
  const legacy = M.frame || (M !== master ? master.frame : null);
  for (const s of M.slides) if (s.type === 'oad' && !s.frame && legacy) s.frame = dc(legacy);
  M.slides = M.slides.filter(s => s.type !== 'oad' || s.frame);
  const oads = M.slides.filter(s => s.type === 'oad');
  oads.forEach((s, i) => { if (!s.name || s.name === 'OAD') s.name = 'OAD ' + (i + 1); });
  for (const s of M.slides) if (s.type !== 'oad' && !oads.some(o => o.id === s.base)) s.base = oads[0] ? oads[0].id : null;
  if (!M.slides.find(s => s.id === M.slide)) M.slide = M.slides[0] ? M.slides[0].id : null;
}

/** Export file written by this app. */
export const EXPORT_FORMAT = 'master-mission-planner';
/** Export file written by the single-file OAD Builder. */
export const LEGACY_EXPORT_FORMAT = 'oad-builder-export';

/** Accepts this app's export, the old app's export, or a bare stored document. */
export function parseImport(raw: any): PlannerDoc {
  if (!raw || typeof raw !== 'object') throw new Error('Unrecognized file');
  if (raw.format === EXPORT_FORMAT && raw.doc) return buildDoc({ v4: raw.doc });
  if (raw.format === LEGACY_EXPORT_FORMAT) {
    const st = raw.storage || {};
    const parse = (v: any) => (typeof v === 'string' ? JSON.parse(v) : v);
    const src: LegacyStorage = { v2: parse(st['oadbuilder.v2']), v3: parse(st['oadbuilder.v3']), v4: parse(st['oadbuilder.v4']) };
    if (!src.v2 && !src.v3 && !src.v4) throw new Error('No saved data in file');
    return buildDoc(src);
  }
  if (Array.isArray(raw.masters)) return buildDoc({ v4: raw });
  throw new Error('Unrecognized file');
}

const scopeHasContent = (m: Scope): boolean => !!((m.points && m.points.length) || (m.lines && m.lines.length) || (m.slides && m.slides.length));

/** True for a document nobody has worked in yet: one default master with no missions or content. */
export function isPristine(doc: PlannerDoc): boolean {
  return doc.masters.length === 1 && !doc.masters[0].missions.length && !scopeHasContent(doc.masters[0]);
}

export interface MergeResult { doc: PlannerDoc; added: number; replaced: number; missions: number }

/** Adds imported master missions. A master with the same id replaces the existing one. A pristine document is replaced outright. */
export function mergeDocs(cur: PlannerDoc, inc: PlannerDoc): MergeResult {
  const missions = inc.masters.reduce((n, m) => n + m.missions.length, 0);
  if (isPristine(cur)) return { doc: dc(inc), added: inc.masters.length, replaced: 0, missions };
  const doc = dc(cur);
  let added = 0, replaced = 0;
  for (const m of inc.masters) {
    const i = doc.masters.findIndex(x => x.id === m.id);
    if (i >= 0) { doc.masters[i] = dc(m); replaced++; } else { doc.masters.push(dc(m)); added++; }
  }
  return { doc, added, replaced, missions };
}
