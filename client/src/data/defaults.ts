/* Default content for a new master mission and the working-state keys. */

export const DEF = {
  center: [33.16, -114.97] as [number, number], zoom: 13, scale: 50000, snap: true, fw: 10, fh: 7.5, vbase: 'clarity', isrc: 'clarity', gkey: '', obase: 'topo',
  frame: null, points: [], lines: [], els: {}, vis: {}, pw: 6, pt: 8,
  comm: [['A3*', 'DASC / TAC(A)', 'BLACKLIST / SCARFACE 74', 'F914', 'BOLT'], ['A4*', 'TAD PRI', 'SEMINOLE 21', 'F919', 'CARBON'],
    ['26*', 'TAD ALT', 'SEMINOLE 21', '253.25', 'BRASS'], ['A1*', 'INTFLT', 'VIPER 91', 'A01.225', 'NICKEL']],
  stack: [['24-28K', 'UAS'], ['23K', 'FW OUT'], ['22K', 'FW IN'], ['10-21K', 'FW CAS/DAS'], ["6000' MSL", 'COORD LVL'], ['SFC-6K MSL', 'RW']],
  tpl: 'TPL\n1) IDF\n2) ARMOR\n3) MECH\n4) SAM/ADA*\n5) TECH & PERS',
  data: { oca: '', zoom: '', cntr: "50'", bingo: '', ver: 'v1.0' }, cint: 50, cidx: 5, mvOver: false, mvVal: '',
} as Record<string, any>;

/** Keys stored per master mission / mission. */
export const MK = ['comm', 'stack', 'tpl', 'data', 'points', 'lines', 'els', 'vis', 'pw', 'pt', 'cint', 'cidx', 'mvOver', 'mvVal', 'bscale', 'sscale', 'obase', 'tone', 'slides', 'slide'];
/** Info blocks a mission inherits from its master mission until made mission-specific. */
export const INH = ['comm', 'stack', 'tpl', 'data'];
/** Map-view keys stored once for the whole document. */
export const VK = ['center', 'zoom', 'scale', 'snap', 'fw', 'fh', 'fcen', 'vbase', 'isrc', 'gkey', 'sua', 'map'];

export const DEFAULT_MASTER_NAME = 'Generic Road to War';
