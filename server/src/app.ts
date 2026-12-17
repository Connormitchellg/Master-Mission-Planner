/* HTTP API and static file serving for the planner. Binds to this computer only. */
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PlannerDb } from './db.ts';
import type { Terrain } from './terrain.ts';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/** Hostname and port of a Host header or origin host, e.g. "localhost:5178". */
function splitHost(h: string): { name: string; port: string } {
  const m = h.toLowerCase().match(/^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/);
  return m ? { name: m[1], port: m[2] || '80' } : { name: '', port: '' };
}

/** Blocks other websites from reaching the API: the Host must be this computer on an allowed port
    (stops DNS rebinding), and a browser Origin, when sent, must be the planner itself (stops cross-site requests). */
export function localOnly(ports: number[]): express.RequestHandler {
  const okPorts = new Set(ports.map(String));
  const okHost = (h: string | undefined) => { if (!h) return false; const { name, port } = splitHost(h); return LOCAL_HOSTS.has(name) && okPorts.has(port); };
  return (req, res, next) => {
    if (!okHost(req.headers.host)) { res.status(403).json({ ok: false, error: 'Forbidden host' }); return; }
    const origin = req.headers.origin;
    if (origin !== undefined) {
      let host: string | undefined;
      try { const u = new URL(origin); host = u.protocol === 'http:' ? u.host : undefined; } catch { host = undefined; }
      if (!okHost(host)) { res.status(403).json({ ok: false, error: 'Forbidden origin' }); return; }
    }
    next();
  };
}

export interface AppOptions {
  staticDir?: string;
  /** Ports the app is reached on: the server port, plus the Vite dev server in development. */
  ports: number[];
  /** Elevation tiles at /api/terrain/z/x/y. */
  terrain?: Terrain;
}

export function createApp(db: PlannerDb, opts: AppOptions): express.Express {
  const app = express();
  app.use('/api', localOnly(opts.ports));
  app.use('/api', express.json({ limit: '50mb', type: 'application/json' }));

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });

  app.get('/api/state', (_req, res) => { res.json({ doc: db.load() }); });

  const put = (req: express.Request, res: express.Response) => {
    if (!req.is('application/json')) { res.status(415).json({ ok: false, error: 'JSON required' }); return; }
    try {
      db.save(req.body?.doc, typeof req.body?.reason === 'string' ? req.body.reason : undefined);
      res.json({ ok: true });
    } catch (e) {
      res.status(400).json({ ok: false, error: (e as Error).message });
    }
  };
  app.put('/api/state', put);
  /* sendBeacon on tab close can only POST */
  app.post('/api/state', put);

  const terrain = opts.terrain;
  if (terrain) app.get('/api/terrain/:z/:x/:y', async (req, res) => {
    const r = await terrain.response(Number(req.params.z), Number(req.params.x), Number(req.params.y), req.query.quick !== undefined);
    res.status(r.status);
    r.headers.forEach((v, k) => res.setHeader(k, v));
    res.send(Buffer.from(await r.arrayBuffer()));
  });

  const staticDir = opts.staticDir;
  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => { res.sendFile(join(staticDir, 'index.html')); });
  }
  return app;
}
