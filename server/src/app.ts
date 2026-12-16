/* HTTP API and static file serving for the planner. Binds to this computer only. */
import express from 'express';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import type { PlannerDb } from './db.ts';

export function createApp(db: PlannerDb, staticDir?: string): express.Express {
  const app = express();
  app.use(express.json({ limit: '50mb', type: ['application/json', 'text/plain'] }));

  app.get('/api/health', (_req, res) => { res.json({ ok: true }); });

  app.get('/api/state', (_req, res) => { res.json({ doc: db.load() }); });

  const put = (req: express.Request, res: express.Response) => {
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

  if (staticDir && existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get(/^(?!\/api\/).*/, (_req, res) => { res.sendFile(join(staticDir, 'index.html')); });
  }
  return app;
}
