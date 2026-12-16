/* Planner server: node --experimental-strip-types server/src/index.ts */
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { PlannerDb } from './db.ts';
import { createApp } from './app.ts';
import { Terrain } from './terrain.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const port = Number(process.env.PORT || 5178);
const host = process.env.HOST || '127.0.0.1';
const dbFile = process.env.PLANNER_DB || join(root, 'data', 'planner.db');

const db = new PlannerDb(dbFile);
const devPort = Number(process.env.DEV_PORT || 5173);
const terrain = new Terrain({ fetch: (u, i) => fetch(u, i), cacheDir: join(root, 'data', 'terrain-cache') });
const app = createApp(db, { staticDir: join(root, 'dist'), ports: [port, devPort], terrain });
const server = app.listen(port, host, () => {
  console.log(`Mission planner running at http://localhost:${port}`);
  console.log(`Data file: ${dbFile}`);
});

const stop = () => { server.close(); db.close(); process.exit(0); };
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
