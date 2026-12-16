/* Elevation service for the desktop app and the planner server: the shared tile composer (shared/terrain.ts)
   with a disk cache of complete tiles. */
import { mkdir, readFile, writeFile, readdir, stat, unlink, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';
import { Terrain as TerrainCore, T, type Fetch, type Source, type TerrainResult, type TileCache } from '../../shared/terrain.ts';

export * from '../../shared/terrain.ts';

const CACHE_VERSION = 'v1';

/* ---------- disk cache encoding: centimeters, row-wise deltas (compresses about 3:1) ---------- */
export function pack(a: Float32Array): Buffer {
  const b = Buffer.alloc(a.length * 4);
  let prev = 0;
  for (let i = 0; i < a.length; i++) { const q = Math.round(a[i] * 100); b.writeInt32LE(q - prev, i * 4); prev = q; }
  return b;
}
export function unpack(b: Buffer): Float32Array {
  const a = new Float32Array(b.length / 4);
  let q = 0;
  for (let i = 0; i < a.length; i++) { q += b.readInt32LE(i * 4); a[i] = q / 100; }
  return a;
}

/** Tiles on disk: deflated centimeter deltas, oldest pruned past the size limit. */
export class DiskCache implements TileCache {
  private pruned = false;
  private dir: string;
  private max: number;
  constructor(dir: string, maxBytes = 2e9) { this.dir = dir; this.max = maxBytes; }

  private file(z: number, x: number, y: number): string { return join(this.dir, CACHE_VERSION, String(z), String(x), y + '.bin'); }

  async read(z: number, x: number, y: number): Promise<TerrainResult | null> {
    try {
      const b = inflateSync(await readFile(this.file(z, x, y)));
      const n = b.readUInt8(0), sources = b.subarray(1, 1 + n).toString('utf8').split(',').filter(Boolean);
      if (b.length === 1 + n + T * T * 4) return { data: unpack(b.subarray(1 + n)), sources };
    } catch { /* not cached */ }
    return null;
  }

  async write(z: number, x: number, y: number, r: TerrainResult): Promise<void> {
    const f = this.file(z, x, y), s = Buffer.from(r.sources.join(','), 'utf8');
    await mkdir(join(f, '..'), { recursive: true });
    const tmp = f + '.' + process.pid + '.tmp';
    await writeFile(tmp, deflateSync(Buffer.concat([Buffer.from([s.length]), s, pack(r.data)]), { level: 6 }));
    await rename(tmp, f);
    if (!this.pruned) { this.pruned = true; this.prune().catch(() => { /* best effort */ }); }
  }

  /** Keeps the disk cache under its size limit, oldest tiles first. Runs once per session. */
  async prune(): Promise<void> {
    const max = this.max, files: { f: string; t: number; n: number }[] = [];
    const walk = async (d: string): Promise<void> => {
      let es;
      try { es = await readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) {
        const p = join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else if (!e.name.endsWith('.tmp')) { try { const st = await stat(p); files.push({ f: p, t: st.atimeMs || st.mtimeMs, n: st.size }); } catch { /* removed meanwhile */ } }
      }
    };
    await walk(this.dir);
    let tot = files.reduce((a, b) => a + b.n, 0);
    files.sort((a, b) => a.t - b.t);
    for (const f of files) { if (tot <= max) break; try { await unlink(f.f); tot -= f.n; } catch { /* in use */ } }
  }
}

export interface TerrainOptions {
  fetch: Fetch;
  /** Disk cache folder; none = memory only. */
  cacheDir?: string;
  cacheMaxBytes?: number;
  /** Replace the source chain (tests). */
  sources?: Source[];
}

export class Terrain extends TerrainCore {
  constructor(o: TerrainOptions) {
    super({ fetch: o.fetch, sources: o.sources, cache: o.cacheDir ? new DiskCache(o.cacheDir, o.cacheMaxBytes) : undefined });
  }
}
