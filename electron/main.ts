/* Desktop shell: the planner in its own window, data in a SQLite file under the user's app data folder.
   No local web server: pages load through the app:// protocol and saves go over IPC. */
import { app, BrowserWindow, ipcMain, Menu, net, protocol, shell } from 'electron';
import { join, normalize, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { PlannerDb } from '../server/src/db.ts';
import { Terrain, parseTerrainPath } from '../server/src/terrain.ts';

const DIST = join(__dirname, '..', 'dist');
let db: PlannerDb;
let terrain: Terrain;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);

/* one window: a second launch focuses the first */
if (!app.requestSingleInstanceLock()) app.quit();

function createWindow(): void {
  const win = new BrowserWindow({
    width: 1600, height: 1000, show: false, backgroundColor: '#12161b', title: 'Master Mission Planner', autoHideMenuBar: true,
    webPreferences: { preload: join(__dirname, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  /* links open in the normal browser, never inside the app */
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https?:/.test(url)) void shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith('app://')) e.preventDefault(); });
  void win.loadURL('app://planner/index.html');
}

/* map tiles for the brief export, fetched here so the page can draw them into pictures */
const TILE_HOSTS = /^(server\.arcgisonline\.com|clarity\.maptiles\.arcgis\.com|[abc]\.tile\.opentopomap\.org|tile\.googleapis\.com)$/;
async function tile(u: string | null): Promise<Response> {
  let url: URL;
  try { url = new URL(u || ''); } catch { return new Response('Bad request', { status: 400 }); }
  if (url.protocol !== 'https:' || !TILE_HOSTS.test(url.hostname)) return new Response('Not found', { status: 404 });
  const r = await net.fetch(url.toString());
  return new Response(r.body, { status: r.status, headers: { 'Content-Type': r.headers.get('Content-Type') || 'image/png' } });
}

function menu(): void {
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { label: 'File', submenu: [
      { label: 'Open data folder', click: () => { void shell.openPath(app.getPath('userData')); } },
      { type: 'separator' },
      { role: 'quit' },
    ] },
    { label: 'View', submenu: [{ role: 'reload' }, { role: 'toggleDevTools' }, { type: 'separator' }, { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' }, { type: 'separator' }, { role: 'togglefullscreen' }] },
  ]));
}

app.whenReady().then(() => {
  db = new PlannerDb(join(app.getPath('userData'), 'planner.db'));
  /* Chromium networking: honors system proxy settings */
  terrain = new Terrain({ fetch: (u, i) => net.fetch(u, i), cacheDir: join(app.getPath('userData'), 'terrain-cache') });
  protocol.handle('app', req => {
    const { pathname, searchParams } = new URL(req.url);
    const t = parseTerrainPath(pathname);
    if (t) return terrain.response(...t, searchParams.has('quick'));
    if (pathname === '/tile') return tile(searchParams.get('u'));
    const file = normalize(join(DIST, decodeURIComponent(pathname)));
    if (!file.startsWith(DIST + sep)) return new Response('Not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  ipcMain.handle('state:load', () => db.load());
  ipcMain.handle('state:save', (_e, json: string, reason?: string) => { db.save(JSON.parse(json), reason); return true; });
  ipcMain.on('state:save-sync', (e, json: string) => {
    try { db.save(JSON.parse(json)); e.returnValue = true; } catch { e.returnValue = false; }
  });
  menu();
  createWindow();
});

app.on('second-instance', () => {
  const w = BrowserWindow.getAllWindows()[0];
  if (w) { if (w.isMinimized()) w.restore(); w.focus(); }
});
app.on('window-all-closed', () => { db?.close(); app.quit(); });
