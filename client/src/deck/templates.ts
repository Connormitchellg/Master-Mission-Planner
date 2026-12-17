/* Brief slide templates. Each template lays its slides out from the mission data as plain shapes
   (page pixels, 1000 x 750 = 10 x 7.5 in), so the PowerPoint page preview and the exported file are drawn
   from the same layout. Lists paginate; card layouts put 1, 2 or 4 items on a page. No DOM. */
import type { DeckEntry, Scope, Slide, SlideType } from '../data/types';
import type { Node, Para, Run, Cell, PageCapture } from '../export/ir';
import { FIELDS, LISTS, getField, listItems, getCell, type ListDef } from '../data/brief';
import { alertText, flowAssets, flowPages, ownFlight } from './flow';
import { tosOf } from '../analysis/flow';

export const PW = 1000, PH = 750;
const PT = 1 / 0.72;
const X0 = 50, XW = 900, Y0 = 122, YMAX = 715;

export interface Ctx {
  sc: Scope;
  /** Mission and master mission names. */
  mission: string;
  master: string;
  slides: Slide[];
  caps: Map<string, PageCapture>;
}

/** ph: stands in for a product slide that is missing; not exported. */
export interface Page { nodes: Node[]; ph?: boolean }

export interface Variant { id: string; label: string }

export interface Template {
  id: string;
  name: string;
  group: 'Intro' | 'Enemy' | 'Friendly' | 'Execution' | 'Objective area' | 'Products' | 'Close';
  variants?: Variant[];
  /** Product templates show slides of this type from the mission. */
  product?: SlideType;
  pages(c: Ctx, e: DeckEntry): Page[];
}

/* ---------------- drawing helpers ---------------- */

const run = (text: string, size: number, o: Partial<Run> = {}): Run => ({ text, color: '000000', size: size * PT, bold: false, italic: false, font: 'Arial', ...o });
const para = (runs: Run[], o: Partial<Para> = {}): Para => ({ runs, align: 'left', ...o });

function titleNodes(t: string): Node[] {
  return [
    { k: 'box', x: 40, y: 14, w: 920, h: 70, rot: 0, name: 'Title', text: { paras: [para([run(t, 26, { bold: true })], { align: 'center' })], valign: 'middle', inset: [0, 0, 0, 0], wrap: true } },
    { k: 'box', x: 0, y: 92, w: PW, h: 14, rot: 0, fill: { color: '000000', transparency: 0 }, name: 'Title bar' },
  ];
}

/** Lines a text takes at a width, Arial, rough. */
export function textLines(t: string, widthPx: number, sizePt: number, bold = false): number {
  const cw = sizePt * PT * (bold ? 0.6 : 0.54), per = Math.max(1, Math.floor(widthPx / cw));
  return String(t || '').split('\n').reduce((n, l) => n + Math.max(1, Math.ceil(l.length / per)), 0);
}

const black = { color: '000000', width: 1.1, dash: 'solid' as const, transparency: 0 };
const HL = 'FFFF00';

/** A labeled text block: bold underlined label, then the text as bullet lines. Empty text leaves the label alone. */
interface Block { label: string; text: string; field?: string; draft?: string }

function blockParas(b: Block, size: number): { paras: Para[]; hl: boolean } {
  const own = b.text.trim(), txt = own || (b.draft || '').trim(), hl = !own && !!txt && !!b.draft;
  const paras: Para[] = [];
  if (b.label) paras.push(para([run(b.label, size, { bold: true, underline: true })], { after: 4 }));
  for (const l of txt.split('\n').map(x => x.trim()).filter(Boolean)) paras.push(para([run(l.replace(/^[-•]\s*/, ''), size, hl ? { highlight: HL } : {})], { bullet: true, after: 2 }));
  return { paras, hl };
}

function blockHeight(b: Block, size: number, w: number): number {
  const t = (b.text.trim() || b.draft || '').trim();
  const h = (b.label ? size * PT * 1.25 + 4 : 0) + (t ? textLines(t, w - 30, size) * size * PT * 1.2 + 6 : 0) + 12;
  return b.draft !== undefined ? Math.max(h, 90) : h;
}

/** Text blocks over as many pages as they need. Blocks tied to a field are editable on the page. */
function blockPages(title: string, blocks: Block[], size = 14, top: Node[] = [], y0 = Y0): Page[] {
  const pages: Page[] = [];
  let nodes: Node[] = [...titleNodes(title), ...top], y = y0;
  for (const b of blocks) {
    const h = Math.min(blockHeight(b, size, XW), YMAX - Y0);
    if (y + h > YMAX && y > y0) { pages.push({ nodes }); nodes = [...titleNodes(title)]; y = Y0; }
    const { paras } = blockParas(b, size);
    nodes.push({ k: 'box', x: X0, y, w: XW, h, rot: 0, name: b.label || title, edit: b.draft !== undefined ? b.field : undefined, text: { paras, valign: 'top', inset: [0, 0, 0, 0], wrap: true } });
    y += h;
  }
  pages.push({ nodes });
  return pages;
}

interface Col { id: string; label: string; w: number; get?: (it: any) => string }

/** List as a table, repeated header, as many pages as it needs. */
function tablePages(title: string, L: ListDef, cols: Col[], sc: Scope, opt: { size?: number; after?: Block; before?: Block; y0?: number } = {}): Page[] {
  const size = opt.size || 11, items = listItems(sc, L);
  const tw = cols.reduce((a, c) => a + c.w, 0), k = XW / tw, colW = cols.map(c => c.w * k);
  const val = (it: any, c: Col) => (c.get ? c.get(it) : getCell(L, it, L.cols.find(x => x.id === c.id) || { id: c.id, label: '', type: 'text' })) || '';
  const head: Cell[] = cols.map(c => ({ text: c.label, fill: '000000', color: 'FFFFFF', size: size * PT, bold: true, align: 'center', span: 1, border: black }));
  const hh = textLines(cols.map(c => c.label).sort((a, b) => b.length - a.length)[0], Math.min(...colW), size, true) * size * PT * 1.2 + 10;
  const rowH = (it: any) => Math.max(...cols.map((c, i) => textLines(val(it, c), colW[i] - 10, size))) * size * PT * 1.2 + 10;
  const cell = (t: string, c: Col): Cell => ({ text: t, color: '000000', size: size * PT, bold: false, align: c.w <= 1 ? 'center' : 'left', span: 1, border: black, valign: 'middle' });
  const pages: Page[] = [];
  let top = opt.y0 ?? Y0;
  const pre: Node[] = [];
  if (opt.before && (opt.before.text.trim() || opt.before.draft)) {
    const h = blockHeight(opt.before, 14, XW);
    pre.push({ k: 'box', x: X0, y: top, w: XW, h, rot: 0, name: opt.before.label, edit: opt.before.draft !== undefined ? opt.before.field : undefined, text: { paras: blockParas(opt.before, 14).paras, valign: 'top', inset: [0, 0, 0, 0], wrap: true } });
    top += h;
  }
  const afterH = opt.after ? blockHeight(opt.after, 14, XW) : 0;
  let rows: Cell[][] = [], hs: number[] = [], y = top + hh, first = true;
  const flush = (last: boolean) => {
    const nodes: Node[] = [...titleNodes(title), ...(first ? pre : [])];
    const t0 = first ? top : Y0;
    if (!rows.length) { rows.push(cols.map(c => cell('', c))); hs.push(size * PT * 1.2 + 10); }
    nodes.push({ k: 'table', x: X0, y: t0, colW, rowH: [hh, ...hs], rows: [head, ...rows], name: title + ' table' });
    if (last && opt.after) {
      const ty = t0 + hh + hs.reduce((a, b) => a + b, 0) + 24;
      nodes.push({ k: 'box', x: X0, y: ty, w: XW, h: Math.max(afterH, 60), rot: 0, name: opt.after.label, edit: opt.after.draft !== undefined ? opt.after.field : undefined, text: { paras: blockParas(opt.after, 14).paras, valign: 'top', inset: [0, 0, 0, 0], wrap: true } });
    }
    pages.push({ nodes });
    rows = []; hs = []; first = false; y = Y0 + hh;
  };
  items.forEach((it, i) => {
    const h = rowH(it), lastRow = i === items.length - 1;
    if (y + h + (lastRow ? afterH : 0) > YMAX && rows.length) flush(false);
    rows.push(cols.map(c => cell(val(it, c), c))); hs.push(h); y += h;
  });
  flush(true);
  if (opt.after && pages.length) {
    /* the closing block did not fit under the table: give it its own page */
    const last = pages[pages.length - 1].nodes, tb = last.find(n => n.k === 'table') as Extract<Node, { k: 'table' }>;
    const bx = last.find(n => n.k === 'box' && n.name === opt.after!.label) as Extract<Node, { k: 'box' }> | undefined;
    if (tb && bx && bx.y + bx.h > YMAX + 10) { last.splice(last.indexOf(bx), 1); bx.y = Y0; pages.push({ nodes: [...titleNodes(title), bx] }); }
  }
  return pages;
}

/** Items as small two-column tables (label | value), 1, 2 or 4 to a page. */
interface CardArea { x: number; w: number; stack: boolean; side?: Node[] }

function cardPages(title: string, items: any[], per: number, head: (it: any, i: number) => string, rows: (it: any) => [string, string][], size = 11, area?: CardArea): Page[] {
  const pages: Page[] = [];
  const cols = area?.stack ? 1 : per >= 2 ? 2 : 1, rowsN = area?.stack ? per : per >= 4 ? 2 : 1, gap = area?.stack ? 12 : 24;
  const ax = area ? area.x : X0, aw = area ? area.w : XW;
  const cw = (aw - gap * (cols - 1)) / cols, ch = (YMAX - Y0 - gap * (rowsN - 1)) / rowsN;
  for (let p = 0; p < Math.max(1, Math.ceil(items.length / per)); p++) {
    const nodes: Node[] = [...titleNodes(title), ...(area?.side || [])];
    items.slice(p * per, p * per + per).forEach((it, j) => {
      const cx = ax + (j % cols) * (cw + gap), cy = Y0 + Math.floor(j / cols) * (ch + gap), r = rows(it);
      const lw = cw * 0.3, vw = cw - lw, fs = per === 1 ? size + 3 : size;
      const hs = r.map(([a, b]) => Math.max(textLines(a, lw - 10, fs, true), textLines(b, vw - 10, fs)) * fs * PT * 1.2 + 10);
      const hh = fs * PT * 1.2 + 12, scale = Math.min(1, (ch - hh) / Math.max(1, hs.reduce((a, b) => a + b, 0)));
      const c = (text: string, o: Partial<Cell> = {}): Cell => ({ text, color: '000000', size: fs * PT, bold: false, align: 'left', span: 1, border: black, valign: 'middle', ...o });
      nodes.push({
        k: 'table', x: cx, y: cy, colW: [lw, vw], rowH: [hh, ...hs.map(h => Math.max(h * scale, fs * PT * 1.3))], name: head(it, p * per + j),
        rows: [[c(head(it, p * per + j), { fill: '000000', color: 'FFFFFF', bold: true, align: 'center', span: 2 })], ...r.map(([a, b]) => [c(a, { bold: true }), c(b)])],
      });
    });
    pages.push({ nodes });
  }
  return pages;
}

const F = (c: Ctx, id: string): string => FIELDS[id] ? getField(c.sc, FIELDS[id]) : '';
const blk = (c: Ctx, id: string, label: string, draft?: string): Block => ({ label, text: F(c, id), field: id, draft });
const rowsOf = (c: Ctx, id: string): any[] => listItems(c.sc, LISTS[id]);
const cellOf = (id: string, it: any, col: string): string => getCell(LISTS[id], it, LISTS[id].cols.find(x => x.id === col)!);
const PER: Variant[] = [{ id: '1', label: '1 per slide' }, { id: '2', label: '2 per slide' }, { id: '4', label: '4 per slide' }];
const TBL_OR_CARDS: Variant[] = [{ id: 'table', label: 'Table' }, ...PER];
const perOf = (e: DeckEntry, d: number) => (e.v && +e.v) || d;

function titled(id: string, name: string, group: Template['group'], blocks?: (c: Ctx) => Block[]): Template {
  return { id, name, group, pages: c => blockPages(name.toUpperCase(), blocks ? blocks(c) : []) };
}

/* ---------------- drafts for highlighted conclusions ---------------- */

function threatDraft(c: Ctx): string {
  const lv = rowsOf(c, 'threats').map(t => cellOf('threats', t, 'lvl')).filter(Boolean);
  if (!lv.length) return '';
  const top = lv.includes('H') ? 'HIGH' : lv.includes('M') ? 'MEDIUM' : 'LOW';
  return `Overall threat is ${top}`;
}

/* ---------------- product slides ---------------- */

function placeholder(title: string, sub: string): Page {
  return {
    ph: true,
    nodes: [
      { k: 'box', x: 0, y: 0, w: PW, h: PH, rot: 0, fill: { color: 'F2F2F2', transparency: 0 }, name: 'Placeholder' },
      { k: 'box', x: 100, y: 300, w: 800, h: 150, rot: 0, name: 'Placeholder text', text: { paras: [para([run(title, 28, { bold: true, color: '595959' })], { align: 'center' }), para([run(sub, 14, { color: '7F7F7F' })], { align: 'center' })], valign: 'middle', inset: [0, 0, 0, 0], wrap: true } },
    ],
  };
}

const PRODUCT_NAMES: Record<SlideType, string> = { oad: 'OAD', elev: 'Elevation analysis', los: 'LOS comms', wez: 'Threat WEZ', slap: 'SLAP' };

function product(type: SlideType, name: string): Template {
  return {
    id: 'p-' + type, name, group: 'Products', product: type,
    pages(c, e) {
      const ss = c.slides.filter(s => s.type === type && (!e.src || e.src === 'all' || s.id === e.src));
      if (!ss.length) return [placeholder(name.toUpperCase(), 'No slide')];
      return ss.map(s => { const cap = c.caps.get(s.id); return cap ? { nodes: cap.nodes } : placeholder(s.name, 'Not rendered'); });
    },
  };
}

/* ---------------- air assets ---------------- */

/** "2 x F-35" from an air asset row. */
const acft = (t: any): string => { const n = String(t.num || '').trim(), ty = String(t.type || '').trim().toUpperCase(); return n && ty ? `${n} x ${ty}` : n || ty; };

/** Air assets with the briefing flight first. */
function airRows(c: Ctx): any[] {
  const as = rowsOf(c, 'assets'), own = ownFlight(c.sc.brief || {}, rowsOf(c, 'aircraft'), as);
  return own ? [own, ...as] : as;
}

/** FR air column of the EFST slide: tasked air assets, two across. */
function frAir(c: Ctx): Node[] {
  const all = airRows(c), tasked = all.filter(a => a.cat !== 'Contingency'), list = tasked.length ? tasked : all;
  if (!list.length) return [];
  const cw = 165, gap = 10, rows = Math.ceil(list.length / 2), ch = Math.min(150, (YMAX - Y0) / rows);
  return list.map((a, i) => {
    const role = String(a.role || '').trim().toUpperCase();
    const head = [String(a.cs || '').toUpperCase(), acft(a) + (role ? ` (${role})` : '')].filter(Boolean);
    const paras: Para[] = head.map(t => para([run(t, 11, { bold: true, underline: true })], { align: 'center' }));
    if (a.ord) paras.push(para([run(String(a.ord).toUpperCase(), 10)], { align: 'center', after: 0 }));
    if (paras.length > head.length) paras[head.length - 1].after = 6;
    return { k: 'box', x: X0 + (i % 2) * (cw + gap), y: Y0 + Math.floor(i / 2) * ch, w: cw, h: ch, rot: 0, name: head[0] || 'Asset', text: { paras, valign: 'top', inset: [0, 0, 0, 0], wrap: true } } as Node;
  });
}

/* ---------------- library ---------------- */

export const TEMPLATES: Template[] = [
  {
    id: 'cover', name: 'Cover', group: 'Intro',
    pages(c) {
      const jt = rowsOf(c, 'jtacs').filter(j => /jtac|jfo|fac/i.test(cellOf('jtacs', j, 'role')) || !cellOf('jtacs', j, 'role')).map(j => cellOf('jtacs', j, 'cs')).filter(Boolean);
      const lines = [
        F(c, 'flight') ? F(c, 'flight').toUpperCase() + ' FLIGHT' : '',
        F(c, 'msn') ? 'MSN ' + F(c, 'msn') : '', F(c, 'jtar') ? 'JTAR ' + F(c, 'jtar') : '',
        jt.length ? 'JTAC: ' + jt.join(' / ') : '',
        F(c, 'date') ? fmtDate(F(c, 'date')) : '', F(c, 'hack') ? 'BRIEF ' + F(c, 'hack') : '',
      ].filter(Boolean);
      const t = (F(c, 'event') || c.mission).toUpperCase();
      return [{ nodes: [
        { k: 'box', x: 50, y: 210, w: 900, h: 110, rot: 0, name: 'Title', text: { paras: [para([run(t, 32, { bold: true })], { align: 'center' })], valign: 'middle', inset: [0, 0, 0, 0], wrap: true } },
        { k: 'box', x: 100, y: 340, w: 800, h: 260, rot: 0, name: 'Mission', text: { paras: lines.map(l => para([run(l, 18, { bold: true })], { align: 'center', after: 4 })), valign: 'top', inset: [0, 0, 0, 0], wrap: true } },
      ] }];
    },
  },
  {
    id: 'timeline', name: 'Timeline', group: 'Intro',
    pages: c => tablePages('TIMELINE', LISTS.timeline, [{ id: 'event', label: 'EVENT', w: 3 }, { id: 'time', label: 'TIME', w: 1 }, { id: 'loc', label: 'LOCATION', w: 2.5 }, { id: 'btn', label: 'BTN', w: 1 }], c.sc),
  },
  {
    id: 'wx', name: 'Weather', group: 'Intro',
    pages: c => tablePages('WEATHER', LISTS.wx, [{ id: 'when', label: 'WINDOW', w: 1.4 }, { id: 'where', label: 'LOCATION', w: 1.6 }, { id: 'ceil', label: 'CEILING', w: 1 }, { id: 'vis', label: 'VIS', w: 0.9 }, { id: 'wind', label: 'WINDS', w: 1 }, { id: 'temp', label: 'TEMP', w: 0.8 }, { id: 'alt', label: 'ALTIM', w: 0.9 }], c.sc),
  },
  titled('geo', 'Geographic overview', 'Intro', c => [blk(c, 'general', 'General situation:')]),
  product('slap', 'SLAP'),
  {
    id: 'eotda', name: 'EOTDA', group: 'Intro',
    pages(c) {
      const pg = blockPages('EOTDA', [blk(c, 'dri', 'Sensor, NVG, EOTDA:'), blk(c, 'sensor', 'Sensor and LASER plan:')]);
      return pg;
    },
  },
  { id: 'enemy-div', name: 'Enemy situation divider', group: 'Enemy', pages: () => [{ nodes: [
    { k: 'box', x: 0, y: 0, w: PW, h: PH, rot: 0, fill: { color: '000000', transparency: 0 }, name: 'Background' },
    { k: 'box', x: 50, y: 310, w: 900, h: 130, rot: 0, name: 'Title', text: { paras: [para([run('ENEMY SITUATION S-2', 30, { bold: true, color: 'FF0000' })], { align: 'center' })], valign: 'middle', inset: [0, 0, 0, 0], wrap: true } },
  ] }] },
  {
    id: 'enemy', name: 'Enemy forces', group: 'Enemy',
    pages: c => tablePages('ENEMY FORCES', LISTS.enemy, [{ id: 'size', label: 'SIZE', w: 1 }, { id: 'act', label: 'ACTIVITY', w: 2 }, { id: 'grid', label: 'LOCATION', w: 1.8 }, { id: 'unit', label: 'UNIT', w: 1.3 }, { id: 'time', label: 'TIME', w: 0.9 }, { id: 'equip', label: 'EQUIPMENT', w: 1.8 }], c.sc,
      { after: blk(c, 'coa', 'Enemy COA:') }),
  },
  {
    id: 'threats', name: 'Threat assessment', group: 'Enemy', variants: TBL_OR_CARDS,
    pages(c, e) {
      const concl = blk(c, 'thconc', 'Conclusions', threatDraft(c));
      const lvl = (t: any) => ({ H: 'HIGH', M: 'MED', L: 'LOW' } as Record<string, string>)[cellOf('threats', t, 'lvl')] || '';
      const rng = (t: any) => cellOf('threats', t, 'rng') ? cellOf('threats', t, 'rng') + ' km' : '';
      if (!e.v || e.v === 'table') {
        return tablePages('THREAT ASSESSMENT', LISTS.threats, [
          { id: 'sys', label: 'THREAT', w: 1.2 }, { id: 'type', label: 'TYPE', w: 1 }, { id: 'rng', label: 'RANGE', w: 0.8, get: rng },
          { id: 'cm', label: 'COUNTERMEASURES / TACTICS', w: 2.6 }, { id: 'cap', label: 'CAPABILITIES', w: 1.8 }, { id: 'lvl', label: 'THREAT LEVEL', w: 1, get: lvl },
        ], c.sc, { after: concl });
      }
      const ts = rowsOf(c, 'threats');
      const pages = cardPages('THREAT ASSESSMENT', ts, perOf(e, 1), t => cellOf('threats', t, 'sys') || 'THREAT', t => [
        ['TYPE', cellOf('threats', t, 'type')], ['LOCATION', cellOf('threats', t, 'grid')], ['RANGE', rng(t)],
        ['CAPABILITIES', cellOf('threats', t, 'cap')], ['COUNTERMEASURES', cellOf('threats', t, 'cm')], ['THREAT LEVEL', lvl(t)],
      ]);
      return [...pages, ...blockPages('THREAT ASSESSMENT', [concl])];
    },
  },
  titled('pid', 'PID and ROE', 'Enemy', c => [blk(c, 'pid', 'PID:'), blk(c, 'roe', 'ROE:'), blk(c, 'ccir', 'CCIRs / NAIs:')]),
  {
    id: 'assets', name: 'Assets available', group: 'Friendly',
    pages: c => [
      ...tablePages('ASSETS AVAILABLE', LISTS.aircraft, [{ id: 'cs', label: 'C/S', w: 1.1 }, { id: 'type', label: 'TYPE', w: 1 }, { id: 'buno', label: 'BUNO', w: 0.9 }, { id: 'load', label: 'ORDNANCE', w: 2.6 }, { id: 'fuel', label: 'FUEL', w: 0.8 }, { id: 'laser', label: 'LASER', w: 0.8 }, { id: 'vdl', label: 'VDL', w: 0.8 }], c.sc,
        { after: blk(c, 'acstat', 'Aircraft status:') }),
      ...(rowsOf(c, 'assets').length ? tablePages('SUPPORTING ASSETS', LISTS.assets, [
        { id: 'cs', label: 'C/S', w: 1.1 }, { id: 'type', label: 'AIRCRAFT', w: 1.1, get: t => acft(t) }, { id: 'role', label: 'ROLE', w: 0.9 }, { id: 'ord', label: 'ORDNANCE', w: 1.8 },
        { id: 'tos', label: 'TOS', w: 1.2 }, { id: 'play', label: 'PLAYTIME', w: 0.8 }, { id: 'freq', label: 'FREQ', w: 0.8 }, { id: 'alert', label: 'ALERT', w: 1.1, get: t => alertText(t) },
      ], c.sc) : []),
    ],
  },
  {
    id: 'conops', name: 'Concept of operations', group: 'Friendly',
    pages(c) {
      const ph = rowsOf(c, 'phases').map(p => [cellOf('phases', p, 'name'), cellOf('phases', p, 'desc')].filter(Boolean).join(': ')).join('\n');
      return blockPages('CONCEPT OF OPERATIONS', [
        blk(c, 'statement', 'Mission:'), blk(c, 'higher', "Higher's mission:"), blk(c, 'intent', 'Intent:'),
        { label: 'Phases:', text: ph }, blk(c, 'endstate', 'End state:'),
      ]);
    },
  },
  {
    id: 'som', name: 'Scheme of maneuver', group: 'Friendly', variants: TBL_OR_CARDS,
    pages(c, e) {
      if (!e.v || e.v === 'table') return tablePages('SCHEME OF MANEUVER', LISTS.phases, [{ id: 'name', label: 'PHASE', w: 1.2 }, { id: 'desc', label: 'DESCRIPTION', w: 3.6 }, { id: 'trig', label: 'TRIGGER', w: 2 }, { id: 'start', label: 'START', w: 0.8 }, { id: 'end', label: 'END', w: 0.8 }], c.sc);
      return cardPages('SCHEME OF MANEUVER', rowsOf(c, 'phases'), perOf(e, 1), p => (cellOf('phases', p, 'name') || 'PHASE').toUpperCase(), p => [
        ['DESCRIPTION', cellOf('phases', p, 'desc')], ['TRIGGER', cellOf('phases', p, 'trig')], ['START', cellOf('phases', p, 'start')], ['END', cellOf('phases', p, 'end')],
      ]);
    },
  },
  {
    id: 'tasks', name: 'Tasks', group: 'Friendly',
    pages: c => tablePages('TASKS', LISTS.tasks, [{ id: 'task', label: 'TASK', w: 5 }, { id: 'type', label: 'TYPE', w: 1.2 }], c.sc),
  },
  {
    id: 'efst', name: 'FR air / EFSTs', group: 'Friendly', variants: PER,
    pages(c, e) {
      const air = frAir(c), per = perOf(e, 4);
      const head = (t: any, i: number) => `EFST ${i + 1}` + (cellOf('efst', t, 'name') ? ' – ' + cellOf('efst', t, 'name').toUpperCase() : '');
      const rows = (t: any): [string, string][] => [
        ['TASK', cellOf('efst', t, 'task')], ['PURPOSE', cellOf('efst', t, 'purpose')], ['METHOD', cellOf('efst', t, 'method')], ['EFFECTS', cellOf('efst', t, 'effect')], ['ORD REQ', cellOf('efst', t, 'ord')],
      ];
      return cardPages('FR AIR / EFSTs', rowsOf(c, 'efst'), per, head, rows, per >= 4 && air.length ? 8 : per >= 2 ? 10 : 11, air.length ? { x: 400, w: 550, stack: true, side: air } : undefined);
    },
  },
  {
    id: 'players', name: 'JTACs and key players', group: 'Friendly',
    pages: c => tablePages('KEY PLAYERS', LISTS.jtacs, [{ id: 'role', label: 'ROLE', w: 1.2 }, { id: 'cs', label: 'C/S', w: 1.4 }, { id: 'net', label: 'NET', w: 1.2 }, { id: 'color', label: 'COLOR', w: 1 }, { id: 'grid', label: 'LOCATION', w: 2 }], c.sc),
  },
  {
    id: 'fires', name: 'Fires', group: 'Friendly',
    pages: c => tablePages('FIRES', LISTS.idf, [{ id: 'cs', label: 'C/S', w: 1.1 }, { id: 'type', label: 'TYPE', w: 1.1 }, { id: 'freq', label: 'FREQ', w: 1 }, { id: 'grid', label: 'LOCATION', w: 1.8 }, { id: 'maxord', label: 'MAX ORD', w: 1 }, { id: 'pdf', label: 'PDF', w: 1 }, { id: 'resp', label: 'RESPONSE', w: 1 }], c.sc,
      { before: blk(c, 'fires', 'Intent for fires:') }),
  },
  {
    id: 'fscm', name: 'FSCMs', group: 'Friendly',
    pages: c => tablePages('FSCMs', LISTS.fscm, [{ id: 'name', label: 'NAME', w: 1.4 }, { id: 'type', label: 'TYPE', w: 1 }, { id: 'agency', label: 'AGENCY', w: 1.2 }, { id: 'eff', label: 'EFFECTIVE', w: 1.2 }, { id: 'desc', label: 'DESCRIPTION', w: 3 }], c.sc),
  },
  {
    id: 'airflow', name: 'Air flow', group: 'Execution',
    pages(c) {
      const tos = tosOf(F(c, 'tos0'), F(c, 'tos1')), d = F(c, 'date');
      const title = 'AIR FLOWS' + (d ? ' – ' + fmtDate(d) : '');
      return flowPages(titleNodes(title), flowAssets(airRows(c), tos ? tos[0] : null), tos).map(nodes => ({ nodes }));
    },
  },
  titled('cala', 'CALA and arming / dearming', 'Execution', c => [blk(c, 'arm', 'Arming / de-arming:'), blk(c, 'farp', 'FARP / ADGR:')]),
  {
    id: 'routes', name: 'Routes', group: 'Execution',
    pages: c => tablePages('ROUTES', LISTS.routes, [{ id: 'name', label: 'ROUTE', w: 1.6 }, { id: 'rtype', label: 'TYPE', w: 1 }, { id: 'alt', label: 'ALTITUDE', w: 1.2 }, { id: 'spd', label: 'AIRSPEED', w: 1 }], c.sc,
      { after: blk(c, 'hazards', 'Route hazards:') }),
  },
  titled('wpnchk', 'Weapons checks', 'Execution', c => [blk(c, 'wpnchk', 'Weapons checks:'), blk(c, 'wpncond', 'Weapons condition, ASE:')]),
  titled('dri', 'DRI validation', 'Execution', c => [blk(c, 'dri', 'DRI:')]),
  titled('eab', 'EAB diagram', 'Execution', c => [blk(c, 'recovery', 'Recoveries, minimums, diverts:')]),
  titled('orient', 'Obj area orientation', 'Objective area', c => [blk(c, 'terrain', 'Orientation and terrain:'), blk(c, 'oawx', 'Weather:'), blk(c, 'oalight', 'Solar / lunar:')]),
  product('oad', 'OAD'),
  {
    id: 'trps', name: 'TRPs', group: 'Objective area',
    pages: c => tablePages('TRPs', LISTS.targets, [{ id: 'name', label: 'NAME', w: 2.4 }, { id: 'grid', label: 'GRID', w: 3 }, { id: 'elev', label: 'ELEVATION', w: 1.4, get: t => typeof t.elev === 'number' ? `${t.elev}'` : '' }, { id: 'num', label: 'TRP', w: 1 }], c.sc),
  },
  {
    id: 'points', name: 'Waypoints', group: 'Objective area',
    pages: c => tablePages('WAYPOINTS', LISTS.points, [{ id: 'kind', label: 'TYPE', w: 0.8 }, { id: 'num', label: 'WPT', w: 0.8 }, { id: 'name', label: 'NAME', w: 2.2 }, { id: 'grid', label: 'GRID', w: 2.6 }, { id: 'elev', label: 'ELEV', w: 1, get: t => typeof t.elev === 'number' ? `${t.elev}'` : '' }], c.sc),
  },
  {
    id: 'acms', name: 'ACMs', group: 'Objective area',
    pages: c => tablePages('ACMs', LISTS.acms, [{ id: 'kind', label: 'TYPE', w: 0.7 }, { id: 'num', label: 'WPT', w: 0.7 }, { id: 'name', label: 'NAME', w: 1.6 }, { id: 'grid', label: 'CENTER', w: 2 }, { id: 'size', label: 'SIZE KM', w: 1 }, { id: 'fah', label: 'FAH', w: 1 }, { id: 'alt', label: 'ALTITUDE', w: 1.1 }, { id: 'eff', label: 'EFFECTIVE', w: 1.1 }], c.sc,
      { after: blk(c, 'holding', 'Holding plan:') }),
  },
  product('los', 'LOS comms'),
  product('wez', 'Threat WEZ'),
  titled('jammer', 'Jammer', 'Objective area'),
  titled('drirings', 'DRI rings', 'Objective area'),
  product('elev', 'HA shot geometry'),
  titled('tactics', 'HA tactics', 'Objective area', c => [blk(c, 'holding', 'Holding plan:'), blk(c, 'pgm', 'PGM game plan:'), blk(c, 'unguided', 'Unguided ordnance plan:')]),
  {
    id: 'nine', name: '9-lines', group: 'Objective area', variants: PER,
    pages: (c, e) => cardPages('9-LINES', rowsOf(c, 'nine'), perOf(e, 2), (t, i) => (cellOf('nine', t, 'tgt') || `9-LINE ${i + 1}`).toUpperCase(), t => [
      ['1. IP / BP', cellOf('nine', t, 'ip')], ['2. HEADING', cellOf('nine', t, 'hdg')], ['3. DISTANCE', cellOf('nine', t, 'dist')], ['4. ELEVATION', cellOf('nine', t, 'elev')],
      ['5. DESCRIPTION', cellOf('nine', t, 'desc')], ['6. LOCATION', cellOf('nine', t, 'grid')], ['7. MARK', cellOf('nine', t, 'mark')], ['8. FRIENDLIES', cellOf('nine', t, 'frnd')], ['9. EGRESS', cellOf('nine', t, 'egress')],
    ]),
  },
  {
    id: 'comm', name: 'Comm plan', group: 'Close',
    pages: c => tablePages('COMM PLAN', LISTS.comm, [{ id: '0', label: 'BTN', w: 0.8 }, { id: '1', label: 'AGENCY', w: 1.6 }, { id: '2', label: 'C/S', w: 1.8 }, { id: '3', label: 'FREQ', w: 1.4 }, { id: '4', label: 'COLOR', w: 1 }], c.sc,
      { after: blk(c, 'pace', 'PACE:') }),
  },
  {
    id: 'cont', name: 'Contingencies', group: 'Close',
    pages: c => tablePages('CONTINGENCIES', LISTS.cont, [{ id: 'name', label: 'CONTINGENCY', w: 1.6 }, { id: 'trig', label: 'TRIGGER', w: 1.6 }, { id: 'signal', label: 'SIGNAL', w: 1.2 }, { id: 'act', label: 'ACTIONS', w: 3 }], c.sc),
  },
  {
    id: 'words', name: 'Code words', group: 'Close',
    pages: c => tablePages('CODE WORDS', LISTS.words, [{ id: 'word', label: 'WORD', w: 2 }, { id: 'meaning', label: 'MEANING', w: 5 }], c.sc),
  },
  {
    id: 'risk', name: 'Risk management', group: 'Close',
    pages: c => tablePages('RISK MANAGEMENT', LISTS.risk, [{ id: 'hazard', label: 'HAZARD', w: 2.6 }, { id: 'mit', label: 'MITIGATION', w: 3.6 }, { id: 'lvl', label: 'LEVEL', w: 0.9 }], c.sc,
      { after: blk(c, 'kio', 'Knock-it-off criteria:') }),
  },
  titled('admin', 'Admin', 'Close', c => [blk(c, 'range', 'Range:'), blk(c, 'tr', 'Training codes:'), blk(c, 'debrief', 'Debrief:'), blk(c, 'admin', 'Admin:')]),
  { id: 'questions', name: 'Questions', group: 'Close', pages: () => [{ nodes: [{ k: 'box', x: 50, y: 300, w: 900, h: 150, rot: 0, name: 'Title', text: { paras: [para([run('QUESTIONS?', 32, { bold: true })], { align: 'center' })], valign: 'middle', inset: [0, 0, 0, 0] } }] }] },
];

export const TPL: Record<string, Template> = Object.fromEntries(TEMPLATES.map(t => [t.id, t]));
export { PRODUCT_NAMES };

/** Briefing order of the reference brief. Templates not listed go after their group. */
export const REF_ORDER = [
  'cover', 'timeline', 'wx', 'geo', 'p-slap', 'eotda', 'enemy-div', 'pid', 'enemy', 'threats', 'assets', 'conops', 'som', 'tasks', 'efst', 'players', 'fires', 'fscm', 'airflow', 'cala', 'routes', 'wpnchk', 'dri', 'eab',
  'orient', 'p-oad', 'trps', 'points', 'acms', 'nine', 'p-los', 'p-wez', 'jammer', 'drirings', 'p-elev', 'tactics', 'comm', 'cont', 'words', 'risk', 'admin', 'questions',
];

/** The starter deck: the slides every brief needs. The rest come from the library. */
export const BASE_DECK = ['cover', 'p-slap', 'threats', 'conops', 'p-oad', 'admin'];

/** Rank of a template in briefing order. */
export function refRank(t: string): number {
  const i = REF_ORDER.indexOf(t);
  if (i >= 0) return i;
  const tp = TPL[t];
  const last = tp ? Math.max(-1, ...TEMPLATES.filter(x => x.group === tp.group).map(x => REF_ORDER.indexOf(x.id))) : -1;
  return last >= 0 ? last + 0.5 : REF_ORDER.length;
}

/** Where a template goes in a deck so the deck keeps briefing order: after the last entry that briefs before it. */
export function refInsertAt(deck: ReadonlyArray<{ t: string }>, t: string): number {
  const r = refRank(t);
  let at = 0;
  deck.forEach((e, i) => { if (refRank(e.t) <= r) at = i + 1; });
  return at;
}

/** Library templates by group, each group in briefing order. */
export function libraryGroups(): { group: Template['group']; items: Template[] }[] {
  const order: Template['group'][] = ['Intro', 'Enemy', 'Friendly', 'Execution', 'Objective area', 'Products', 'Close'];
  const groups = [...new Set([...order, ...TEMPLATES.map(t => t.group)])].filter(g => TEMPLATES.some(t => t.group === g));
  return groups.map(group => ({ group, items: TEMPLATES.filter(t => t.group === group).sort((a, b) => refRank(a.id) - refRank(b.id)) }));
}

const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
export function fmtDate(d: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d);
  return m ? `${+m[3]} ${MON[+m[2] - 1]} ${m[1]}` : d.toUpperCase();
}

/** Every page of an entry. Unknown templates give nothing. */
export function entryPages(c: Ctx, e: DeckEntry): Page[] {
  const t = TPL[e.t];
  if (!t) return [];
  try { return t.pages(c, e); } catch { return [placeholder(t.name.toUpperCase(), 'Layout error')]; }
}
