/* Reads the rendered OAD page and turns its SVG layers and info blocks into native shapes, text and tables.
   Base imagery, contours, the compass rose and raster layers come out as pictures. */
import { parsePath, mapSegs, decompose, apply, dashPreset, cssColor, type Mat, type Pt, type Seg } from '../analysis/svgpath';
import type { Node, Stroke, Fill, Run, Para, TextBlock, Cell, PageCapture } from './ir';
import { basePicture, svgPicture, elementPicture } from './raster';

/** Interaction-only shapes that never print. */
const SKIP_CLASS = ['hits', 'rot', 'hnd', 'vx', 'tip'];
const ASCENT = 0.93;

const num = (v: string | null | undefined, d = 0): number => { const n = parseFloat(v || ''); return isFinite(n) ? n : d; };

function strokeOf(cs: CSSStyleDeclaration, op: number, s: number): Stroke | undefined {
  const c = cssColor(cs.stroke), a = (c ? c.a : 0) * num(cs.strokeOpacity, 1) * op, w = num(cs.strokeWidth, 1) * s;
  if (!c || a < 0.03 || w <= 0) return undefined;
  const arr = cs.strokeDasharray && cs.strokeDasharray !== 'none' ? cs.strokeDasharray.split(/[\s,]+/).map(v => num(v) * s) : [];
  return { color: c.hex, width: w, dash: dashPreset(arr, w), transparency: Math.round((1 - a) * 100) };
}
function fillOf(cs: CSSStyleDeclaration, op: number): Fill | undefined {
  const c = cssColor(cs.fill), a = (c ? c.a : 0) * num(cs.fillOpacity, 1) * op;
  if (!c || a < 0.03) return undefined;
  return { color: c.hex, transparency: Math.round((1 - a) * 100) };
}

/** Text element runs (one line): the text's own text plus any tspans, each with its own style. */
function textRuns(t: SVGTextElement, s: number): Run[] {
  const out: Run[] = [];
  for (const n of Array.from(t.childNodes)) {
    const text = n.textContent || '';
    if (!text) continue;
    const cs = getComputedStyle(n.nodeType === 1 ? n as Element : t), c = cssColor(cs.fill);
    out.push({
      text, color: c ? c.hex : '000000', size: num(cs.fontSize, 10) * s, bold: +cs.fontWeight >= 600 || cs.fontWeight === 'bold',
      italic: cs.fontStyle === 'italic', font: (cs.fontFamily.split(',')[0] || 'Arial').replace(/["']/g, '').trim() || 'Arial',
      underline: /underline/.test(cs.textDecorationLine || cs.textDecoration || '') || /underline/.test(t.getAttribute('text-decoration') || ''),
    });
  }
  return out;
}

interface TextInfo { runs: Run[]; anchor: 'start' | 'middle' | 'end'; x: number; y: number; w: number; size: number; m: Mat }

function textInfo(t: SVGTextElement, m: Mat): TextInfo | null {
  const { s } = decompose(m);
  const runs = textRuns(t, s);
  if (!runs.length || !runs.some(r => r.text.trim())) return null;
  const cs = getComputedStyle(t), a = cs.textAnchor as TextInfo['anchor'];
  const x = t.x.baseVal.length ? t.x.baseVal[0].value : 0, y = t.y.baseVal.length ? t.y.baseVal[0].value : 0;
  let w = 0;
  try { w = t.getComputedTextLength(); } catch { w = 0; }
  return { runs, anchor: a === 'middle' || a === 'end' ? a : 'start', x, y, w, size: num(cs.fontSize, 10), m };
}

const alignOf = (a: TextInfo['anchor']): Para['align'] => a === 'middle' ? 'center' : a === 'end' ? 'right' : 'left';

/** A free text label: a text box sized to the text, turned with it. */
function textNode(ti: TextInfo, name: string): Node {
  const { s, rot } = decompose(ti.m), pad = 2;
  const lx = ti.anchor === 'middle' ? ti.x - ti.w / 2 : ti.anchor === 'end' ? ti.x - ti.w : ti.x;
  const top = ti.y - ti.size * ASCENT, h = ti.size * 1.2;
  const c = apply(ti.m, [lx + ti.w / 2, top + h / 2]), W = (ti.w + 2 * pad) * s, H = h * s;
  return {
    k: 'box', x: c[0] - W / 2, y: c[1] - H / 2, w: W, h: H, rot, name,
    text: { paras: [{ runs: ti.runs, align: alignOf(ti.anchor) }], valign: 'top', inset: [pad * s, 0, pad * s, 0] },
  };
}

/** Rect in its own space, mapped: center, size and turn. Null when the transform skews it. */
function rectBox(x: number, y: number, w: number, h: number, m: Mat) {
  const d = decompose(m);
  if (!d.similar) return null;
  const c = apply(m, [x + w / 2, y + h / 2]);
  return { x: c[0] - w * d.s / 2, y: c[1] - h * d.s / 2, w: w * d.s, h: h * d.s, rot: d.rot, s: d.s };
}

/** Texts drawn inside a label rect go into that rect as its text. */
function mergeTexts(rx: number, ry: number, rw: number, rh: number, m: Mat, texts: TextInfo[]): TextBlock {
  const { s } = decompose(m), inv = invert(m);
  const loc = texts.map(t => { const p = apply(inv, apply(t.m, [t.x, t.y])); return { t, x: p[0], y: p[1] }; }).sort((a, b) => a.y - b.y);
  const lines: { t: TextInfo; x: number; y: number }[][] = [];
  for (const q of loc) {
    const l = lines[lines.length - 1];
    if (l && Math.abs(l[0].y - q.y) < 1) l.push(q); else lines.push([q]);
  }
  const paras: Para[] = lines.map(l => {
    l.sort((a, b) => a.x - b.x);
    return { runs: l.flatMap((q, i) => i ? [{ ...q.t.runs[0], text: ' ' }, ...q.t.runs] : q.t.runs), align: alignOf(l[0].t.anchor) };
  });
  const first = loc[0], fs = first.t.size * decompose(first.t.m).s / s;
  const lefts = loc.filter(q => q.t.anchor === 'start').map(q => q.x);
  const il = lefts.length ? Math.max(0, Math.min(...lefts) - rx) : 2;
  const it = Math.max(0, first.y - fs * ASCENT - ry);
  const pitch = lines.length > 1 ? (lines[lines.length - 1][0].y - lines[0][0].y) / (lines.length - 1) : undefined;
  const single = lines.length === 1 && Math.abs((first.y - fs * 0.35) - (ry + rh / 2)) < rh * 0.2;
  return {
    paras, valign: single ? 'middle' : 'top',
    inset: single ? [il * s, 0, il * s, 0] : [il * s, it * s, il * s, 0],
    pitch: pitch ? pitch * s : undefined,
  };
}

function invert(m: Mat): Mat {
  const det = m[0] * m[3] - m[1] * m[2] || 1e-12;
  return [m[3] / det, -m[1] / det, -m[2] / det, m[0] / det, (m[2] * m[5] - m[3] * m[4]) / det, (m[1] * m[4] - m[0] * m[5]) / det];
}

/** Element to layer-root user space, through nested SVG viewports. */
let rootInv: DOMMatrix | null = null;
const ctm = (el: SVGGraphicsElement): Mat => {
  const sc = el.getScreenCTM();
  const c = sc && rootInv ? rootInv.multiply(sc) : el.getCTM();
  return c ? [c.a, c.b, c.c, c.d, c.e, c.f] : [1, 0, 0, 1, 0, 0];
};
const skip = (el: Element): boolean => SKIP_CLASS.some(c => el.classList.contains(c)) || el.tagName === 'defs' || el.tagName === 'title';
const isText = (el: Element | undefined): el is SVGTextElement => !!el && el.tagName === 'text';

function geomSegs(el: Element): Seg[] | null {
  const g = el as any;
  switch (el.tagName) {
    case 'path': return parsePath(el.getAttribute('d') || '');
    case 'line': return [{ t: 'M', p: [g.x1.baseVal.value, g.y1.baseVal.value] }, { t: 'L', p: [g.x2.baseVal.value, g.y2.baseVal.value] }];
    case 'polyline': case 'polygon': {
      const pts = Array.from(g.points as SVGPointList).map((p: DOMPoint): Pt => [p.x, p.y]);
      if (pts.length < 2) return null;
      const s: Seg[] = pts.map((p, i) => ({ t: i ? 'L' : 'M', p } as Seg));
      if (el.tagName === 'polygon') s.push({ t: 'Z' });
      return s;
    }
    case 'rect': {
      const x = g.x.baseVal.value, y = g.y.baseVal.value, w = g.width.baseVal.value, h = g.height.baseVal.value;
      return [{ t: 'M', p: [x, y] }, { t: 'L', p: [x + w, y] }, { t: 'L', p: [x + w, y + h] }, { t: 'L', p: [x, y + h] }, { t: 'Z' }];
    }
  }
  return null;
}

/** Walks an SVG layer and appends its shapes in paint order. */
export function svgNodes(root: SVGSVGElement, layer: string, out: Node[]): void {
  let n = 0;
  const id = () => `${layer} ${++n}`;
  const walk = (parent: Element, op: number) => {
    const kids = Array.from(parent.children);
    for (let i = 0; i < kids.length; i++) {
      const el = kids[i];
      if (skip(el)) continue;
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      const o = op * num(cs.opacity, 1);
      if (o < 0.03) continue;
      const tag = el.tagName;
      if (tag === 'g' || tag === 'a' || tag === 'svg') { walk(el, o); continue; }
      const m = ctm(el as SVGGraphicsElement), d = decompose(m);
      if (tag === 'text') { const ti = textInfo(el as SVGTextElement, m); if (ti) out.push(textNode(ti, id())); continue; }
      if (tag === 'image') {
        const g = el as SVGImageElement, href = g.href.baseVal || el.getAttribute('href') || '';
        const b = rectBox(g.x.baseVal.value, g.y.baseVal.value, g.width.baseVal.value, g.height.baseVal.value, m);
        if (b && href.startsWith('data:image/')) out.push({ k: 'img', data: href, x: b.x, y: b.y, w: b.w, h: b.h, name: id() });
        continue;
      }
      const line = strokeOf(cs, o, d.s), fill = fillOf(cs, o);
      if (!line && !fill) continue;
      const g = el as any;
      if (tag === 'rect' && d.similar) {
        const x = g.x.baseVal.value, y = g.y.baseVal.value, w = g.width.baseVal.value, h = g.height.baseVal.value, b = rectBox(x, y, w, h, m)!;
        /* label: the texts that follow and sit inside the rect become its text */
        const texts: TextInfo[] = [];
        let j = i + 1;
        while (isText(kids[j])) {
          const ti = textInfo(kids[j] as SVGTextElement, ctm(kids[j] as SVGGraphicsElement));
          if (!ti) { j++; continue; }
          const p = apply(invert(m), apply(ti.m, [ti.x, ti.y]));
          if (p[0] < x - 1 || p[0] > x + w + 1 || p[1] < y || p[1] > y + h + ti.size) break;
          texts.push(ti); j++;
        }
        /* only label boxes take their text: one text per line, a few lines, box hugging the text */
        const label = texts.length > 0 && texts.length <= 6 && new Set(texts.map(t => Math.round(t.y))).size === texts.length
          && w <= Math.max(...texts.map(t => t.w)) + 40 && h <= texts.length * Math.max(...texts.map(t => t.size)) * 1.9 + 8;
        if (label) i = j - 1; else texts.length = 0;
        out.push({ k: 'box', x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot, fill, line, text: texts.length ? mergeTexts(x, y, w, h, m, texts) : undefined, name: id() });
        continue;
      }
      if ((tag === 'circle' || tag === 'ellipse') && d.similar) {
        const cx = g.cx.baseVal.value, cy = g.cy.baseVal.value, rx = tag === 'circle' ? g.r.baseVal.value : g.rx.baseVal.value, ry = tag === 'circle' ? rx : g.ry.baseVal.value;
        const b = rectBox(cx - rx, cy - ry, 2 * rx, 2 * ry, m)!;
        if (rx > 0 && ry > 0) out.push({ k: 'box', x: b.x, y: b.y, w: b.w, h: b.h, rot: b.rot, ellipse: true, fill, line, name: id() });
        continue;
      }
      const segs = geomSegs(el);
      if (segs && segs.length > 1) out.push({ k: 'path', segs: mapSegs(segs, m), fill: segs.some(s => s.t === 'Z') || el.tagName === 'path' ? fill : undefined, line, name: id() });
    }
  };
  const sc = root.getScreenCTM();
  rootInv = sc ? sc.inverse() : null;
  try { walk(root, 1); } finally { rootInv = null; }
}

/** Position of an element on the page, in page pixels. */
function pageRect(el: Element, page: HTMLElement, ps: number) {
  const r = el.getBoundingClientRect(), p = page.getBoundingClientRect();
  return { x: (r.left - p.left) / ps, y: (r.top - p.top) / ps, w: r.width / ps, h: r.height / ps };
}

function htmlStroke(cs: CSSStyleDeclaration, k: number): Stroke | undefined {
  const w = num(cs.borderTopWidth), c = cssColor(cs.borderTopColor);
  if (!w || !c || cs.borderTopStyle === 'none') return undefined;
  return { color: c.hex, width: w * k, dash: 'solid', transparency: Math.round((1 - c.a) * 100) };
}
const htmlFill = (cs: CSSStyleDeclaration): Fill | undefined => { const c = cssColor(cs.backgroundColor); return c ? { color: c.hex, transparency: Math.round((1 - c.a) * 100) } : undefined; };
const htmlRun = (text: string, cs: CSSStyleDeclaration, k: number): Run => ({
  text, color: (cssColor(cs.color) || { hex: '000000' }).hex, size: num(cs.fontSize, 11) * k, bold: +cs.fontWeight >= 600,
  italic: cs.fontStyle === 'italic', font: (cs.fontFamily.split(',')[0] || 'Arial').replace(/["']/g, '').trim(),
});
const htmlAlign = (a: string): Para['align'] => a === 'center' ? 'center' : a === 'right' || a === 'end' ? 'right' : 'left';

function tableNode(t: HTMLTableElement, page: HTMLElement, ps: number, k: number, name: string): Node | null {
  const rows = Array.from(t.rows).filter(r => r.cells.length);
  if (!rows.length) return null;
  const tr = pageRect(t, page, ps);
  /* column edges from every cell */
  const edges: number[] = [];
  const addE = (v: number) => { if (!edges.some(e => Math.abs(e - v) < 1.5)) edges.push(v); };
  for (const r of rows) for (const c of Array.from(r.cells)) { const b = pageRect(c, page, ps); addE(b.x); addE(b.x + b.w); }
  edges.sort((a, b) => a - b);
  const col = (v: number) => edges.findIndex(e => Math.abs(e - v) < 1.5);
  const cells: Cell[][] = rows.map(r => Array.from(r.cells).map(c => {
    const cs = getComputedStyle(c), b = pageRect(c, page, ps), rcs = getComputedStyle(r);
    const bg = cssColor(cs.backgroundColor) || cssColor(rcs.backgroundColor) || cssColor(getComputedStyle(t).backgroundColor);
    return {
      text: (c as HTMLElement).innerText.replace(/\u00a0/g, ' ').trim(), fill: bg ? bg.hex : undefined,
      color: (cssColor(cs.color) || { hex: '000000' }).hex, size: num(cs.fontSize, 10.5) * k, bold: +cs.fontWeight >= 600,
      align: htmlAlign(cs.textAlign), span: Math.max(1, col(b.x + b.w) - col(b.x)), border: htmlStroke(cs, k),
    };
  }));
  const colW = edges.slice(1).map((e, i) => e - edges[i]);
  const rowH = rows.map(r => pageRect(r, page, ps).h);
  return { k: 'table', x: tr.x, y: tr.y, colW, rowH, rows: cells, name };
}

/** A plain text block (TPL, data block, grid label). */
function boxNode(el: HTMLElement, page: HTMLElement, ps: number, k: number, name: string, center = false): Node {
  const r = pageRect(el, page, ps), cs = getComputedStyle(el);
  const lines = el.innerText.replace(/\u00a0/g, ' ').split('\n');
  const paras: Para[] = lines.map(t => ({ runs: [htmlRun(t, cs, k)], align: center ? 'center' : htmlAlign(cs.textAlign) }));
  const lh = cs.lineHeight === 'normal' ? undefined : num(cs.lineHeight) * k;
  const bw = num(cs.borderTopWidth) * k;
  return {
    k: 'box', x: r.x, y: r.y, w: r.w, h: r.h, rot: 0, fill: htmlFill(cs), line: htmlStroke(cs, k), name,
    text: {
      paras, valign: center ? 'middle' : 'top', pitch: lines.length > 1 ? lh : undefined,
      inset: center ? [0, 0, 0, 0] : [num(cs.paddingLeft) * k + bw, num(cs.paddingTop) * k + bw, num(cs.paddingRight) * k + bw, 0],
    },
  };
}

const visible = (el: Element | null): el is HTMLElement => !!el && getComputedStyle(el).display !== 'none' && (el as HTMLElement).offsetParent !== null;

/** Native layers in paint order; raster layers (heat map, coverage fill) come out as pictures. */
const SVG_LAYERS: [string, 'native' | 'raster'][] = [['ogrid', 'native'], ['osua', 'native'], ['ohm', 'raster'], ['ovs', 'raster'], ['opts', 'native']];
const SVG_TOP: [string, 'native' | 'raster'][] = [['oelev', 'native'], ['ovsx', 'native']];
const BLOCK_NAMES: Record<string, string> = { comm: 'Comm card', stack: 'Altitude stack', tpl: 'TPL', wpt: 'WPT table', tgt: 'TGT table', compass: 'Compass rose', data: 'Data block' };

/** Captures the open OAD page. */
export async function capturePage(ps: number): Promise<PageCapture> {
  const page = document.getElementById('page')!, PW = page.offsetWidth, PH = page.offsetHeight, nodes: Node[] = [];
  const slap = document.getElementById('oslap') as unknown as SVGSVGElement;
  if (slap && getComputedStyle(slap).display !== 'none') {
    nodes.push({ k: 'box', x: 0, y: 0, w: PW, h: PH, rot: 0, fill: { color: 'FFFFFF', transparency: 0 }, name: 'Background' });
    svgNodes(slap, 'SLAP', nodes);
    return { w: PW, h: PH, nodes };
  }
  const base = await basePicture(PW, PH);
  if (base) nodes.push({ k: 'img', data: base, x: 0, y: 0, w: PW, h: PH, name: 'Base map', lock: true });
  const layer = async ([id, mode]: [string, 'native' | 'raster']) => {
    const svg = document.getElementById(id) as unknown as SVGSVGElement | null;
    if (!svg || !svg.children.length || getComputedStyle(svg).display === 'none') return;
    if (mode === 'raster') { const p = await svgPicture(svg, PW, PH); if (p) nodes.push({ k: 'img', data: p, x: 0, y: 0, w: PW, h: PH, name: id === 'ohm' ? 'HA heat map' : 'Coverage' }); }
    else svgNodes(svg, id === 'ogrid' ? 'Grid' : id === 'osua' ? 'Restricted area' : id === 'opts' ? 'Overlay' : id === 'oelev' ? 'Shot' : 'Point', nodes);
  };
  for (const l of SVG_LAYERS) await layer(l);
  document.querySelectorAll<HTMLElement>('#labels .gl').forEach((g, i) => nodes.push(boxNode(g, page, ps, 1, `Grid label ${i + 1}`, true)));
  for (const l of SVG_TOP) await layer(l);
  for (const k of Object.keys(BLOCK_NAMES)) {
    const el = document.getElementById('el-' + k);
    if (!visible(el)) continue;
    const sc = el.getBoundingClientRect().width / ps / (el.offsetWidth || 1);
    if (k === 'compass') {
      const svg = el.querySelector('svg'), r = pageRect(el, page, ps);
      const p = svg ? await elementPicture(svg as SVGSVGElement, 4) : null;
      if (p) nodes.push({ k: 'img', data: p, x: r.x, y: r.y, w: r.w, h: r.h, name: BLOCK_NAMES[k], lock: true });
      continue;
    }
    const t = el.querySelector('table');
    const nd = t ? tableNode(t, page, ps, sc, BLOCK_NAMES[k]) : boxNode(el, page, ps, sc, BLOCK_NAMES[k]);
    if (nd) nodes.push(nd);
  }
  return { w: PW, h: PH, nodes };
}
