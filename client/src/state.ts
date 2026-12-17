/* Working state. S holds the open scope (master mission or mission) plus map-view settings;
   DB is the whole document. Edits go to S, save() writes them back to DB and persists. */
import { DEF, MK, INH, VK } from './data/defaults';
import { buildDoc, fixSlides } from './data/migrate';
import { saveDoc, saveOnExit } from './data/api';
import type { OverlayLine, OverlayPoint, OverlayShape, PlannerDoc, Scope, Slide } from './data/types';
import { dc } from './lib/dom';

export const S: Record<string, any> = {};
export let DB: PlannerDoc;

/** Shared UI state that several modules change. */
export const V = {
  /** Selected item id (overlay, firing point or coverage point). */
  sel: null as string | null,
  /** Analysis slides hide the info blocks except the compass. */
  NOTAB: false,
};

export const STD = (): Scope & { missions: Scope[] } => DB.masters.find(m => m.id === DB.cm) || DB.masters[0];
export const curM = (): Scope => (STD().missions || (STD().missions = [])).find(m => m.id === DB.cur) || STD();
export const isStd = (): boolean => curM() === STD();

export const slideNow = (): Slide | null => ((S.slides || []) as Slide[]).find(s => s.id === S.slide) || null;
export const oadOf = (sl: Slide | null): Slide | null =>
  !sl ? null : sl.type === 'oad' ? sl : ((S.slides || []) as Slide[]).find(o => o.type === 'oad' && o.id === sl.base) || null;
export const curSlide = (): Slide => slideNow() || ({ type: 'oad' } as Slide);
export function syncFrame(): void { const b = oadOf(slideNow()); S.frame = b ? b.frame : null; }

/** Every mission has only its own overlays. Points without a position (added on the Data page, no grid yet) are not drawn. */
export const PTS = (): OverlayPoint[] => (S.points as OverlayPoint[]).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon));
export const LNS = (): OverlayLine[] => S.lines;
export const SHP = (): OverlayShape[] => S.shapes;

export function loadScope(): void {
  const M = curM();
  fixSlides(M, STD());
  for (const k of MK) {
    let v = (INH.includes(k) && M !== STD() && M[k] == null) ? STD()[k] : M[k];
    if (v === undefined || (v === null && !INH.includes(k))) v = dc(DEF[k]);
    S[k] = v;
  }
  if (!S.points) S.points = [];
  if (!S.lines) S.lines = [];
  if (!S.shapes) S.shapes = [];
  if (!S.brief) S.brief = {};
  if (!S.rows) S.rows = {};
  if (!S.vis) S.vis = {};
  if (!S.els) S.els = {};
  if (!S.data) S.data = dc(DEF.data);
  for (const k of ['comm', 'stack', 'tpl']) if (S[k] == null) S[k] = dc(DEF[k]);
  syncFrame();
}

export function syncBack(): void {
  const M = curM();
  for (const k of MK) {
    if (INH.includes(k) && M !== STD() && S[k] === STD()[k]) M[k] = null;
    else M[k] = S[k];
  }
}

let saveT: ReturnType<typeof setTimeout> | undefined;
function writeView(): void {
  const view: Record<string, unknown> = {};
  for (const k of VK) view[k] = S[k];
  DB.view = view;
}
export function save(): void {
  syncBack();
  clearTimeout(saveT);
  saveT = setTimeout(() => { writeView(); saveDoc(DB); }, 250);
}

/** Loads a document into the working state. */
export function initState(doc: PlannerDoc | null): void {
  for (const k of Object.keys(S)) delete S[k];
  Object.assign(S, dc(DEF));
  DB = doc && doc.masters && doc.masters.length ? buildDoc({ v4: doc }) : buildDoc({});
  if (DB.view) Object.assign(S, DB.view);
  loadScope();
}

/** Replaces the whole document (import) and saves it at once. */
export function replaceDoc(doc: PlannerDoc): void {
  initState(doc);
  writeView();
  clearTimeout(saveT);
  saveDoc(DB, 'import');
}

addEventListener('pagehide', () => {
  if (saveT === undefined || !DB) return;
  clearTimeout(saveT);
  saveT = undefined;
  syncBack();
  writeView();
  saveOnExit(DB);
});
