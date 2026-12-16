/* Persistence: the local planner server (SQLite). Falls back to browser storage when the server is not running. */
import type { PlannerDoc } from './types';

const LOCAL_KEY = 'mmp.doc';
let offline = false;
export const isOffline = (): boolean => offline;

export async function loadDoc(): Promise<PlannerDoc | null> {
  try {
    const r = await fetch('/api/state', { cache: 'no-store' });
    if (!r.ok) throw new Error(String(r.status));
    const j = await r.json();
    return j.doc ?? null;
  } catch {
    offline = true;
    try { return JSON.parse(localStorage.getItem(LOCAL_KEY) || 'null'); } catch { return null; }
  }
}

let pending: string | null = null;
let inflight = false;

async function flush(): Promise<void> {
  if (inflight || pending == null) return;
  const body = pending;
  pending = null;
  inflight = true;
  try {
    const r = await fetch('/api/state', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body });
    if (!r.ok) throw new Error(String(r.status));
  } catch {
    /* server stopped: keep a copy in this browser */
    try { localStorage.setItem(LOCAL_KEY, JSON.stringify(JSON.parse(body).doc)); } catch { /* storage full */ }
  } finally {
    inflight = false;
    if (pending != null) void flush();
  }
}

export function saveDoc(doc: PlannerDoc, reason?: string): void {
  const body = JSON.stringify({ doc, reason });
  if (offline) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(doc)); } catch { /* storage full */ } return; }
  pending = body;
  void flush();
}

/** Last-chance save when the tab closes. */
export function saveOnExit(doc: PlannerDoc): void {
  const body = JSON.stringify({ doc });
  if (offline) { try { localStorage.setItem(LOCAL_KEY, JSON.stringify(doc)); } catch { /* storage full */ } return; }
  navigator.sendBeacon('/api/state', new Blob([body], { type: 'application/json' }));
}
