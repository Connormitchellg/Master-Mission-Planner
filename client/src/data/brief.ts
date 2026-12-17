/* Brief data template: OAS/CAS mission brief laid out in the order of the Tactical Mission Briefing
   Guide (New Air NTTP Appendix A, Table A-1) with the CAS/FAC(A) addendum items folded in.

   Every fill spot is a typed field or a list with typed columns, and each one points at exactly one
   place in the mission data. Lists that the OAD already draws (targets, waypoints, ACMs, routes,
   phase lines, comm card, altitude stack) read and write those same records, so the Data page, the
   map, the OAD and every product stay in step. Everything else lives in scope.brief (fields) and
   scope.rows (lists). Pure data and accessors: no DOM. See docs/data-model.md. */
import type { DataRow, LineKind, OverlayLine, OverlayPoint, PointKind, Scope } from './types';
import { gridOf, mgrsStr, parseLoc, parseLocNear, type LatLon } from '../lib/mgrs';
import { parseWindows, fmtWindow } from '../analysis/flow';
import { routeText, routePointAt, newWaypoint, syncRoutes } from './routes';

export type FieldType = 'text' | 'area' | 'time' | 'date' | 'num' | 'grid' | 'grids' | 'enum' | 'windows';

export interface FieldDef {
  id: string;
  label: string;
  type: FieldType;
  opts?: string[];
  /** Stored somewhere other than scope.brief[id]: a path into the scope. */
  path?: string[];
}

export interface ColDef {
  id: string; label: string; type: FieldType; opts?: string[];
  /** Value an empty cell reads as. */
  def?: string;
  /** Names offered while typing: routes and IPs, or ACMs. */
  ref?: 'route' | 'acm';
}

/** Where a list's items live. */
export type ListSrc =
  | { k: 'rows' }
  | { k: 'points'; kinds: PointKind[] }
  | { k: 'lines'; kind: LineKind }
  | { k: 'grid'; key: 'comm' | 'stack' };

export interface ListDef {
  id: string;
  label: string;
  /** Singular item name for the add button. */
  item: string;
  cols: ColDef[];
  src: ListSrc;
  /** Edited as cards, grouped by this column's options (Data page). */
  cards?: { group: string };
}

export interface SectionDef { id: string; title: string; items: Array<FieldDef | ListDef> }

export const isList = (x: FieldDef | ListDef): x is ListDef => (x as ListDef).cols !== undefined;

const T = (id: string, label: string): FieldDef => ({ id, label, type: 'text' });
const A = (id: string, label: string): FieldDef => ({ id, label, type: 'area' });
const TM = (id: string, label: string): FieldDef => ({ id, label, type: 'time' });
const C = (id: string, label: string, type: FieldType = 'text', opts?: string[]): ColDef => ({ id, label, type, ...(opts ? { opts } : {}) });
const R = (id: string, label: string, item: string, cols: ColDef[]): ListDef => ({ id, label, item, cols, src: { k: 'rows' } });

export const ASSET_CATS = ['Tasked', 'Contingency'];
export const ASSET_STATUS = ['Notional', 'Actual'];

export const THREAT_TYPES = ['SAM', 'AAA', 'MANPADS', 'Air', 'IDF', 'Ground', 'EW', 'Other'];
export const ACM_TYPES: PointKind[] = ['HA', 'BP'];
export const POINT_TYPES: PointKind[] = ['W', 'IP', 'OP', 'LZ'];

/** Columns shared by the point lists. grid/elev are computed from and written to lat/lon/elev. */
const PT_COLS = [C('num', 'No.'), C('name', 'Name'), C('grid', 'Grid', 'grid'), C('elev', 'Elev ft', 'num')];

export const BRIEF: SectionDef[] = [
  {
    id: 'sit', title: '1. Introduction and situation', items: [
      T('event', 'Event'), T('msn', 'Mission no.'), { id: 'date', label: 'Date', type: 'date' }, TM('hack', 'Brief time'),
      T('jtar', 'JTAR / ASR'), T('flight', 'Flight call sign'), T('frole', 'Flight role'),
      A('tasking', 'Tasked mission'), A('general', 'General situation'),
      R('timeline', 'Timeline', 'event', [C('event', 'Event'), C('time', 'Time', 'time'), C('loc', 'Location'), C('btn', 'Button')]),
      R('aircraft', 'Aircraft and ordnance', 'aircraft', [C('cs', 'C/S'), C('type', 'Type'), C('buno', 'BUNO'), C('spot', 'Spot'), C('crew', 'Crew'), C('load', 'Ordnance'), C('fuel', 'Fuel'), C('laser', 'LASER code'), C('vdl', 'VDL code')]),
      A('acstat', 'Aircraft status, OFP/MDF'),
      R('wx', 'Weather', 'forecast', [C('when', 'Window'), C('where', 'Location'), C('ceil', 'Ceiling'), C('vis', 'Vis'), C('wind', 'Winds'), C('temp', 'Temp'), C('alt', 'Altimeter')]),
      A('illum', 'Sun, moon and illumination'),
      T('iff', 'IFF codes'), T('crypto', 'Time and crypto changes'), T('emcon', 'EMCON'),
    ],
  },
  {
    id: 'enemy', title: '2. Enemy situation', items: [
      R('enemy', 'Enemy forces (SALUTE)', 'enemy unit', [C('size', 'Size'), C('act', 'Activity'), C('grid', 'Location', 'grid'), C('unit', 'Unit'), C('time', 'Time'), C('equip', 'Equipment')]),
      R('threats', 'Threat systems', 'threat', [C('sys', 'System'), C('type', 'Type', 'enum', THREAT_TYPES), C('grid', 'Location', 'grid'), C('rng', 'Range km', 'num'), C('cap', 'Capabilities'), C('cm', 'Countermeasures'), C('lvl', 'Threat level', 'enum', ['L', 'M', 'H'])]),
      A('pid', 'Enemy and friendly ID, PID criteria'), A('coa', 'Enemy COA (ML / MD)'), A('ccir', 'CCIRs, NAIs'),
      A('thconc', 'Threat assessment and conclusions'),
      T('safe', 'SAFE / DAR'), T('sarneg', 'SARNEG'), T('sarfreq', 'SAR frequencies'), T('csarwords', 'CSAR code words'),
    ],
  },
  {
    id: 'friendly', title: '3. Friendly situation', items: [
      A('higher', "Higher's mission"), A('intent', "Commander's intent"),
      R('phases', 'Scheme of maneuver', 'phase', [C('name', 'Phase'), C('desc', 'Description'), C('trig', 'Trigger'), C('start', 'Start', 'time'), C('end', 'End', 'time')]),
      {
        id: 'assets', label: 'Air assets', item: 'asset', src: { k: 'rows' }, cards: { group: 'cat' }, cols: [
          { ...C('cat', 'Category', 'enum', ASSET_CATS), def: 'Tasked' }, C('cs', 'C/S'), C('num', 'No.'), C('type', 'Type'), C('role', 'Role'),
          { ...C('status', 'Status', 'enum', ASSET_STATUS), def: 'Notional' }, C('play', 'Playtime'), C('freq', 'Freq'),
          C('ord', 'Ordnance'), C('tos', 'Windows', 'windows'), { ...C('route', 'Route / IP'), ref: 'route' }, { ...C('ha', 'HA / BP'), ref: 'acm' }, C('altb', 'Alt block'),
          C('alert', 'Alert'), C('loc', 'Location'), C('cap', 'Capabilities'),
        ],
      },
      R('jtacs', 'JTACs and key players', 'player', [C('role', 'Role'), C('cs', 'C/S'), C('net', 'Net'), C('color', 'Color'), C('grid', 'Location', 'grid')]),
      R('idf', 'IDF assets', 'IDF asset', [C('cs', 'C/S'), C('type', 'Type'), C('freq', 'Freq'), C('grid', 'Location', 'grid'), C('maxord', 'Max ord'), C('pdf', 'PDF'), C('resp', 'Response')]),
      R('fscm', 'FSCMs', 'FSCM', [C('name', 'Name'), C('type', 'Type', 'enum', ['RFA', 'NFA', 'FFA', 'ROZ', 'CFL', 'FSCL', 'RFL', 'Boundary', 'Other']), C('agency', 'Agency'), C('eff', 'Effective'), C('desc', 'Description')]),
      { id: 'pl', label: 'Phase lines and boundaries', item: 'phase line', cols: [C('name', 'Name'), C('grids', 'Grids', 'grids')], src: { k: 'lines', kind: 'pl' } },
      R('efst', 'EFSTs', 'EFST', [C('name', 'Name'), C('task', 'Task'), C('purpose', 'Purpose'), C('method', 'Method'), C('effect', 'Effect'), C('ord', 'Ord req')]),
      A('fires', 'Intent for fires, priority targets'), T('marks', 'Marking capability'), T('fmark', 'Friendly marking'),
      A('gonogo', 'Go / no-go, minimum boots on deck'), A('roe', 'ROE'),
    ],
  },
  {
    id: 'mission', title: '4. Mission', items: [
      A('statement', 'Mission statement'),
      R('tasks', 'Tasks', 'task', [C('task', 'Task'), C('type', 'Type', 'enum', ['Specified', 'Implied', 'Essential'])]),
      TM('tos0', 'TOS start'), TM('tos1', 'TOS end'), TM('tot', 'TOT / L-hour'), T('maxsup', 'Max supportability'),
      T('weight', 'Weight and power'), T('prec', 'Mission precedence'), A('bpt', 'Follow-on and BPT missions'),
      R('nogo', 'Flight go / no-go criteria', 'criterion', [C('item', 'Item'), C('crit', 'Criteria')]),
      R('minwx', 'Minimum weather', 'phase', [C('phase', 'Phase'), C('ceil', 'Ceiling'), C('vis', 'Vis')]),
      A('endstate', 'End state and success criteria'),
    ],
  },
  {
    id: 'ingress', title: '5. Execution: prelaunch through ingress', items: [
      TM('man', 'Man up'), TM('start', 'Start'), TM('checkin', 'Check-in'), TM('takeoff', 'Takeoff'), TM('ddt', 'Drop dead time'),
      A('bump', 'Bump plan, delays, straggle'), T('arm', 'Arming / de-arming'), T('form', 'Formation'), T('light', 'Lighting'), T('fence', 'FENCE check'),
      A('imc', 'IMC departure'),
      { id: 'routes', label: 'Routes', item: 'route', cols: [C('name', 'Name'), C('rtype', 'Type', 'enum', ['Ingress', 'Egress', 'Alternate', 'Other']), C('alt', 'Altitude'), C('spd', 'Airspeed'), C('grids', 'Waypoints', 'grids')], src: { k: 'lines', kind: 'route' } },
      { id: 'points', label: 'Waypoints, IPs, OPs, LZs', item: 'point', cols: [C('kind', 'Type', 'enum', POINT_TYPES), ...PT_COLS], src: { k: 'points', kinds: POINT_TYPES } },
      A('hazards', 'Route hazards'), T('wpncond', 'Weapons condition, ASE'), A('wpnchk', 'Weapons checks'),
      T('goggle', 'Goggle / degoggle'), T('power', 'Power checks, critical fuel'), A('evasive', 'Evasive actions, rendezvous, downed aircraft'),
      A('iimc', 'Emergencies, IIMC, lost comm'), { id: 'msa', label: 'MSA ft', type: 'num' }, T('chatter', 'Chattermark'),
    ],
  },
  {
    id: 'oa', title: '6. Execution: objective area and CAS', items: [
      A('terrain', 'Orientation and terrain'), A('oawx', 'Objective area weather'), A('oalight', 'Solar / lunar effects'),
      { id: 'targets', label: 'Targets and TRPs', item: 'target', cols: PT_COLS, src: { k: 'points', kinds: ['T'] } },
      { id: 'acms', label: 'ACMs', item: 'ACM', cols: [C('kind', 'Type', 'enum', ACM_TYPES), C('num', 'No.'), C('name', 'Name'), C('grid', 'Center', 'grid'), C('size', 'Size km'), C('fah', 'FAH'), C('alt', 'Altitude'), C('eff', 'Effective')], src: { k: 'points', kinds: ACM_TYPES } },
      { id: 'stack', label: 'Altitude stack', item: 'altitude', cols: [C('0', 'Altitude'), C('1', 'Owner')], src: { k: 'grid', key: 'stack' } },
      { id: 'tpl', label: 'TPL', type: 'area', path: ['tpl'] }, { id: 'oca', label: 'OCA ft', type: 'text', path: ['data', 'oca'] },
      A('los', 'Line of sight conclusions'), A('wez', 'Threat rings, sanctuary'), A('dri', 'Sensor, NVG, EOTDA, DRI'),
      A('sensor', 'Sensor and LASER plan'), A('holding', 'Holding plan'), A('pgm', 'PGM game plan'), A('unguided', 'Unguided ordnance plan'),
      A('illumplan', 'Battlefield illumination'), T('expend', 'Expendables, countermeasure bingo'), A('suparms', 'Supporting arms integration, responsibilities'),
      R('nine', 'Preplanned 9-lines', '9-line', [C('tgt', 'Target'), C('ip', 'IP / BP'), C('hdg', 'Heading'), C('dist', 'Distance'), C('elev', 'Elevation'), C('desc', 'Description'), C('grid', 'Location', 'grid'), C('mark', 'Mark'), C('frnd', 'Friendlies'), C('egress', 'Egress')]),
      T('casci', 'CAS check-in'),
    ],
  },
  {
    id: 'egress', title: '7. Contingencies, egress, FARP', items: [
      R('cont', 'Contingencies', 'contingency', [C('name', 'Contingency'), C('trig', 'Trigger'), C('signal', 'Signal'), C('act', 'Actions')]),
      R('trap', 'TRAP / CSAR assets', 'asset', [C('cs', 'C/S'), C('loc', 'Location'), C('resp', 'Response time')]),
      T('joker', 'Joker lb'), { id: 'bingo', label: 'Bingo lb', type: 'text', path: ['data', 'bingo'] }, T('shotgun', 'Shotgun'),
      A('depen', 'Last enemy contact, holster checks, return to force'), A('recovery', 'Recoveries, minimums, diverts'), A('farp', 'FARP / ADGR'),
    ],
  },
  {
    id: 'c2', title: '8. Command and signal, risk, admin', items: [
      R('auth', 'Authorities', 'authority', [C('what', 'Authority'), C('cs', 'C/S'), C('net', 'Net')]),
      { id: 'comm', label: 'Comm plan', item: 'button', cols: [C('0', 'BTN'), C('1', 'Agency'), C('2', 'C/S'), C('3', 'Freq'), C('4', 'Color')], src: { k: 'grid', key: 'comm' } },
      A('pace', 'TAD PACE plan'),
      R('words', 'Code words', 'code word', [C('word', 'Word'), C('meaning', 'Meaning')]),
      R('risk', 'Risk', 'hazard', [C('hazard', 'Hazard'), C('mit', 'Mitigation'), C('lvl', 'Level', 'enum', ['L', 'M', 'H', 'EH'])]),
      A('kio', 'Terminate / knock-it-off criteria'), T('debrief', 'Debrief time and place'), T('range', 'Range times and rules'),
      A('tr', 'Training objectives, T&R codes'), A('admin', 'Admin'),
    ],
  },
];

/** Every list and field by id. Ids are unique across the template. */
export const LISTS: Record<string, ListDef> = {};
export const FIELDS: Record<string, FieldDef> = {};
for (const s of BRIEF) for (const it of s.items) { if (isList(it)) LISTS[it.id] = it; else FIELDS[it.id] = it; }

/* ---------------- fields ---------------- */

export function getField(sc: Scope, f: FieldDef): string {
  if (f.path) { let o: any = sc; for (const k of f.path) o = o == null ? o : o[k]; return o == null ? '' : String(o); }
  return (sc.brief && sc.brief[f.id]) || '';
}

export function setField(sc: Scope, f: FieldDef, v: string): void {
  if (f.path) {
    let o: any = sc;
    for (const k of f.path.slice(0, -1)) { if (o[k] == null) o[k] = {}; o = o[k]; }
    o[f.path[f.path.length - 1]] = v;
    return;
  }
  if (!sc.brief) sc.brief = {};
  if (v === '') delete sc.brief[f.id]; else sc.brief[f.id] = v;
}

/* ---------------- lists ---------------- */

/** List item: a data row, an overlay point or line, or a row of the comm card / altitude stack. */
export type Item = DataRow | OverlayPoint | OverlayLine | string[];

const numOf = (p: { num: string }): number => +String(p.num).replace(/\D/g, '') || 0;

export function listItems(sc: Scope, L: ListDef): Item[] {
  const s = L.src;
  if (s.k === 'rows') return (sc.rows && sc.rows[L.id]) || [];
  if (s.k === 'points') return (sc.points || []).filter(p => s.kinds.includes(p.kind)).sort((a, b) => s.kinds.indexOf(a.kind) - s.kinds.indexOf(b.kind) || numOf(a) - numOf(b));
  if (s.k === 'lines') return (sc.lines || []).filter(l => (l.kind || 'line') === s.kind);
  return (sc[s.key] as string[][] | null) || [];
}

const placed = (p: { lat: number; lon: number }): boolean => Number.isFinite(p.lat) && Number.isFinite(p.lon);

/** Text shown for one cell. sc: the scope, for route waypoints. */
export function getCell(L: ListDef, it: Item, c: ColDef, sc?: Scope): string {
  const s = L.src;
  if (s.k === 'grid') return (it as string[])[+c.id] ?? '';
  if (s.k === 'rows') return (it as DataRow)[c.id] || c.def || '';
  if (s.k === 'points') {
    const p = it as OverlayPoint;
    if (c.id === 'grid') return placed(p) ? gridOf(p.lat, p.lon) : '';
    if (c.id === 'elev') return typeof p.elev === 'number' ? String(p.elev) : '';
    if (c.id === 'size') return p.wk ? `${+(+p.wk).toFixed(2)} x ${+(+(p.hk ?? p.wk)).toFixed(2)}` : '';
    const v = (p as any)[c.id];
    return v == null ? '' : String(v);
  }
  const l = it as OverlayLine;
  if (c.id === 'grids') return l.wp && sc ? routeText(l, sc.points || []) : l.pts.map(q => gridOf(q[0], q[1])).join('\n');
  const v = (l as any)[c.id];
  return v == null ? '' : String(v);
}

/** Parses a grid near a reference point, or as a full grid. */
export function readGrid(v: string, near: LatLon | null): LatLon | null {
  const t = v.trim();
  if (!t) return null;
  return parseLoc(t) || (near ? parseLocNear(t, near) : null);
}

export interface SetResult { ok: boolean; moved?: boolean; err?: string; /** Waypoints created. */ made?: OverlayPoint[] }

/** Writes one cell. Grids that do not parse are refused. moved: a point's position changed. */
export function setCell(L: ListDef, it: Item, c: ColDef, v: string, near: LatLon | null, sc?: Scope, newId?: () => string): SetResult {
  const s = L.src;
  if (s.k === 'grid') { (it as string[])[+c.id] = v; return { ok: true }; }
  if (s.k === 'rows') {
    let t = v;
    if (c.type === 'grid' && v.trim()) { const r = readGrid(v, near); if (r) t = mgrsStr(r[0], r[1], 8); }
    if (c.type === 'windows' && v.trim()) {
      const w = parseWindows(v);
      if (w.bad.length) return { ok: false, err: 'Invalid window: ' + w.bad[0] };
      t = w.wins.map(fmtWindow).join('\n');
    }
    if (t === '') delete (it as DataRow)[c.id]; else (it as DataRow)[c.id] = t;
    return { ok: true };
  }
  if (s.k === 'points') {
    const p = it as any as OverlayPoint;
    if (c.id === 'grid') {
      if (!v.trim()) { p.lat = NaN; p.lon = NaN; return { ok: true, moved: true }; }
      const r = readGrid(v, near);
      if (!r) return { ok: false, err: 'Invalid grid.' };
      p.lat = r[0]; p.lon = r[1];
      return { ok: true, moved: true };
    }
    if (c.id === 'elev') { const n = parseFloat(v); p.elev = isNaN(n) ? (v.trim() ? v : null) : Math.round(n); return { ok: true }; }
    if (c.id === 'size') {
      const m = v.match(/[\d.]+/g);
      if (!m) return { ok: false, err: 'Invalid size.' };
      const w = parseFloat(m[0]), h = m[1] ? parseFloat(m[1]) : w;
      if (!(w > 0 && h > 0)) return { ok: false, err: 'Invalid size.' };
      p.wk = w; p.hk = h;
      return { ok: true };
    }
    if (c.id === 'kind') {
      const t = v.trim().toUpperCase(), k = c.opts!.find(o => o === t || POINT_NAMES[o] === t);
      if (!k) return { ok: false, err: 'Invalid type: ' + v };
      v = k;
      const dflt = p.name === POINT_NAMES[p.kind] + ' ' + numOf(p);
      setKind(p, v as PointKind);
      if (dflt) p.name = POINT_NAMES[p.kind] + ' ' + numOf(p);
      return { ok: true };
    }
    if (c.id === 'name' || c.id === 'num') { (p as any)[c.id] = v.toUpperCase(); return { ok: true }; }
    (p as any)[c.id] = v;
    return { ok: true };
  }
  const l = it as OverlayLine;
  if (c.id === 'grids' && l.kind === 'route' && sc && newId) {
    /* each line names a point (number or name) or gives a grid for a new waypoint */
    const pts = sc.points || (sc.points = []), ids: string[] = [], made: OverlayPoint[] = [];
    for (const t of v.split(/[\n;]+/).map(x => x.trim()).filter(Boolean)) {
      const u = t.toUpperCase().replace(/\s+/g, ' '), w0 = u.split(' ')[0];
      const p = pts.find(q => q.num.toUpperCase() === w0 && (u === w0 || u === `${q.num} ${q.name}`.toUpperCase().replace(/\s+/g, ' ')))
        || pts.find(q => q.name.toUpperCase().replace(/\s+/g, ' ') === u);
      if (p) { ids.push(p.id); continue; }
      const r = readGrid(t, near);
      if (!r) { for (const m of made) pts.splice(pts.indexOf(m), 1); return { ok: false, err: 'Invalid waypoint: ' + t }; }
      const q = routePointAt(pts, r) || newWaypoint(pts, r, newId());
      if (ids[ids.length - 1] !== q.id) ids.push(q.id);
      if (!made.includes(q) && q.elev === null) made.push(q);
    }
    l.wp = ids;
    syncRoutes(pts, [l]);
    return { ok: true, moved: true, made };
  }
  if (c.id === 'grids') {
    const out: LatLon[] = [];
    for (const t of v.split(/[\n;]+/).map(x => x.trim()).filter(Boolean)) {
      const r = readGrid(t, near);
      if (!r) return { ok: false, err: 'Invalid grid: ' + t };
      out.push(r);
    }
    l.pts = out;
    return { ok: true, moved: true };
  }
  if (c.id === 'name') { l.name = v.toUpperCase(); return { ok: true }; }
  (l as any)[c.id] = v;
  return { ok: true };
}

/** Changes a point's type and adds the fields that type needs. */
export function setKind(p: OverlayPoint, k: PointKind): void {
  p.kind = k;
  if ((k === 'HA' || k === 'BP') && !p.wk) { p.wk = 1.6; p.hk = 1.3; p.fah = p.fah || ''; p.ban = p.ban || 'top'; p.a = p.a || ['', '', '', '']; }
  if (k === 'IP' && p.hdg === undefined) { p.hdg = null; p.ref = ''; }
}

/** Next point number in a series: TRPs T60.., everything in the WPT table W30... */
export function nextPointNum(points: OverlayPoint[], kind: PointKind): string {
  const isT = kind === 'T', ser = (q: OverlayPoint) => (q.kind === 'T') === isT, l = points.filter(ser);
  return (isT ? 'T' : 'W') + (l.length ? Math.max(...l.map(numOf)) + 1 : (isT ? 60 : 30));
}

export const POINT_NAMES: Record<string, string> = { T: 'TRP', W: 'WPT', IP: 'IP', HA: 'HA', BP: 'BP', OP: 'OP', LZ: 'LZ' };

/** Adds an empty item to a list and returns it. Points start unplaced until a grid is entered or they are placed on an OAD. */
export function addItem(sc: Scope, L: ListDef, id: string): Item {
  const s = L.src;
  if (s.k === 'rows') {
    if (!sc.rows) sc.rows = {};
    const r = { id } as DataRow;
    (sc.rows[L.id] || (sc.rows[L.id] = [])).push(r);
    return r;
  }
  if (s.k === 'grid') { const r = L.cols.map(() => ''); (sc[s.key] as string[][]).push(r); return r; }
  if (s.k === 'points') {
    const k = s.kinds[0], num = nextPointNum(sc.points, k);
    const p: OverlayPoint = { id, kind: k, num, name: POINT_NAMES[k] + ' ' + numOf({ num }), lat: NaN, lon: NaN, elev: null };
    setKind(p, k);
    sc.points.push(p);
    return p;
  }
  const l: OverlayLine = { id, kind: s.kind, style: s.kind === 'route' ? 'dashed' : 'solid', name: '', pts: [], arrow: s.kind === 'route', lpos: 'start' };
  if (s.kind === 'route') l.rtype = 'Ingress';
  sc.lines.push(l);
  return l;
}

export function removeItem(sc: Scope, L: ListDef, it: Item): void {
  const s = L.src;
  if (s.k === 'rows') { const a = sc.rows?.[L.id]; if (a) a.splice(a.indexOf(it as DataRow), 1); return; }
  if (s.k === 'grid') { const a = sc[s.key] as string[][]; a.splice(a.indexOf(it as string[]), 1); return; }
  if (s.k === 'points') { sc.points = sc.points.filter(p => p !== it); return; }
  sc.lines = sc.lines.filter(l => l !== it);
}

/** Item id: data rows, points and lines carry one; comm/stack rows use their index. */
export function itemId(sc: Scope, L: ListDef, it: Item): string {
  if (Array.isArray(it)) return L.id + ':' + listItems(sc, L).indexOf(it);
  return (it as { id: string }).id;
}
