# Master Mission Planner

Mission planning and brief product generation. Runs on your own computer: a small local server keeps all data in one SQLite file, and the app opens in your browser. Map imagery, elevation and airspace data load from the internet.

## Run it

1. Install Node.js 22 or newer (LTS) from https://nodejs.org.
2. Windows: double-click `Start Planner.bat`. Other systems: `npm install`, then `npm start`.
3. Open http://localhost:5178.

Data is stored in `data/planner.db`. Copy that file to back it up.

## Bring over missions from the OAD Builder file

1. Open the old `oad-builder.html` (the updated copy with the Export button) in the same browser you used before.
2. On its start page, click **Export**. This saves `oad-builder-export.json`.
3. In the planner start page, click **Import** and pick that file.

Import into a new planner replaces the empty starting data. Import into a planner that already has work adds the imported master missions; a master mission with the same id is replaced. The planner's own **Export** writes a file that **Import** reads back.

## Development

```
npm install
npm run dev        # API server on 5178 + Vite on http://localhost:5173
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
  src/terrain/     Terrarium elevation tiles
  src/map/         planning map, frame, tile sources, grid
  src/oad/         OAD page: contours, blocks, overlays, tables, editors, airspace
  src/slides/      start page and slide bar, elevation analysis, LOS comms / threat WEZ
  src/io/          import and export
server/src/        Node server (Express) and SQLite storage (node:sqlite)
tests/             unit tests
```
