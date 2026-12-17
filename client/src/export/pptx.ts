/* Writes captured pages and brief slides with PptxGenJS: native shapes, text and tables; pictures only for base layers. */
import type PptxGenJS from 'pptxgenjs';
import type { Seg } from '../analysis/svgpath';
import { segBounds } from '../analysis/svgpath';
import type { Node, PageCapture, Stroke, Fill, TextBlock } from './ir';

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
        breakLine: ri === p.runs.length - 1 && pi < t.paras.length - 1,
      },
    }));
  });
  const [l, tp, rt, b] = t.inset.map(v => Math.max(0, v * k.pt));
  return { runs, opts: { margin: [l, rt, b, tp] as [number, number, number, number], valign: t.valign, lineSpacing: t.pitch ? Math.round(t.pitch * k.pt * 10) / 10 : undefined, wrap: false, fit: 'none' as const } };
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
      colspan: c.span > 1 ? c.span : undefined, fill: c.fill ? { color: c.fill } : undefined, color: c.color, bold: c.bold, align: c.align, valign: 'middle' as const,
      fontSize: Math.round(c.size * k.pt * 10) / 10, fontFace: 'Arial', margin: [0, 0.03, 0, 0.03] as [number, number, number, number],
      border: c.border ? { type: 'solid' as const, pt: Math.max(0.25, c.border.width * k.pt), color: c.border.color } : { type: 'none' as const },
    },
  })));
  s.addTable(rows, { x: n.x * k.i, y: n.y * k.i, colW: n.colW.map(v => v * k.i), rowH: n.rowH.map(v => v * k.i), objectName: n.name } as any);
}

/** Adds a captured page as a full-bleed slide. */
export function addCaptured(pres: PptxGenJS, cap: PageCapture, name: string, notes?: string): void {
  const s = pres.addSlide({ masterName: 'PRODUCT' });
  const i = SW / cap.w, k: Scale = { i, pt: i * 72 };
  for (const n of cap.nodes) addNode(pres, s, n, k);
  if (notes) s.addNotes(notes);
  void name;
}

/** Slide layouts: titled content, full-bleed product, cover, section divider. */
export function defineLayouts(pres: PptxGenJS): void {
  pres.defineSlideMaster({
    title: 'TITLED', background: { color: 'FFFFFF' },
    objects: [
      { rect: { x: 0, y: 0.9, w: SW, h: 0.14, fill: { color: '000000' } } },
      { placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 0.15, w: 9, h: 0.7, fontFace: 'Arial', fontSize: 26, bold: true, color: '000000', align: 'center', valign: 'middle' }, text: '' } },
      { placeholder: { options: { name: 'body', type: 'body', x: 0.5, y: 1.3, w: 9, h: 5.8, fontFace: 'Arial', fontSize: 14, color: '000000', valign: 'top' }, text: '' } },
    ],
    slideNumber: { x: 9.3, y: 7.1, w: 0.5, h: 0.3, fontFace: 'Arial', fontSize: 9, color: '595959', align: 'right' },
  });
  pres.defineSlideMaster({ title: 'PRODUCT', background: { color: 'FFFFFF' }, objects: [] });
  pres.defineSlideMaster({
    title: 'COVER', background: { color: 'FFFFFF' },
    objects: [
      { placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 2.3, w: 9, h: 1.2, fontFace: 'Arial', fontSize: 32, bold: true, color: '000000', align: 'center', valign: 'middle' }, text: '' } },
      { placeholder: { options: { name: 'body', type: 'body', x: 1, y: 3.6, w: 8, h: 2.6, fontFace: 'Arial', fontSize: 18, bold: true, color: '000000', align: 'center', valign: 'top' }, text: '' } },
    ],
  });
  pres.defineSlideMaster({
    title: 'DIVIDER', background: { color: '000000' },
    objects: [{ placeholder: { options: { name: 'title', type: 'title', x: 0.5, y: 3.1, w: 9, h: 1.3, fontFace: 'Arial', fontSize: 30, bold: true, color: 'FF0000', align: 'center', valign: 'middle' }, text: '' } }],
  });
}

export interface TableSpec { head: string[]; rows: string[][]; colW?: number[]; y?: number }

/** A titled slide with optional label lines and a native table. */
export function addTitled(pres: PptxGenJS, title: string, opt: { labels?: string[]; table?: TableSpec; body?: string[] } = {}): Slide {
  const s = pres.addSlide({ masterName: 'TITLED' });
  s.addText(title, { placeholder: 'title' });
  if (opt.body && opt.body.length) s.addText(opt.body.map((t, i) => ({ text: t, options: { bullet: true, breakLine: i < opt.body!.length - 1 } })), { placeholder: 'body' });
  if (opt.labels && opt.labels.length) {
    s.addText(opt.labels.map((t, i) => ({ text: t, options: { bold: true, underline: { style: 'sng' as const }, breakLine: i < opt.labels!.length - 1, paraSpaceAfter: 60 } })),
      { x: 0.5, y: 1.3, w: 9, h: 5.8, fontFace: 'Arial', fontSize: 16, color: '000000', valign: 'top', isTextBox: true, objectName: 'Fields' });
  }
  if (opt.table) {
    const t = opt.table, n = t.head.length, colW = t.colW || Array(n).fill(9 / n);
    const head = t.head.map(h => ({ text: h, options: { bold: true, color: 'FFFFFF', fill: { color: '000000' }, align: 'center' as const } }));
    const body = (t.rows.length ? t.rows : [Array(n).fill('')]).map(r => r.map(v => ({ text: v, options: { align: 'center' as const } })));
    s.addTable([head, ...body], {
      x: 0.5, y: t.y ?? 1.4, w: colW.reduce((a, b) => a + b, 0), colW, fontFace: 'Arial', fontSize: 11, color: '000000', valign: 'middle',
      border: { type: 'solid', pt: 0.75, color: '000000' }, rowH: 0.35, objectName: 'Table',
    } as any);
  }
  return s;
}

export function addCover(pres: PptxGenJS, title: string, lines: string[]): void {
  const s = pres.addSlide({ masterName: 'COVER' });
  s.addText(title, { placeholder: 'title' });
  s.addText(lines.filter(Boolean).map((t, i, a) => ({ text: t, options: { breakLine: i < a.length - 1 } })), { placeholder: 'body' });
}

export function addDivider(pres: PptxGenJS, title: string): void {
  const s = pres.addSlide({ masterName: 'DIVIDER' });
  s.addText(title, { placeholder: 'title' });
}
