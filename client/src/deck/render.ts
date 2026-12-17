/* Draws slide shapes (page pixels) as HTML for the PowerPoint page: the same shapes the exported file gets. */
import type { Node, Para, Stroke, Fill } from '../export/ir';
import { esc } from '../lib/dom';

const rgba = (c: string, tr = 0) => `rgba(${parseInt(c.slice(0, 2), 16)},${parseInt(c.slice(2, 4), 16)},${parseInt(c.slice(4, 6), 16)},${(100 - tr) / 100})`;
const fillCss = (f?: Fill) => f ? `background:${rgba(f.color, f.transparency)};` : '';
const lineCss = (s?: Stroke) => s ? `border:${Math.max(0.5, s.width)}px ${s.dash === 'solid' ? 'solid' : s.dash === 'sysDot' ? 'dotted' : 'dashed'} ${rgba(s.color, s.transparency)};` : '';

function parasHtml(ps: Para[], pitch?: number): string {
  return ps.map(p => {
    const runs = p.runs.map(r => `<span style="font:${r.italic ? 'italic ' : ''}${r.bold ? 700 : 400} ${r.size.toFixed(2)}px ${r.font || 'Arial'},Helvetica,sans-serif;color:#${r.color};${r.underline ? 'text-decoration:underline;' : ''}${r.highlight ? `background:#${r.highlight};` : ''}">${esc(r.text) || '&#8203;'}</span>`).join('');
    const sz = Math.max(...p.runs.map(r => r.size), 1);
    return `<p style="font:400 ${sz.toFixed(2)}px Arial,Helvetica,sans-serif;margin:0 0 ${p.after || 0}px ${p.bullet ? sz * 1.1 : 0}px;text-align:${p.align};${pitch ? `line-height:${pitch}px;` : 'line-height:1.2;'}${p.bullet ? 'display:list-item;list-style:disc outside;' : ''}">${runs}</p>`;
  }).join('');
}

function pathHtml(n: Extract<Node, { k: 'path' }>): string {
  const d = n.segs.map(s => s.t === 'Z' ? 'Z' : s.t === 'Q' ? `Q${s.c[0]} ${s.c[1]} ${s.p[0]} ${s.p[1]}` : s.t === 'C' ? `C${s.c1[0]} ${s.c1[1]} ${s.c2[0]} ${s.c2[1]} ${s.p[0]} ${s.p[1]}` : `${s.t}${s.p[0]} ${s.p[1]}`).join('');
  const l = n.line, f = n.fill;
  const dash = l && l.dash !== 'solid' ? ` stroke-dasharray="${l.dash === 'sysDot' ? `${l.width} ${l.width}` : l.dash === 'sysDash' ? `${3 * l.width} ${l.width}` : l.dash === 'dash' ? `${4 * l.width} ${3 * l.width}` : `${8 * l.width} ${3 * l.width}`}"` : '';
  return `<path d="${d}" fill="${f ? '#' + f.color : 'none'}" fill-opacity="${f ? (100 - f.transparency) / 100 : 0}" stroke="${l ? '#' + l.color : 'none'}" stroke-opacity="${l ? (100 - l.transparency) / 100 : 0}" stroke-width="${l ? l.width : 0}"${dash}/>`;
}

/** HTML for one page. Boxes tied to a field carry data-edit. */
export function pageHtml(nodes: Node[], w: number, h: number): string {
  let o = '', svg = '';
  const flushSvg = () => { if (svg) { o += `<svg class="pg-svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${svg}</svg>`; svg = ''; } };
  for (const n of nodes) {
    if (n.k === 'path') { svg += pathHtml(n); continue; }
    flushSvg();
    if (n.k === 'img') { o += `<img src="${n.data}" style="position:absolute;left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px" alt="">`; continue; }
    if (n.k === 'box') {
      const t = n.text;
      const st = `position:absolute;left:${n.x}px;top:${n.y}px;width:${n.w}px;height:${n.h}px;box-sizing:border-box;${fillCss(n.fill)}${lineCss(n.line)}${n.ellipse ? 'border-radius:50%;' : ''}${n.rot ? `transform:rotate(${n.rot}deg);` : ''}`
        + (t ? `display:flex;flex-direction:column;justify-content:${t.valign === 'middle' ? 'center' : t.valign === 'bottom' ? 'flex-end' : 'flex-start'};padding:${t.inset[1]}px ${t.inset[2]}px ${t.inset[3]}px ${t.inset[0]}px;white-space:${t.wrap ? 'pre-wrap' : 'pre'};overflow:visible;` : '');
      o += `<div class="pg-box${n.edit ? ' pg-edit' : ''}"${n.edit ? ` data-edit="${esc(n.edit)}"` : ''} style="${st}">${t ? `<div>${parasHtml(t.paras, t.pitch)}</div>` : ''}</div>`;
      continue;
    }
    let cols = '';
    for (const c of n.colW) cols += `<col style="width:${c}px">`;
    const body = n.rows.map((r, i) => `<tr style="height:${n.rowH[i]}px">${r.map(c => `<td${c.span > 1 ? ` colspan="${c.span}"` : ''} style="${c.fill ? `background:#${c.fill};` : ''}color:#${c.color};font:${c.bold ? 700 : 400} ${c.size.toFixed(2)}px Arial,Helvetica,sans-serif;text-align:${c.align};vertical-align:${c.valign || 'middle'};${c.border ? `border:${Math.max(0.5, c.border.width)}px solid #${c.border.color};` : ''}padding:0 3px;white-space:pre-wrap;line-height:1.15">${esc(c.text)}</td>`).join('')}</tr>`).join('');
    o += `<table class="pg-tbl" style="position:absolute;left:${n.x}px;top:${n.y}px;width:${n.colW.reduce((a, b) => a + b, 0)}px;border-collapse:collapse;table-layout:fixed">${cols}${body}</table>`;
  }
  flushSvg();
  return o;
}
