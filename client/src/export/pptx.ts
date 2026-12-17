/* Writes captured pages and brief slides with PptxGenJS: native shapes, text and tables; pictures only for base layers. */
import type PptxGenJS from 'pptxgenjs';
import type { Seg } from '../analysis/svgpath';
import { segBounds } from '../analysis/svgpath';
import type { Node, Stroke, Fill, TextBlock } from './ir';

export const SW = 10, SH = 7.5;
type Slide = PptxGenJS.Slide;

/** Page pixel to inches and points for a captured page. */
interface Scale { i: number; pt: number }

const line = (s: Stroke | undefined, k: Scale) => s ? { color: s.color, width: Math.max(0.25, s.width * k.pt), dashType: s.dash, transparency: s.transparency || undefined } : undefined;
const fill = (f: Fill | undefined) => f ? { color: f.color, transparency: f.transparency || undefined } : undefined;
const r3 = (v: number) => Math.round(v * 1000) / 1000;

function textProps(t: TextBlock, k: Scale) {
  const runs: PptxGenJS.TextProps[] = [];
  t.paras.forEach((p, pi) => {
    p.runs.forEach((r, ri) => runs.push({
      text: r.text,
      options: {
        color: r.color, fontSize: Math.max(1, Math.round(r.size * k.pt * 10) / 10), bold: r.bold, italic: r.italic, underline: r.underline ? { style: 'sng' } : undefined, fontFace: r.font || 'Arial', align: p.align,
        highlight: r.highlight, bullet: p.bullet ? true : undefined, paraSpaceAfter: p.after ? Math.round(p.after * k.pt * 10) / 10 : undefined,
        breakLine: ri === p.runs.length - 1 && pi < t.paras.length - 1,
      },
    }));
  });
  const [l, tp, rt, b] = t.inset.map(v => Math.max(0, v * k.pt));
  return { runs, opts: { margin: [l, rt, b, tp] as [number, number, number, number], valign: t.valign, lineSpacing: t.pitch ? Math.round(t.pitch * k.pt * 10) / 10 : undefined, wrap: !!t.wrap, fit: 'none' as const } };
}

function pathPoints(segs: Seg[], x0: number, y0: number, k: Scale) {
  const P = (p: [number, number]) => ({ x: r3((p[0] - x0) * k.i), y: r3((p[1] - y0) * k.i) });
  const pts: any[] = [];
  for (const s of segs) {
    if (s.t === 'Z') pts.push({ close: true });
    else if (s.t === 'M') pts.push({ ...P(s.p), moveTo: true });
    else if (s.t === 'L') pts.push(P(s.p));
    else if (s.t === 'Q') { const c = P(s.c); pts.push({ ...P(s.p), curve: { type: 'quadratic', x1: c.x, y1: c.y } }); }
    else { const a = P(s.c1), b = P(s.c2); pts.push({ ...P(s.p), curve: { type: 'cubic', x1: a.x, y1: a.y, x2: b.x, y2: b.y } }); }
  }
  return pts;
}

function addNode(pres: PptxGenJS, s: Slide, n: Node, k: Scale): void {
  if (n.k === 'img') {
    s.addImage({ data: n.data, x: n.x * k.i, y: n.y * k.i, w: n.w * k.i, h: n.h * k.i, altText: n.name, objectName: n.name } as any);
    return;
  }
  if (n.k === 'path') {
    const b = segBounds(n.segs);
    if (!b) return;
    const w = Math.max(b.w * k.i, 0.002), h = Math.max(b.h * k.i, 0.002);
    s.addShape('custGeom' as any, { x: b.x * k.i, y: b.y * k.i, w, h, points: pathPoints(n.segs, b.x, b.y, k), fill: fill(n.fill), line: line(n.line, k) ?? { type: 'none' } as any, objectName: n.name });
    return;
  }
  if (n.k === 'box') {
    const o: any = { x: n.x * k.i, y: n.y * k.i, w: Math.max(n.w * k.i, 0.01), h: Math.max(n.h * k.i, 0.01), rotate: n.rot ? Math.round(n.rot * 100) / 100 : undefined, objectName: n.name };
    o.fill = fill(n.fill);
    o.line = line(n.line, k) ?? { type: 'none' };
    if (n.text) {
      const t = textProps(n.text, k);
      s.addText(t.runs, { ...o, ...t.opts, shape: n.ellipse ? pres.ShapeType.ellipse : pres.ShapeType.rect, isTextBox: !n.fill && !n.line });
    } else s.addShape(n.ellipse ? pres.ShapeType.ellipse : pres.ShapeType.rect, o);
    return;
  }
  /* table: one PowerPoint table, cell styles as drawn */
  const rows = n.rows.map(r => r.map(c => ({
    text: c.text,
    options: {
      colspan: c.span > 1 ? c.span : undefined, fill: c.fill ? { color: c.fill } : undefined, color: c.color, bold: c.bold, align: c.align, valign: (c.valign || 'middle') as 'top' | 'middle',
      fontSize: Math.round(c.size * k.pt * 10) / 10, fontFace: 'Arial', margin: [0, 0.03, 0, 0.03] as [number, number, number, number],
      border: c.border ? { type: 'solid' as const, pt: Math.max(0.25, c.border.width * k.pt), color: c.border.color } : { type: 'none' as const },
    },
  })));
  s.addTable(rows, { x: n.x * k.i, y: n.y * k.i, colW: n.colW.map(v => v * k.i), rowH: n.rowH.map(v => v * k.i), objectName: n.name } as any);
}

/** Adds one page of shapes as a slide. */
export function addPage(pres: PptxGenJS, nodes: Node[], w: number, notes?: string): void {
  const s = pres.addSlide({ masterName: 'BLANK' });
  const i = SW / w, k: Scale = { i, pt: i * 72 };
  for (const n of nodes) addNode(pres, s, n, k);
  if (notes) s.addNotes(notes);
}

export function defineLayouts(pres: PptxGenJS): void {
  pres.defineSlideMaster({ title: 'BLANK', background: { color: 'FFFFFF' }, objects: [] });
}
