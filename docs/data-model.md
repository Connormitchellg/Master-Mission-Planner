# Mission data model

One document (`PlannerDoc`, `client/src/data/types.ts`) holds every master mission, its missions and
their slides. Each master mission and mission is a `Scope`. Every piece of mission data is stored once,
in the scope, and every view reads and writes that same record:

| Data | Stored in | Shown and edited in |
|---|---|---|
| Targets / TRPs | `scope.points` (kind `T`) | OAD, map, Data page (Targets and TRPs), TGT table, elevation / heat map |
| Waypoints, IPs, OPs, LZs | `scope.points` (kinds `W`, `IP`, `OP`, `LZ`) | OAD, map, Data page (Waypoints, IPs, OPs, LZs), WPT table |
| ACMs (HAs, BPs) | `scope.points` (kinds `HA`, `BP`; size `wk`/`hk` km, `fah`, `alt`, `eff`) | OAD, map, Data page (ACMs), WPT table |
| Routes | `scope.lines` (kind `route`; `wp` = waypoint ids in order, `pts` follows them; `rtype`, `alt`, `spd`). Built on the map only. | OAD (toggle), map, Data page (Routes) |
| Phase lines, boundaries | `scope.lines` (kind `pl`) | OAD, map, Data page |
| Drawn lines | `scope.lines` (kind `line` or missing; `color`). Product-only: never exported to JMPS or ATAK (`data/drawing.ts`). | OAD, map |
| Squares, circles, crosses | `scope.shapes` (`kind`, center, `w`/`h` km, `rot` deg from grid up, `style`, `color`). Product-only. | OAD, map |
| Comm plan | `scope.comm` (rows: BTN, AGENCY, C/S, FREQ, COLOR) | OAD comm card, Data page |
| Altitude stack | `scope.stack` (rows: ALT, WHO) | OAD, Data page |
| TPL, OCA, BINGO | `scope.tpl`, `scope.data.oca`, `scope.data.bingo` | OAD blocks, Data page |
| All other brief fields | `scope.brief[fieldId]` (text) | Data page, products |
| All other brief lists | `scope.rows[listId]` (rows of text keyed by column id, plus `id`) | Data page, products |
| Local points | `doc.local` (one library shared by every master mission) | Map, OAD (toggle), Data page |

The master mission only pre-fills: a new mission gets a copy of everything the master holds except its
slides (`missionFrom` in `migrate.ts`), and the two are independent from then on. List rows, points and
lines copied this way carry `fm` (shown as a Master badge on the Data page). mig8 gave missions saved
with live `comm`/`stack`/`tpl`/`data` (`null`) their own copy.

A route's line is rebuilt from its waypoints (`syncRoutes` in `data/routes.ts`) on every save and redraw,
so moving a waypoint on the map, an OAD or the Data page moves the route. mig9 gave routes drawn before
this their own waypoints.

Points added on the Data page without a grid have no position (`lat`/`lon` not finite) and are not drawn
until a grid is entered or they are placed. `PTS()` in `state.ts` returns placed points only.

Each OAD slide shows the waypoints (every WPT table kind) and routes inside its frame. `slide.show` holds
the ones shown or hidden by hand, by id, and covers the map symbols and the WPT table (`oad/visible.ts`).
TRPs are not filtered. The scope toggles in `vis` still apply on top.

## Brief template

`client/src/data/brief.ts` lays the brief out in the order of New Air NTTP Appendix A, Table A-1
(Tactical Mission Briefing Guide) with the CAS / FAC(A) addendum items folded in. `BRIEF` is a list of
sections; each item is a field (`FieldDef`) or a list (`ListDef`). Field and list ids are unique across
the template (`FIELDS`, `LISTS`). Use the accessors, not the raw storage:

- `getField(scope, FIELDS.id)` / `setField(...)`
- `listItems(scope, LISTS.id)`, `getCell(list, item, col)`, `setCell(...)`, `addItem`, `removeItem`

Field ids by section (types: text, area = multi-line, time = HHMM, date = YYYY-MM-DD):

1. Introduction and situation: `event`, `msn`, `date`, `hack`, `jtar`, `flight`, `tasking`, `general`,
   `acstat`, `illum`, `iff`, `crypto`, `emcon`. Lists `timeline` (event, time, loc, btn), `aircraft`
   (cs, type, buno, spot, crew, load, fuel, laser, vdl), `wx` (when, where, ceil, vis, wind, temp, alt).
2. Enemy situation: `pid`, `coa`, `ccir`, `thconc`, `safe`, `sarneg`, `sarfreq`, `csarwords`. Lists
   `enemy` (size, act, grid, unit, time, equip), `threats` (sys, type, grid, rng km, cap, cm, lvl L/M/H).
3. Friendly situation: `higher`, `intent`, `fires`, `marks`, `fmark`, `gonogo`, `roe`. Lists `phases`
   (name, desc, trig, start, end), `assets` (air assets: cat Tasked/Contingency, cs, num, type, role, status Notional/Actual, play, freq, ord,
   tos = time windows `HHMM-HHMM LABEL` one per line, route, ha, altb, alert, loc, cap), `jtacs` (role, cs, net,
   color, grid), `idf` (cs, type, freq, grid, maxord, pdf, resp), `fscm` (name, type, agency, eff, desc),
   `pl` (phase lines: name, grids), `efst` (name, task, purpose, method, effect, ord).
4. Mission: `statement`, `tos0`, `tos1`, `tot`, `maxsup`, `weight`, `prec`, `bpt`, `endstate`. Lists
   `tasks` (task, type), `nogo` (item, crit), `minwx` (phase, ceil, vis).
5. Prelaunch through ingress: `man`, `start`, `checkin`, `takeoff`, `ddt`, `bump`, `arm`, `form`,
   `light`, `fence`, `imc`, `hazards`, `wpncond`, `wpnchk`, `goggle`, `power`, `evasive`, `iimc`, `msa`,
   `chatter`. Lists `routes` (name, rtype, alt, spd, grids = waypoints `NUM NAME` one per line; a grid adds a waypoint), `points` (kind, num, name, grid, elev).
6. Objective area and CAS: `terrain`, `oawx`, `oalight`, `tpl`, `oca`, `los`, `wez`, `dri`, `sensor`,
   `holding`, `pgm`, `unguided`, `illumplan`, `expend`, `suparms`, `casci`. Lists `targets` (num, name,
   grid, elev), `acms` (kind, num, name, grid, size, fah, alt, eff), `stack`, `nine` (tgt, ip, hdg, dist,
   elev, desc, grid, mark, frnd, egress).
7. Contingencies, egress, FARP: `joker`, `bingo`, `shotgun`, `depen`, `recovery`, `farp`. Lists `cont`
   (name, trig, signal, act), `trap` (cs, loc, resp).
8. Command and signal, risk, admin: `pace`, `kio`, `debrief`, `range`, `tr`, `admin`. Lists `auth`
   (what, cs, net), `comm`, `words` (word, meaning), `risk` (hazard, mit, lvl).

Grids in data rows are stored as full MGRS text (`11S MS 6000 6000`). Overlay points and lines store
lat/lon.

To add a field or list, add it to `BRIEF`; the Data page and exports pick it up. Never reuse an id.

## Word export and import

`client/src/io/docx.ts` writes the template as a two-column .docx (Data page: Export Word) and reads
it back (Import Word). Every fill spot is a content control tagged with its id: `f:<fieldId>` for a
field, `l:<listId>` for a list (a repeating section), `i:<itemId>` for one entry (blank = new entry),
`c:<colId>` for a cell. Import matches entries by id, adds new ones and removes entries missing from
the file, so the file is the whole brief data of the mission. Grids that do not parse are reported and
left unchanged.
