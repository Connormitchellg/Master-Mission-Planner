/* Planner data model. One document holds every master mission, its missions and their slides. */
import type { LatLon } from '../lib/mgrs';
import type { FireModes, FireLib } from '../analysis/firemodes';
import type { ThreatLib } from '../analysis/threats';

export type PointKind = 'T' | 'W' | 'IP' | 'HA' | 'BP' | 'OP' | 'LZ';
/** line: generic drawn line; route: flight route; pl: phase line. */
export type LineKind = 'line' | 'route' | 'pl';
export type ShapeKind = 'rect' | 'circle' | 'cross';
export type SlideType = 'oad' | 'elev' | 'los' | 'wez' | 'slap';
export type LineStyle = 'solid' | 'dashed' | 'dotted';

/** n: 'true' draws the OAD true-north-up; otherwise grid north is up. */
export interface Frame { c: LatLon; scale: number; w: number; h: number; n?: 'true' }

export interface OverlayPoint {
  id: string;
  /** Copied from the master mission when the mission was created. */
  fm?: boolean;
  kind: PointKind;
  num: string;
  name: string;
  lat: number;
  lon: number;
  /** ft MSL, or text while loading / after an error. */
  elev: number | string | null;
  /** Label offset, symbol units. */
  lx?: number;
  ly?: number;
  /** IP: true arrow heading (null = toward target), reference TRP id. */
  hdg?: number | null;
  ref?: string;
  /** HA/BP: size km, FAH text, banner edge, corner altitudes TL TR BL BR. */
  wk?: number;
  hk?: number;
  fah?: string;
  ban?: 'top' | 'bottom';
  a?: string[];
  /** ACM altitude block and effective time (HA/BP). */
  alt?: string;
  eff?: string;
  notes?: string;
}

export interface OverlayLine {
  id: string;
  /** Copied from the master mission when the mission was created. */
  fm?: boolean;
  /** Missing on lines saved before kinds existed: a generic line. */
  kind?: LineKind;
  style: LineStyle;
  name: string;
  pts: LatLon[];
  arrow: boolean;
  lpos: 'start' | 'mid' | 'end';
  box?: string;
  bx?: number;
  by?: number;
  /** Free-draw lines (kind line): stroke color, hex without #. Black when missing. */
  color?: string;
  /** Routes: waypoint ids in order; pts follows these points. */
  wp?: string[];
  /** Routes: type, altitude, airspeed. */
  rtype?: string;
  alt?: string;
  spd?: string;
}

/** Drawn shape: square/rectangle, circle or cross centered on a point. Sizes in km; rot degrees from grid up.
    Free-draw shapes and lines (kind line) are product-only: PowerPoint slides, never JMPS or ATAK exports. */
export interface OverlayShape {
  id: string;
  kind: ShapeKind;
  name: string;
  lat: number;
  lon: number;
  w: number;
  h: number;
  rot: number;
  style: LineStyle;
  /** Stroke color, hex without #. Black when missing. */
  color?: string;
}

/** Point in the shared local points library (all master missions). */
export interface LocalPoint {
  id: string;
  ident: string;
  name: string;
  type: 'Airfield' | 'Military airfield' | 'LZ' | 'FARP' | 'Other';
  lat: number;
  lon: number;
  elev: number | null;
  notes?: string;
}

/** Row of a brief data list. Values are text keyed by column id. */
export type DataRow = { id: string } & Record<string, string>;

export interface FiringPoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  tgt: string;
  color?: string;
  minagl: string;
  alt: string;
  /** Callout position. */
  bll?: LatLon;
}

export interface CoveragePoint {
  id: string;
  name: string;
  lat: number;
  lon: number;
  /** Height above ground, ft. */
  ht: number;
  sys?: string;
  /** Threat range, km. */
  rng?: number | string | null;
  /** Data page row (threats or JTACs) this point is. */
  ref?: string;
}

/** HA heat map on an OAD slide. Weights in the order comms, threat, sensor, terrain (0-10). */
export interface HaMap {
  on: boolean;
  /** Opacity, percent. */
  op: number;
  w: number[];
  /** Selected TRP ids. */
  trps: string[];
  cp: CoveragePoint[];
  th: CoveragePoint[];
  /** Sensor slant range, km. */
  rng: number;
  /** Aircraft altitude limits, ft AGL. */
  lo: number;
  hi: number;
}

export interface Band { alt: number; ref: 'AGL' | 'MSL'; col: string }

export interface Slide {
  id: string;
  type: SlideType;
  name: string;
  frame?: Frame;
  /** Analysis slides: the OAD slide they sit on. */
  base?: string | null;
  fps?: FiringPoint[];
  vp?: CoveragePoint[];
  bands?: Band[];
  /** Legend position. */
  lg?: LatLon;
  /** OAD slides: HA heat map. */
  hm?: HaMap;
  /** OAD slides: waypoints and routes shown (true) or hidden (false) by hand, by id. Others show when in the frame. */
  show?: Record<string, boolean>;
  /** SLAP slides. */
  slap?: SlapData;
}

/** SLAP slide inputs. Times are HHMM text; blank means automatic. */
export interface SlapData {
  loc: string;
  date: string;
  off: string;
  tos: [string, string];
  win: [string, string];
  start: string;
  body: 'auto' | 'sun' | 'moon' | 'both';
  /** Site summary rows highlighted or cleared by hand. */
  hl: Record<string, boolean>;
  notes: string;
  concl: string;
}

/** One entry of the brief deck. An entry can fill several pages. */
export interface DeckEntry {
  id: string;
  /** Template id. */
  t: string;
  /** Layout variant id. */
  v?: string;
  /** Product entries: one slide id, or every slide of the template's type. */
  src?: string;
}

export interface DataBlock { oca: string; zoom: string; cntr: string; bingo: string; ver: string }

/** Fields every master mission and mission carries. Inherited block fields are null when a mission uses the master's. */
export interface Scope {
  id: string;
  name?: string;
  comm: string[][] | null;
  stack: string[][] | null;
  tpl: string | null;
  data: DataBlock | null;
  points: OverlayPoint[];
  lines: OverlayLine[];
  shapes?: OverlayShape[];
  /** Brief data fields keyed by field id (data/brief.ts). */
  brief?: Record<string, string>;
  /** Brief data lists keyed by list id. */
  rows?: Record<string, DataRow[]>;
  els: Record<string, [number, number]>;
  vis: Record<string, boolean>;
  pw: number;
  pt: number;
  cint: number;
  cidx: number;
  mvOver: boolean;
  mvVal: string;
  bscale?: number;
  sscale?: number;
  obase: string;
  tone?: Record<string, { bri: number; con: number }>;
  slides: Slide[];
  slide: string | null;
  /** Brief deck: slide templates in briefing order (PowerPoint page). */
  deck?: DeckEntry[];
  /** Legacy single frame (before every OAD became its own slide). */
  frame?: Frame | null;
  [k: string]: unknown;
}

export interface Master extends Scope { missions: Scope[] }

export interface ViewState {
  center?: LatLon;
  zoom?: number;
  snap?: boolean;
  /** OAD frame ground size, meters. */
  fgw?: number;
  fgh?: number;
  /** Legacy frame: page inches at a chart scale. */
  scale?: number;
  fw?: number;
  fh?: number;
  fcen?: LatLon | null;
  vbase?: string;
  isrc?: string;
  gkey?: string;
  sua?: boolean;
  map?: unknown;
}

export interface PlannerDoc {
  masters: Master[];
  /** Current master id. */
  cm: string;
  /** Current mission id, or 'master'. */
  cur: string;
  view?: ViewState | null;
  mig5?: number;
  /** Sample info-block values cleared. */
  mig6?: number;
  /** Fire mode tables for the elevation analysis; null mode = generic. */
  fire?: FireModes | null;
  /** Fire mode presets; replaces fire. */
  fireLib?: FireLib | null;
  /** Threat library presets. */
  threatLib?: ThreatLib | null;
  /** Local points library shared by every master mission. */
  local?: LocalPoint[];
  /** Local points seeded. */
  mig7?: number;
  /** Missions own every info block (no live master values); master-copied items tagged. */
  mig8?: number;
  /** Routes built from waypoints. */
  mig9?: number;
  /** Generic stack and TPL filled into blank blocks. */
  mig10?: number;
}
