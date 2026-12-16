/* Elevation service. Serves 256 x 256 Web Mercator tiles of meters (Float32), composed per pixel from the
   best source that covers it:
     1. USGS 3DEP (US): best available bare-earth DEM, 1 m lidar where flown (ImageServer, zoom >= 15);
        3DEP 1/3 arc-second (10 m) COGs below zoom 15 and when the ImageServer fails.
     2. GSI (Japan): 5 m DEM (lidar 5A, then photogrammetric 5B/5C), 10 m DEM below that.
     3. Copernicus GLO-30 (global, 30 m). Missing files are open water: sea level.
     4. AWS Terrarium (global mix, SRTM-based): last resort.
   All heights are orthometric (MSL). Tiles are cached on disk once complete. Shared by the desktop app and the server. */
import { fromCustomClient, fromArrayBuffer, BaseClient, BaseResponse, type GeoTIFF, type GeoTIFFImage } from 'geotiff';
import { decode as decodePng } from 'fast-png';
import { mkdir, readFile, writeFile, readdir, stat, unlink, rename } from 'node:fs/promises';
import { join } from 'node:path';
import { deflateSync, inflateSync } from 'node:zlib';

export type Fetch = (url: string, init?: { headers?: Record<string, string>; signal?: AbortSignal }) => Promise<Response>;

export const T = 256;
export const MAX_Z = 17;
const CACHE_VERSION = 'v1';

/* ---------- tile geometry ---------- */
const R = 6378137, WORLD = 2 * Math.PI * R;
export const lonOfPx = (px: number, z: number): number => px / (T * 2 ** z) * 360 - 180;
export const latOfPx = (py: number, z: number): number => Math.atan(Math.sinh(Math.PI * (1 - 2 * py / (T * 2 ** z)))) * 180 / Math.PI;

/** Pixel-center latitudes (per row) and longitudes (per column) of a tile. */
export interface TileGeo { z: number; x: number; y: number; lat: Float64Array; lon: Float64Array; s: number; w: number; n: number; e: number }
export function tileGeo(z: number, x: number, y: number): TileGeo {
  const lat = new Float64Array(T), lon = new Float64Array(T);
  for (let i = 0; i < T; i++) { lon[i] = lonOfPx(x * T + i + .5, z); lat[i] = latOfPx(y * T + i + .5, z); }
  return { z, x, y, lat, lon, n: latOfPx(y * T, z), s: latOfPx((y + 1) * T, z), w: lonOfPx(x * T, z), e: lonOfPx((x + 1) * T, z) };
}

/** Bilinear sample of a row-major grid at fractional pixel-center coordinates; NaN cells are skipped. */
export function bilinear(a: ArrayLike<number>, w: number, h: number, fx: number, fy: number): number {
  const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
  let s = 0, wt = 0;
  for (let k = 0; k < 4; k++) {
    const X = x0 + (k & 1), Y = y0 + (k >> 1);
    if (X < 0 || Y < 0 || X >= w || Y >= h) continue;
    const v = a[Y * w + X];
    if (!Number.isFinite(v)) continue;
    const q = ((k & 1) ? tx : 1 - tx) * ((k >> 1) ? ty : 1 - ty);
    s += v * q; wt += q;
  }
  return wt > 1e-9 ? s / wt : NaN;
}

const valid = (v: number): boolean => Number.isFinite(v) && v > -12000 && v < 9000;

/* ---------- network helpers ---------- */
class Missing extends Error {}

class FetchClient extends BaseClient {
  missing = false;
  private f: Fetch;
  constructor(url: string, f: Fetch) { super(url); this.f = f; }
  async request(o: RequestInit = {}): Promise<BaseResponse> {
    const r = await this.f(this.url, { headers: o.headers as Record<string, string>, signal: o.signal ?? undefined });
    if (r.status === 404 || r.status === 403) { this.missing = true; throw new Missing(this.url); }
    if (!r.ok && r.status !== 206) throw new Error(`${r.status} ${this.url}`);
    const buf = await r.arrayBuffer();
    return new (class extends BaseResponse {
      get ok() { return true; }
      get status() { return r.status; }
      getHeader(n: string) { return r.headers.get(n) ?? undefined; }
      async getData() { return buf; }
    })();
  }
}

/** Small LRU of promises. */
class Lru<V> {
  private m = new Map<string, V>();
  private max: number;
  constructor(max: number) { this.max = max; }
  get(k: string): V | undefined { const v = this.m.get(k); if (v !== undefined) { this.m.delete(k); this.m.set(k, v); } return v; }
  set(k: string, v: V): void { this.m.delete(k); this.m.set(k, v); while (this.m.size > this.max) this.m.delete(this.m.keys().next().value!); }
  delete(k: string): void { this.m.delete(k); }
}

/* ---------- Cloud Optimized GeoTIFF rasters (geographic, one file per 1 x 1 degree) ---------- */
interface Cog { tif: GeoTIFF; images: GeoTIFFImage[]; cx: number; cy: number; rx: number; ry: number; w: number; nodata: number | null }

class CogSet {
  private files = new Lru<Promise<Cog | null>>(24);
  private f: Fetch;
  constructor(f: Fetch) { this.f = f; }

  /** Opened file, null if the file does not exist (cached), rejects on network failure (not cached). */
  open(url: string): Promise<Cog | null> {
    let p = this.files.get(url);
    if (p) return p;
    const c = new FetchClient(url, this.f);
    p = fromCustomClient(c, { allowFullFile: false }).then(async tif => {
      const n = await tif.getImageCount(), images: GeoTIFFImage[] = [];
      for (let i = 0; i < n; i++) images.push(await tif.getImage(i));
      const im = images[0], [ox, oy] = im.getOrigin(), [rx, ry] = im.getResolution();
      const isPoint = (im.getGeoKeys() as Record<string, number> | null)?.GTRasterTypeGeoKey === 2;
      const nd = im.getGDALNoData();
      /* corner of pixel (0,0) */
      return { tif, images, cx: isPoint ? ox - rx / 2 : ox, cy: isPoint ? oy - ry / 2 : oy, rx, ry, w: im.getWidth(), nodata: nd } as Cog;
    }, e => { if (c.missing || e instanceof Missing) return null; throw e; });
    p.catch(() => this.files.delete(url));
    this.files.set(url, p);
    return p;
  }

  /** Fill NaN pixels of out (for this tile) from one file covering [lat0,lat0+1) x [lon0,lon0+1). Returns false if the file is missing. */
  async fill(url: string, g: TileGeo, out: Float32Array, cell: number, inFile: (la: number, lo: number) => boolean): Promise<boolean> {
    const cog = await this.open(url);
    if (!cog) return false;
    /* coarsest overview still finer than the tile's pixels */
    let im = cog.images[0], sc = 1;
    for (const o of cog.images.slice(1)) {
      const s = cog.w / o.getWidth();
      if (Math.abs(cog.rx) * s * 111320 * Math.cos(g.lat[128] * Math.PI / 180) <= cell * 0.75 && s > sc) { im = o; sc = s; }
    }
    const rx = cog.rx * sc, ry = cog.ry * sc, W = im.getWidth(), H = im.getHeight();
    const fx = (lo: number) => (lo - cog.cx) / rx - .5, fy = (la: number) => (la - cog.cy) / ry - .5;
    const x0 = Math.max(0, Math.floor(Math.min(fx(g.w), fx(g.e))) - 1), x1 = Math.min(W, Math.ceil(Math.max(fx(g.w), fx(g.e))) + 2);
    const y0 = Math.max(0, Math.floor(Math.min(fy(g.n), fy(g.s))) - 1), y1 = Math.min(H, Math.ceil(Math.max(fy(g.n), fy(g.s))) + 2);
    if (x1 <= x0 || y1 <= y0) return true;
    const r = await im.readRasters({ window: [x0, y0, x1, y1], samples: [0], interleave: true }) as unknown as ArrayLike<number>;
    const ww = x1 - x0, hh = y1 - y0, nd = cog.nodata;
    const a = new Float32Array(ww * hh);
    for (let i = 0; i < a.length; i++) { const v = r[i]; a[i] = (nd !== null && v === nd) || !valid(v) ? NaN : v; }
    for (let j = 0; j < T; j++) {
      const la = g.lat[j], py = fy(la) - y0;
      for (let i = 0; i < T; i++) {
        const k = j * T + i;
        if (!Number.isNaN(out[k])) continue;
        const lo = g.lon[i];
        if (!inFile(la, lo)) continue;
        const v = bilinear(a, ww, hh, fx(lo) - x0, py);
        if (valid(v)) out[k] = v;
      }
    }
    return true;
  }
}

/** 1 x 1 degree cells touched by a tile. */
function cells(g: TileGeo): [number, number][] {
  const c: [number, number][] = [];
  for (let la = Math.floor(g.s); la <= Math.floor(g.n - 1e-12); la++) for (let lo = Math.floor(g.w); lo <= Math.floor(g.e - 1e-12); lo++) c.push([la, lo]);
  return c;
}
const pad = (n: number, w: number) => String(Math.abs(n)).padStart(w, '0');

/* ---------- PNG tile pyramids (Terrarium, GSI) ---------- */
type Decoder = (r: number, g: number, b: number, a: number) => number;
export const decodeTerrarium: Decoder = (r, g, b) => r * 256 + g + b / 256 - 32768;
export const decodeGsi: Decoder = (r, g, b, a) => {
  if (a === 0) return NaN;
  const x = r * 65536 + g * 256 + b;
  if (x === 8388608) return NaN;
  return (x < 8388608 ? x : x - 16777216) * 0.01;
};

class PngPyramid {
  private tiles = new Lru<Promise<Float32Array | null>>(512);
  private f: Fetch;
  constructor(f: Fetch) { this.f = f; }
  /** Decoded tile, null if absent (404), rejects on network failure. */
  tile(url: string, dec: Decoder): Promise<Float32Array | null> {
    let p = this.tiles.get(url);
    if (p) return p;
    p = this.f(url).then(async r => {
      if (r.status === 404 || r.status === 403) return null;
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      const im = decodePng(new Uint8Array(await r.arrayBuffer()));
      const ch = im.channels, d = im.data, a = new Float32Array(im.width * im.height);
      for (let i = 0; i < a.length; i++) { const v = dec(d[i * ch], d[i * ch + 1], d[i * ch + 2], ch > 3 ? d[i * ch + 3] : 255); a[i] = valid(v) ? v : NaN; }
      return a;
    });
    p.catch(() => this.tiles.delete(url));
    this.tiles.set(url, p);
    return p;
  }

  /** Fill NaN pixels of out from pyramid level L (tiles 256 px, same XYZ scheme). urlOf(L,x,y). Missing tiles leave pixels NaN. */
  async fill(g: TileGeo, out: Float32Array, L: number, urlOf: (x: number, y: number) => string, dec: Decoder): Promise<void> {
    const s = 2 ** (L - g.z);
    const pxL = (p: number) => (p + .5) * s - .5;
    const X0 = Math.floor((pxL(g.x * T) - 1) / T), X1 = Math.floor((pxL(g.x * T + T - 1) + 1) / T);
    const Y0 = Math.floor((pxL(g.y * T) - 1) / T), Y1 = Math.floor((pxL(g.y * T + T - 1) + 1) / T);
    const nL = 2 ** L, need: Promise<void>[] = [], got = new Map<string, Float32Array | null>();
    for (let ty = Math.max(0, Y0); ty <= Math.min(nL - 1, Y1); ty++) for (let tx = X0; tx <= X1; tx++) {
      const wx = ((tx % nL) + nL) % nL;
      need.push(this.tile(urlOf(wx, ty), dec).then(a => { got.set(tx + '/' + ty, a); }));
    }
    await Promise.all(need);
    const at = (X: number, Y: number) => { const a = got.get(Math.floor(X / T) + '/' + Math.floor(Y / T)); return a ? a[(((Y % T) + T) % T) * T + (((X % T) + T) % T)] : NaN; };
    for (let j = 0; j < T; j++) {
      const py = pxL(g.y * T + j), y0 = Math.floor(py), ty = py - y0;
      for (let i = 0; i < T; i++) {
        const k = j * T + i;
        if (!Number.isNaN(out[k])) continue;
        const px = pxL(g.x * T + i), x0 = Math.floor(px), tx = px - x0;
        let sum = 0, wt = 0;
        for (let q = 0; q < 4; q++) {
          const v = at(x0 + (q & 1), y0 + (q >> 1));
          if (!Number.isFinite(v)) continue;
          const w = ((q & 1) ? tx : 1 - tx) * ((q >> 1) ? ty : 1 - ty);
          sum += v * w; wt += w;
        }
        if (wt > 1e-9) out[k] = sum / wt;
      }
    }
  }
}

/* ---------- sources ---------- */
export interface Source { id: string; covers(g: TileGeo): boolean; fill(g: TileGeo, out: Float32Array): Promise<void> }

const boxes = (b: number[][]) => (g: TileGeo) => b.some(([s, w, n, e]) => g.n > s && g.s < n && g.e > w && g.w < e);
/* CONUS, Alaska, Hawaii, Puerto Rico / USVI, Guam / CNMI */
const usBoxes = boxes([[24, -125.5, 49.5, -66.5], [51, -180, 72, -129], [18.5, -161, 22.5, -154.5], [17.5, -68, 18.8, -64.5], [13, 144.5, 15.5, 146]]);
const jpBoxes = boxes([[20, 122, 46, 154]]);

const cellPx = (g: TileGeo) => WORLD * Math.cos(g.lat[128] * Math.PI / 180) / (T * 2 ** g.z);

function usgs13(cogs: CogSet): Source {
  return {
    id: '3dep10', covers: usBoxes,
    async fill(g, out) {
      for (const [la, lo] of cells(g)) {
        const name = `${la + 1 >= 0 ? 'n' : 's'}${pad(la + 1, 2)}${lo >= 0 ? 'e' : 'w'}${pad(lo, 3)}`;
        await cogs.fill(`https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/13/TIFF/current/${name}/USGS_13_${name}.tif`, g, out, cellPx(g),
          (a, o) => a >= la && a < la + 1 && o >= lo && o < lo + 1);
      }
    },
  };
}

/** 3DEP dynamic mosaic: best available resolution (1 m lidar where it exists). Output grid = tile grid. */
function usgsBest(f: Fetch, minZ: number): Source {
  return {
    id: '3dep', covers: g => g.z >= minZ && usBoxes(g),
    async fill(g, out) {
      const x0 = g.x * T / (T * 2 ** g.z) * WORLD - WORLD / 2, x1 = (g.x + 1) * T / (T * 2 ** g.z) * WORLD - WORLD / 2;
      const y1 = WORLD / 2 - g.y * T / (T * 2 ** g.z) * WORLD, y0 = WORLD / 2 - (g.y + 1) * T / (T * 2 ** g.z) * WORLD;
      const u = 'https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?f=image&format=tiff&pixelType=F32'
        + `&bbox=${x0},${y0},${x1},${y1}&bboxSR=3857&imageSR=3857&size=${T},${T}&compression=None&interpolation=RSP_BilinearInterpolation&noDataInterpretation=esriNoDataMatchAny`;
      const r = await f(u);
      if (!r.ok) throw new Error(`${r.status} 3DEP`);
      const ct = r.headers.get('content-type') || '';
      if (!/tiff|octet/.test(ct)) throw new Error('3DEP response');
      const tif = await fromArrayBuffer(await r.arrayBuffer()), im = await tif.getImage();
      if (im.getWidth() !== T || im.getHeight() !== T) throw new Error('3DEP size');
      const nd = im.getGDALNoData(), a = await im.readRasters({ samples: [0], interleave: true }) as unknown as ArrayLike<number>;
      for (let k = 0; k < T * T; k++) if (Number.isNaN(out[k])) { const v = a[k]; if (valid(v) && v !== nd && v > -1000) out[k] = v; }
    },
  };
}

function gsi(png: PngPyramid): Source {
  const u = (layer: string, L: number) => (x: number, y: number) => `https://cyberjapandata.gsi.go.jp/xyz/${layer}/${L}/${x}/${y}.png`;
  return {
    id: 'gsi', covers: jpBoxes,
    async fill(g, out) {
      if (g.z >= 15) for (const l of ['dem5a_png', 'dem5b_png', 'dem5c_png']) await png.fill(g, out, 15, u(l, 15), decodeGsi);
      const L = Math.min(14, g.z);
      await png.fill(g, out, L, u('dem_png', L), decodeGsi);
    },
  };
}

function copernicus(cogs: CogSet): Source {
  return {
    id: 'glo30', covers: () => true,
    async fill(g, out) {
      for (const [la, lo] of cells(g)) {
        if (la < -90 || la >= 90) continue;
        const LO = ((lo + 180) % 360 + 360) % 360 - 180;
        const name = `Copernicus_DSM_COG_10_${la >= 0 ? 'N' : 'S'}${pad(la, 2)}_00_${LO >= 0 ? 'E' : 'W'}${pad(LO, 3)}_00_DEM`;
        const inCell = (a: number, o: number) => a >= la && a < la + 1 && o >= lo && o < lo + 1;
        const ok = await cogs.fill(`https://copernicus-dem-30m.s3.amazonaws.com/${name}/${name}.tif`, g, out, cellPx(g), inCell);
        if (!ok) for (let j = 0; j < T; j++) for (let i = 0; i < T; i++) {
          const k = j * T + i;
          if (Number.isNaN(out[k]) && inCell(g.lat[j], g.lon[i])) out[k] = 0;
        }
      }
    },
  };
}

function terrarium(png: PngPyramid): Source {
  return {
    id: 'terrarium', covers: () => true,
    fill: (g, out) => { const L = Math.min(15, g.z); return png.fill(g, out, L, (x, y) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${L}/${x}/${y}.png`, decodeTerrarium); },
  };
}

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

/* ---------- service ---------- */
export interface TerrainResult { data: Float32Array; sources: string[] }
export interface TerrainOptions {
  fetch: Fetch;
  /** Disk cache folder; none = memory only. */
  cacheDir?: string;
  cacheMaxBytes?: number;
  /** Replace the source chain (tests). */
  sources?: Source[];
}

export class Terrain {
  private f: Fetch;
  private chain: Source[];
  private mem = new Lru<Promise<TerrainResult>>(256);
  private pruned = false;
  private active = 0;
  /** Per source: consecutive failures and the time it may be tried again. */
  private health = new Map<string, { n: number; until: number }>();
  private queue: (() => void)[] = [];

  private o: TerrainOptions;

  constructor(o: TerrainOptions) {
    this.o = o;
    /* a few requests at a time to each host keeps public services responsive */
    this.f = (url, init) => this.limit(() => o.fetch(url, init));
    const cogs = new CogSet(this.f), png = new PngPyramid(this.f);
    this.chain = o.sources ?? [usgsBest(this.f, 15), usgs13(cogs), gsi(png), copernicus(cogs), terrarium(png)];
  }

  private async limit<R>(fn: () => Promise<R>): Promise<R> {
    if (this.active >= 12) await new Promise<void>(r => this.queue.push(r));
    this.active++;
    try { return await fn(); } finally { this.active--; this.queue.shift()?.(); }
  }

  private file(z: number, x: number, y: number): string { return join(this.o.cacheDir!, CACHE_VERSION, String(z), String(x), y + '.bin'); }

  /** Elevation tile (m). Rejects when part of the tile could not be loaded. */
  tile(z: number, x: number, y: number): Promise<TerrainResult> {
    if (!(Number.isInteger(z) && z >= 0 && z <= MAX_Z && Number.isInteger(x) && Number.isInteger(y) && y >= 0 && y < 2 ** z)) return Promise.reject(new RangeError('tile'));
    x = ((x % 2 ** z) + 2 ** z) % 2 ** z;
    const k = z + '/' + x + '/' + y;
    let p = this.mem.get(k);
    if (p) return p;
    p = this.load(z, x, y);
    p.catch(() => this.mem.delete(k));
    this.mem.set(k, p);
    return p;
  }

  private async load(z: number, x: number, y: number): Promise<TerrainResult> {
    if (this.o.cacheDir) {
      try {
        const b = inflateSync(await readFile(this.file(z, x, y)));
        const n = b.readUInt8(0), sources = b.subarray(1, 1 + n).toString('utf8').split(',').filter(Boolean);
        if (b.length === 1 + n + T * T * 4) return { data: unpack(b.subarray(1 + n)), sources };
      } catch { /* not cached */ }
    }
    const g = tileGeo(z, x, y), out = new Float32Array(T * T).fill(NaN), sources: string[] = [];
    let failed = false;
    for (const s of this.chain) {
      if (!out.some(Number.isNaN)) break;
      if (!s.covers(g)) continue;
      const h = this.health.get(s.id);
      if (h && h.until > Date.now()) { failed = true; continue; }
      const before = out.reduce((c, v) => c + (Number.isNaN(v) ? 1 : 0), 0);
      try {
        await s.fill(g, out);
        this.health.delete(s.id);
      } catch {
        failed = true;
        /* a source that keeps failing is rested for two minutes so tiles do not wait on it */
        const n = (h?.n ?? 0) + 1;
        this.health.set(s.id, { n, until: n >= 3 ? Date.now() + 120000 : 0 });
        continue;
      }
      const after = out.reduce((c, v) => c + (Number.isNaN(v) ? 1 : 0), 0);
      if (after < before) sources.push(s.id);
    }
    if (out.some(Number.isNaN)) throw new Error('terrain unavailable');
    /* a tile completed by a fallback after a network failure is served but not kept */
    if (this.o.cacheDir && !failed) void this.store(z, x, y, out, sources);
    return { data: out, sources };
  }

  private async store(z: number, x: number, y: number, data: Float32Array, sources: string[]): Promise<void> {
    try {
      const f = this.file(z, x, y), s = Buffer.from(sources.join(','), 'utf8');
      await mkdir(join(f, '..'), { recursive: true });
      const tmp = f + '.' + process.pid + '.tmp';
      await writeFile(tmp, deflateSync(Buffer.concat([Buffer.from([s.length]), s, pack(data)]), { level: 6 }));
      await rename(tmp, f);
      if (!this.pruned) { this.pruned = true; this.prune().catch(() => { /* best effort */ }); }
    } catch { /* cache is best effort */ }
  }

  /** Keeps the disk cache under its size limit, oldest tiles first. Runs once per session. */
  async prune(): Promise<void> {
    const max = this.o.cacheMaxBytes ?? 2e9, files: { f: string; t: number; n: number }[] = [];
    const walk = async (d: string): Promise<void> => {
      let es;
      try { es = await readdir(d, { withFileTypes: true }); } catch { return; }
      for (const e of es) {
        const p = join(d, e.name);
        if (e.isDirectory()) await walk(p);
        else if (!e.name.endsWith('.tmp')) { try { const st = await stat(p); files.push({ f: p, t: st.atimeMs || st.mtimeMs, n: st.size }); } catch { /* removed meanwhile */ } }
      }
    };
    await walk(this.o.cacheDir!);
    let tot = files.reduce((a, b) => a + b.n, 0);
    files.sort((a, b) => a.t - b.t);
    for (const f of files) { if (tot <= max) break; try { await unlink(f.f); tot -= f.n; } catch { /* in use */ } }
  }

  /** HTTP response for /api/terrain/z/x/y: little-endian Float32 meters, sources in X-Terrain-Source. */
  async response(z: number, x: number, y: number): Promise<Response> {
    try {
      const r = await this.tile(z, x, y);
      return new Response(new Uint8Array(r.data.buffer as ArrayBuffer, r.data.byteOffset, r.data.byteLength), {
        headers: { 'Content-Type': 'application/octet-stream', 'X-Terrain-Source': r.sources.join(','), 'Cache-Control': 'max-age=86400' },
      });
    } catch (e) {
      return new Response(e instanceof RangeError ? 'Bad tile' : 'Unavailable', { status: e instanceof RangeError ? 400 : 502 });
    }
  }
}

/** Parses "/api/terrain/z/x/y" style paths. */
export function parseTerrainPath(p: string): [number, number, number] | null {
  const m = p.match(/\/api\/terrain\/(\d+)\/(-?\d+)\/(\d+)(?:\.bin)?$/);
  return m ? [+m[1], +m[2], +m[3]] : null;
}
