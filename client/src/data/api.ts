/* Persistence. Desktop app: the app's data file through the preload bridge.
   Browser: the local planner server, falling back to browser storage when it is not running.
   Single-file build: browser storage only; picks up the old OAD Builder's saved data on first run. */
import type { PlannerDoc } from './types';
import { buildDoc } from './migrate';

interface DesktopBridge {
  load(): Promise<PlannerDoc | null>;
  save(json: string, reason?: string): Promise<boolean>;
  saveSync(json: string): boolean;
}
const desktop = (window as unknown as { planner?: DesktopBridge }).planner;

const LOCAL_KEY = 'mmp.doc';
let offline = false;
export const isOffline = (): boolean => offline;

function loadLocal(): PlannerDoc | null {
  try {
    const doc = JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null');
    if (doc || !__STANDALONE__) return doc;
    const old = (k: string) => JSON.parse(localStorage.getItem('oadbuilder.' + k) || 'null');
    const src = { v2: old('v2'), v3: old('v3'), v4: old('v4') };
    return src.v2 || src.v3 || src.v4 ? buildDoc(src) : null;
  } catch { return null; }
}

export async function loadDoc(): Promise<PlannerDoc | null> {
  if (desktop) return desktop.load();
  if (__STANDALONE__) { offline = true; return loadLocal(); }
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    return j.doc ?? null;
  } catch {
    offline = true;
    return loadLocal();
  }
}

const keepLocal = (doc: string): void => { try { localStorage.setItem(LOCAL_KEY, doc); } catch { /* storage full */ } };

/* one write at a time; only the latest pending document is written next */
let pending: { doc: string; reason?: string } | null = null;
let inflight = false;

async function write(doc: string, reason?: string): Promise<void> {
  if (desktop) { await desktop.save(doc, reason); return; }
  const r = await fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: `{"doc":${doc}${reason ? `,"reason":${JSON.stringify(reason)}` : ''}}` });
  if (!r.ok) throw new Error(String(r.status));
}

async function flush(): Promise<void> {
  if (inflight || !pending) return;
  const { doc, reason } = pending;
  pending = null;
  inflight = true;
  try { await write(doc, reason); } catch { if (!desktop) keepLocal(doc); } finally {
    inflight = false;
    if (pending) void flush();
  }
}

export function saveDoc(doc: PlannerDoc, reason?: string): void {
  const json = JSON.stringify(doc);
  if (offline) { keepLocal(json); return; }
  pending = { doc: json, reason };
  void flush();
}

/** Last-chance save when the window or tab closes. */
export function saveOnExit(doc: PlannerDoc): void {
  const json = JSON.stringify(doc);
  if (desktop) { desktop.saveSync(json); return; }
  if (offline) { keepLocal(json); return; }
  navigator.sendBeacon('/api/state', new Blob([`{"doc":${json}}`], { type: 'application/json' }));
}
