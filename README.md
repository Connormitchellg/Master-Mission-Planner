# Master Mission Planner

Mission planning and brief product generation, as a Windows desktop app with a local SQLite data file.

## Desktop app

The planner is a Windows desktop app: its own window, started from the desktop icon. All data is saved in one file on this computer:

```
%APPDATA%\Master Mission Planner\planner.db
```

File > Open data folder shows it. Copy that file to back it up. Map imagery, elevation and airspace still load from the internet.

### Install or update

On the Windows computer, from this repository:

```
git pull
npm ci
npm run dist
```

Then run `release\Master-Mission-Planner-Setup-<version>.exe`. It installs for the current user and adds desktop and Start menu shortcuts. Running a newer installer updates the app in place; the data file is kept. Each pull request also builds the installer in GitHub Actions (artifact "Master-Mission-Planner-Setup").

### Elevation data

Contours, elevation analysis, LOS comms and threat WEZ use one elevation service (`shared/terrain.ts`, with the disk cache in `server/src/terrain.ts`). Each 256 px Web Mercator tile is filled per pixel from the best source that covers it:

| Area | Source | Resolution |
|---|---|---|
| US, zoom 15+ | USGS 3DEP dynamic service, bare earth (1 m lidar where flown) | 1 to 10 m |
| US | USGS 3DEP 1/3 arc-second | 10 m |
| Japan | GSI DEM 5A (lidar), 5B/5C, then DEM 10B | 5 to 10 m |
| Everywhere else | Copernicus GLO-30 (surface model: includes trees and buildings) | 30 m |
| Fallback | AWS Terrarium (SRTM-based mix) | 30 m |

Heights are MSL. Complete tiles are cached under `%APPDATA%\Master Mission Planner\terrain-cache` (2 GB cap, oldest removed first). A source that keeps failing is skipped for two minutes. Data: USGS 3DEP (public domain), GSI Japan (出典: 国土地理院), Copernicus DEM GLO-30 (© DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA).

### Single HTML file

`npm run build:html` writes `dist-standalone/Master Mission Planner.html`: the same app in one file that opens from disk in Chrome or Edge, with no install and no server. Differences from the desktop app:

- Data is kept in that browser's storage. On first run it picks up the old OAD Builder's saved data from the same browser. Use Export and Import to move data to the desktop app.
- Elevation is composed in the page from USGS 3DEP, GSI and Terrarium. Copernicus GLO-30 does not allow browser access, so areas outside the US and Japan use Terrarium. No disk cache.

The desktop app stays the primary target. The single file is built from the same source; code that differs is behind `__STANDALONE__`, which is false in the desktop build and removed from it.

### Import and export

The start page has Import and Export. Import reads the planner's own export and the old OAD Builder's export file.

## Development

```
npm install
npm run desktop    # build and open the desktop app
npm run dev        # browser mode: API server on 5178 + Vite on http://localhost:5173
npm run build:html # single-file HTML build
npm test           # unit tests (vitest)
npm run typecheck
```

## Layout

```
client/            browser app (TypeScript, Leaflet, d3-contour)
  index.html       page markup
  src/main.ts      startup: loads the document, wires every view
  src/state.ts     working state (S), document (DB), save
  src/data/        data model, defaults, upgrades from older formats, server API
  src/lib/         MGRS/UTM, geodesy, magnetic variation, DOM helpers
  src/analysis/    pure math: Hellfire tables, line of sight, viewshed, threat ranges
  src/terrain/     elevation tiles for the page
  src/map/         planning map, frame, tile sources, grid
  src/oad/         OAD page: contours, blocks, overlays, tables, editors, airspace
  src/slides/      start page and slide bar, elevation analysis, LOS comms / threat WEZ
  src/io/          import and export
electron/          desktop shell: window, app:// pages, data file over IPC
shared/            elevation tile composer used by the desktop app, the server and the single-file build
server/src/        SQLite storage (node:sqlite) and the elevation service (terrain.ts), shared by the desktop app; Express server for browser mode
tests/             unit tests
```
