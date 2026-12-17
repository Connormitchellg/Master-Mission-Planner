/* Default content for a new master mission and the working-state keys. */

/** Generic altitude stack and TPL: filler content new master missions start with. */
export const GEN_STACK = [['24-28K', 'UAS'], ['23K', 'FW OUT'], ['22K', 'FW IN'], ['10-21K', 'FW CAS/DAS'], ["6000' MSL", 'COORD LVL'], ['SFC-6K MSL', 'RW']];
export const GEN_TPL = 'TPL\n1) IDF\n2) ARMOR\n3) MECH\n4) SAM/ADA*\n5) TECH & PERS';
export const isGenStack = (v: unknown): boolean => JSON.stringify(v) === JSON.stringify(GEN_STACK);

export const DEF = {
  center: [33.16, -114.97] as [number, number], zoom: 13, snap: true, vbase: 'clarity', isrc: 'clarity', gkey: '', obase: 'topo',
  frame: null, points: [], lines: [], shapes: [], brief: {}, rows: {}, els: {}, vis: {}, pw: 6, pt: 8,
  comm: Array.from({ length: 4 }, () => ['', '', '', '', '']),
  stack: GEN_STACK.map(r => [...r]),
  tpl: GEN_TPL,
  data: { oca: '', zoom: '', cntr: "50'", bingo: '', ver: '' }, cint: 50, cidx: 5, mvOver: false, mvVal: '',
} as Record<string, any>;

/** Keys stored per master mission / mission. */
export const MK = ['comm', 'stack', 'tpl', 'data', 'points', 'lines', 'shapes', 'brief', 'rows', 'els', 'vis', 'pw', 'pt', 'cint', 'cidx', 'mvOver', 'mvVal', 'bscale', 'sscale', 'obase', 'tone', 'slides', 'slide', 'deck'];
/** Info blocks that earlier versions let a mission take live from its master mission (null = master's). */
export const INH = ['comm', 'stack', 'tpl', 'data'];
/** Map-view keys stored once for the whole document. */
export const VK = ['center', 'zoom', 'snap', 'fgw', 'fgh', 'fcen', 'vbase', 'isrc', 'gkey', 'sua', 'map', 'ml'];

export const DEFAULT_MASTER_NAME = 'Generic Road to War';
