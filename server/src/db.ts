/* SQLite storage for the planner document: one row per master mission and per mission, plus workspace settings. */
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const SCHEMA_VERSION = 1;

export interface Doc {
  masters: Array<Record<string, any> & { id: string; name?: string; missions?: Array<Record<string, any> & { id: string; name?: string }> }>;
  cm: string;
  cur: string;
  view?: unknown;
  mig5?: number;
}

export class PlannerDb {
  private db: DatabaseSync;

  constructor(file: string) {
    if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
    this.db = new DatabaseSync(file);
    this.db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA foreign_keys = ON;
      CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS master_missions (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        position INTEGER NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS missions (
        master_id TEXT NOT NULL REFERENCES master_missions(id) ON DELETE CASCADE,
        id TEXT NOT NULL,
        name TEXT NOT NULL,
        position INTEGER NOT NULL,
        data TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        PRIMARY KEY (master_id, id)
      );
      CREATE TABLE IF NOT EXISTS snapshots (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT NOT NULL,
        reason TEXT NOT NULL,
        doc TEXT NOT NULL
      );
    `);
    this.setMeta('schema_version', SCHEMA_VERSION);
  }

  private setMeta(key: string, value: unknown): void {
    this.db.prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value));
  }

  private getMeta<T>(key: string): T | undefined {
    const r = this.db.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return r ? JSON.parse(r.value) : undefined;
  }

  /** The whole document, or null before the first save. */
  load(): Doc | null {
    const ws = this.getMeta<{ cm: string; cur: string; view?: unknown; mig5?: number }>('workspace');
    const masters = this.db.prepare('SELECT id, name, data FROM master_missions ORDER BY position').all() as { id: string; name: string; data: string }[];
    if (!ws || !masters.length) return null;
    const missions = this.db.prepare('SELECT master_id, id, name, data FROM missions ORDER BY master_id, position').all() as { master_id: string; id: string; name: string; data: string }[];
    return {
      ...ws,
      masters: masters.map(m => ({
        ...JSON.parse(m.data), id: m.id, name: m.name,
        missions: missions.filter(x => x.master_id === m.id).map(x => ({ ...JSON.parse(x.data), id: x.id, name: x.name })),
      })),
    };
  }

  /** Replaces the stored document. Rows that did not change keep their timestamps. */
  save(doc: Doc, reason?: string): void {
    if (!doc || !Array.isArray(doc.masters) || !doc.masters.length) throw new Error('Invalid document');
    const now = new Date().toISOString();
    this.db.exec('BEGIN');
    try {
      if (reason) {
        const prev = this.load();
        if (prev) this.db.prepare('INSERT INTO snapshots (created_at, reason, doc) VALUES (?, ?, ?)').run(now, reason, JSON.stringify(prev));
        this.db.prepare('DELETE FROM snapshots WHERE id NOT IN (SELECT id FROM snapshots ORDER BY id DESC LIMIT 20)').run();
      }
      const { masters, ...ws } = doc;
      this.setMeta('workspace', ws);
      const oldM = new Map((this.db.prepare('SELECT id, name, position, data FROM master_missions').all() as any[]).map(r => [r.id, r]));
      const oldX = new Map((this.db.prepare('SELECT master_id, id, name, position, data FROM missions').all() as any[]).map(r => [r.master_id + '\u0000' + r.id, r]));
      const upM = this.db.prepare('INSERT INTO master_missions (id, name, position, data, updated_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, position = excluded.position, data = excluded.data, updated_at = excluded.updated_at');
      const upX = this.db.prepare('INSERT INTO missions (master_id, id, name, position, data, updated_at) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(master_id, id) DO UPDATE SET name = excluded.name, position = excluded.position, data = excluded.data, updated_at = excluded.updated_at');
      const keepM = new Set<string>(), keepX = new Set<string>();
      masters.forEach((m, i) => {
        const { missions = [], id, name = '', ...rest } = m;
        const data = JSON.stringify(rest), o = oldM.get(id);
        keepM.add(id);
        if (!o || o.name !== name || o.position !== i || o.data !== data) upM.run(id, name, i, data, now);
        missions.forEach((x, j) => {
          const { id: xid, name: xname = '', ...xrest } = x;
          const xdata = JSON.stringify(xrest), k = id + '\u0000' + xid, ox = oldX.get(k);
          keepX.add(k);
          if (!ox || ox.name !== xname || ox.position !== j || ox.data !== xdata) upX.run(id, xid, xname, j, xdata, now);
        });
      });
      const delX = this.db.prepare('DELETE FROM missions WHERE master_id = ? AND id = ?');
      for (const k of oldX.keys()) if (!keepX.has(k)) { const [mid, xid] = k.split('\u0000'); delX.run(mid, xid); }
      const delM = this.db.prepare('DELETE FROM master_missions WHERE id = ?');
      for (const id of oldM.keys()) if (!keepM.has(id)) delM.run(id);
      this.db.exec('COMMIT');
    } catch (e) {
      this.db.exec('ROLLBACK');
      throw e;
    }
  }

  close(): void { this.db.close(); }
}
