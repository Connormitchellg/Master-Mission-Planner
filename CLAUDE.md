# Notes for Claude

- App UI text: terse and professional. No commentary, help text, parentheticals or casual wording. Never use the name "JoJo" in the app.
- Product styling (OAD layout, colors, symbols) follows the reference brief; keep rendering changes deliberate.
- `client/src/analysis/` holds pure, tested math. Keep DOM and network code out of it.
- Primary target is the Electron desktop app (`electron/main.ts`, data in userData/planner.db over IPC, no local port). Browser mode with `server/` is for development. `npm run build:html` is a secondary single-file build from the same source: keep differences behind `__STANDALONE__` and never fork code for it.
- The whole document saves through `save()` in `client/src/state.ts`; the server stores masters and missions as rows in SQLite.
- Run `npm run typecheck` and `npm test` before committing.
