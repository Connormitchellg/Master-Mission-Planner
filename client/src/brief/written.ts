/* Written brief: the brief deck as a document. Built from the same deck entries and pages as the
   PowerPoint, in the same order, so the two always match. Generic layout until reference examples arrive. */
import type { DeckEntry, Slide } from '../data/types';
import type { Node, Para } from '../export/ir';
import { esc } from '../lib/dom';
import { TPL, PRODUCT_NAMES, type Page } from '../deck/templates';

export interface WSection { title: string; html: string }

const SKIP = new Set(['Title', 'Title bar']);

function parasHtml(ps: Para[]): string {
  let o = '', ul = false;
  for (const p of ps) {
    const t = esc(p.runs.map(r => r.text).join('')).trim();
    if (!t) continue;
    const bold = p.runs.every(r => r.bold || !r.text.trim());
    if (p.bullet) { if (!ul) { o += '<ul>'; ul = true; } o += `<li>${t}</li>`; continue; }
    if (ul) { o += '</ul>'; ul = false; }
    o += bold ? `<h4>${t}</h4>` : `<p>${t}</p>`;
  }
  return o + (ul ? '</ul>' : '');
}

function nodesHtml(nodes: Node[]): string {
  let o = '';
  for (const n of nodes) {
    if (SKIP.has(n.name)) continue;
    if (n.k === 'box' && n.text) o += parasHtml(n.text.paras);
    if (n.k === 'table') {
      const rows = n.rows.filter(r => r.some(c => c.text.trim()));
      if (rows.length) o += `<table>${rows.map((r, i) => `<tr>${r.map(c => { const tg = i === 0 && r.every(x => x.bold) ? 'th' : 'td'; return `<${tg}${c.span > 1 ? ` colspan="${c.span}"` : ''}>${esc(c.text)}</${tg}>`; }).join('')}</tr>`).join('')}</table>`;
    }
  }
  return o;
}

/** One section per deck entry, in deck order. Product slides become numbered figure references. */
export function writtenSections(entries: { entry: DeckEntry; n: number; page: Page }[], slides: Slide[]): WSection[] {
  const out: WSection[] = [];
  let fig = 0, cur: WSection | null = null, curId = '';
  for (const p of entries) {
    const t = TPL[p.entry.t];
    /* the cover is the document title; dividers have no text */
    if (p.entry.t === 'cover' || p.entry.t.endsWith('-div')) continue;
    if (p.entry.id !== curId) {
      curId = p.entry.id;
      cur = { title: t ? t.name : p.entry.t, html: '' };
      out.push(cur);
    }
    if (t && t.product) {
      if (p.page.ph) { cur!.html += `<p class="fig">${esc(PRODUCT_NAMES[t.product])}</p>`; continue; }
      const src = p.entry.src && p.entry.src !== 'all' ? slides.find(s => s.id === p.entry.src) : null;
      const nm = src ? src.name : (p.page.nodes.find(n => n.k === 'box' && n.name === 'Title') as Extract<Node, { k: 'box' }> | undefined)?.text?.paras.map(x => x.runs.map(r => r.text).join('')).join(' ') || PRODUCT_NAMES[t.product];
      cur!.html += `<p class="fig">Figure ${++fig}. ${esc(nm)}</p>`;
      continue;
    }
    cur!.html += nodesHtml(p.page.nodes);
  }
  return out;
}
