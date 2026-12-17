/* Word (.docx) export and import of the brief data template.

   The document is brief-like and two-column. Every fill spot is a content control tagged with its
   template id, so a person or an AI can fill it in Word and the import reads it back by tag:
     f:<fieldId>          a field (paragraphs become lines)
     l:<listId>           a repeating section holding a list
     i:<itemId>           one repeating item (empty id = new item)
     c:<colId>            a cell of that item
   Untagged text is ignored on import. Blank entries are dropped, except comm card and altitude stack
   rows, which keep their blank rows. No DOM use on export; import takes a parsed XML document. */
import { strToU8, strFromU8, zipSync, unzipSync } from 'fflate';
import type { Scope } from '../data/types';
import {
  BRIEF, LISTS, FIELDS, isList, getField, setField, listItems, getCell, setCell, addItem, removeItem, itemId,
  type FieldDef, type Item, type ListDef,
} from '../data/brief';
import type { LatLon } from '../lib/mgrs';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const W15_NS = 'http://schemas.microsoft.com/office/word/2012/wordml';

const x = (s: string): string => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

/** Paragraphs for a (possibly multi-line) value. */
function paras(v: string, style?: string): string {
  const ps = style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : '';
  const lines = v.split('\n');
  return lines.map(l => `<w:p>${ps}${l ? `<w:r><w:t xml:space="preserve">${x(l)}</w:t></w:r>` : ''}</w:p>`).join('');
}

function sdt(tag: string, alias: string, content: string, extra = ''): string {
  return `<w:sdt><w:sdtPr><w:alias w:val="${x(alias)}"/><w:tag w:val="${x(tag)}"/>${extra}</w:sdtPr><w:sdtContent>${content}</w:sdtContent></w:sdt>`;
}

const label = (t: string): string => `<w:p><w:pPr><w:pStyle w:val="FieldLabel"/></w:pPr><w:r><w:t xml:space="preserve">${x(t)}</w:t></w:r></w:p>`;

function fieldXml(sc: Scope, f: FieldDef): string {
  return label(f.label) + sdt('f:' + f.id, f.label, paras(getField(sc, f), 'FieldBox'));
}

const CELL_BORDER = '<w:tcBorders><w:top w:val="single" w:sz="4" w:color="999999"/><w:left w:val="single" w:sz="4" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:color="999999"/><w:right w:val="single" w:sz="4" w:color="999999"/></w:tcBorders>';

/** One list item: a small label / value table inside a repeating section item. */
function itemXml(sc: Scope, L: ListDef, it: Item | null, id: string, n: number): string {
  const rows = L.cols.map(c => {
    const v = it ? getCell(L, it, c, sc) : '';
    return `<w:tr><w:tc><w:tcPr><w:tcW w:w="1350" w:type="dxa"/>${CELL_BORDER}<w:shd w:val="clear" w:color="auto" w:fill="E6E6E6"/></w:tcPr>${label(c.label)}</w:tc>`
      + `<w:tc><w:tcPr><w:tcW w:w="3550" w:type="dxa"/>${CELL_BORDER}</w:tcPr>${sdt('c:' + c.id, c.label, paras(v, 'FieldValue'))}</w:tc></w:tr>`;
  }).join('');
  const head = `<w:p><w:pPr><w:pStyle w:val="ItemHead"/></w:pPr><w:r><w:t xml:space="preserve">${x(L.item.toUpperCase())} ${n}</w:t></w:r></w:p>`;
  const tbl = `<w:tbl><w:tblPr><w:tblW w:w="4900" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="60" w:type="dxa"/><w:right w:w="60" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="1350"/><w:gridCol w:w="3550"/></w:tblGrid>${rows}</w:tbl>`;
  return sdt('i:' + id, L.item, head + tbl + '<w:p><w:pPr><w:spacing w:after="60"/></w:pPr></w:p>', '<w15:repeatingSectionItem/>');
}

function listXml(sc: Scope, L: ListDef): string {
  const its = listItems(sc, L);
  const body = its.length ? its.map((it, i) => itemXml(sc, L, it, Array.isArray(it) ? '' : itemId(sc, L, it), i + 1)).join('') : itemXml(sc, L, null, '', 1);
  return `<w:p><w:pPr><w:pStyle w:val="ListHead"/></w:pPr><w:r><w:t xml:space="preserve">${x(L.label)}</w:t></w:r></w:p>`
    + sdt('l:' + L.id, L.label, body, `<w15:repeatingSection><w15:sectionTitle w15:val="${x(L.item)}"/></w15:repeatingSection>`);
}

function documentXml(sc: Scope, title: string): string {
  let body = `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">${x(title)}</w:t></w:r></w:p>`
    + `<w:p><w:pPr><w:pStyle w:val="Note"/></w:pPr><w:r><w:t xml:space="preserve">Fill the boxes. Use the + at the end of a list entry to add another. Grids in MGRS. Times HHMM.</w:t></w:r></w:p>`
    + `<w:p><w:pPr><w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/><w:cols w:space="360"/></w:sectPr></w:pPr></w:p>`;
  for (const s of BRIEF) {
    body += `<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t xml:space="preserve">${x(s.title)}</w:t></w:r></w:p>`;
    for (const it of s.items) body += isList(it) ? listXml(sc, it) : fieldXml(sc, it);
  }
  body += `<w:sectPr><w:type w:val="continuous"/><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="720" w:bottom="720" w:left="720" w:header="360" w:footer="360" w:gutter="0"/><w:cols w:num="2" w:space="360"/></w:sectPr>`;
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document xmlns:w="${W_NS}" xmlns:w15="${W15_NS}" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" mc:Ignorable="w15"><w:body>${body}</w:body></w:document>`;
}

const STYLES = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:styles xmlns:w="${W_NS}">
<w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/><w:sz w:val="17"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="0" w:line="240" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="60"/></w:pPr><w:rPr><w:b/><w:sz w:val="30"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Note"><w:name w:val="Note"/><w:basedOn w:val="Normal"/><w:pPr><w:jc w:val="center"/><w:spacing w:after="120"/></w:pPr><w:rPr><w:i/><w:color w:val="555555"/><w:sz w:val="16"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:shd w:val="clear" w:color="auto" w:fill="000000"/><w:spacing w:before="160" w:after="80"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:color w:val="FFFFFF"/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ListHead"><w:name w:val="List Head"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="000000"/></w:pBdr><w:spacing w:before="100" w:after="40"/></w:pPr><w:rPr><w:b/><w:sz w:val="18"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="ItemHead"><w:name w:val="Item Head"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="40" w:after="20"/></w:pPr><w:rPr><w:b/><w:color w:val="555555"/><w:sz w:val="14"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="FieldLabel"><w:name w:val="Field Label"/><w:basedOn w:val="Normal"/><w:pPr><w:keepNext/><w:spacing w:before="60"/></w:pPr><w:rPr><w:b/><w:color w:val="444444"/><w:sz w:val="15"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="FieldValue"><w:name w:val="Field Value"/><w:basedOn w:val="Normal"/></w:style>
<w:style w:type="paragraph" w:styleId="FieldBox"><w:name w:val="Field Box"/><w:basedOn w:val="Normal"/><w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="1" w:color="999999"/><w:left w:val="single" w:sz="4" w:space="4" w:color="999999"/><w:bottom w:val="single" w:sz="4" w:space="1" w:color="999999"/><w:right w:val="single" w:sz="4" w:space="4" w:color="999999"/></w:pBdr><w:ind w:left="90" w:right="90"/></w:pPr></w:style>
</w:styles>`;

const CT = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>`;
const RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`;
const DOC_RELS = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`;

/** The mission's brief data as a .docx file. */
export function exportDocx(sc: Scope, title: string): Uint8Array {
  return zipSync({
    '[Content_Types].xml': strToU8(CT),
    '_rels/.rels': strToU8(RELS),
    'word/document.xml': strToU8(documentXml(sc, title)),
    'word/_rels/document.xml.rels': strToU8(DOC_RELS),
    'word/styles.xml': strToU8(STYLES),
  });
}

/** word/document.xml of a .docx file. */
export function docxXml(bytes: Uint8Array): string {
  const files = unzipSync(bytes, { filter: f => f.name === 'word/document.xml' });
  const d = files['word/document.xml'];
  if (!d) throw new Error('Not a Word document');
  return strFromU8(d);
}

/* ---------------- import ---------------- */

type El = Element;
const kids = (e: El, ns: string, name: string): El[] => Array.from(e.childNodes).filter((n): n is El => n.nodeType === 1 && (n as El).localName === name && (n as El).namespaceURI === ns);
const tagOf = (sd: El): string => {
  const pr = kids(sd, W_NS, 'sdtPr')[0], t = pr && kids(pr, W_NS, 'tag')[0];
  return t ? (t.getAttributeNS(W_NS, 'val') || t.getAttribute('w:val') || '') : '';
};
const contentOf = (sd: El): El | null => kids(sd, W_NS, 'sdtContent')[0] || null;

/** All tagged content controls under e, not descending into a match. */
function findSdts(e: El, pre: string, out: El[] = []): El[] {
  for (const n of Array.from(e.childNodes)) {
    if (n.nodeType !== 1) continue;
    const c = n as El;
    if (c.localName === 'sdt' && c.namespaceURI === W_NS && tagOf(c).startsWith(pre)) { out.push(c); continue; }
    findSdts(c, pre, out);
  }
  return out;
}

/** Text of a content control: one line per paragraph. */
function textOf(sd: El): string {
  const c = contentOf(sd);
  if (!c) return '';
  const lines: string[] = [];
  const walkP = (p: El): string => {
    let s = '';
    const rec = (e: El) => {
      for (const n of Array.from(e.childNodes)) {
        if (n.nodeType !== 1) continue;
        const k = n as El;
        if (k.namespaceURI === W_NS && k.localName === 't') s += k.textContent || '';
        else if (k.namespaceURI === W_NS && k.localName === 'tab') s += '\t';
        else if (k.namespaceURI === W_NS && (k.localName === 'br' || k.localName === 'cr')) s += '\n';
        else if (k.namespaceURI === W_NS && (k.localName === 'pPr' || k.localName === 'rPr' || k.localName === 'delText')) continue;
        else rec(k);
      }
    };
    rec(p);
    return s;
  };
  const rec = (e: El) => {
    for (const n of Array.from(e.childNodes)) {
      if (n.nodeType !== 1) continue;
      const k = n as El;
      if (k.namespaceURI === W_NS && k.localName === 'p') lines.push(walkP(k));
      else rec(k);
    }
  };
  if (kids(c, W_NS, 'p').length || kids(c, W_NS, 'sdt').length || kids(c, W_NS, 'tbl').length) rec(c);
  else lines.push(walkP(c)); /* inline (run-level) content */
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.join('\n').replace(/[ \t]+$/gm, '');
}

export interface ParsedDocx {
  fields: Record<string, string>;
  lists: Record<string, Array<{ id: string; cells: Record<string, string> }>>;
}

/** Reads every tagged field and list out of a parsed document.xml. */
export function parseDocx(doc: Document): ParsedDocx {
  const root = doc.documentElement as El, out: ParsedDocx = { fields: {}, lists: {} };
  for (const sd of findSdts(root, 'f:')) { const id = tagOf(sd).slice(2); if (FIELDS[id]) out.fields[id] = textOf(sd); }
  for (const sd of findSdts(root, 'l:')) {
    const id = tagOf(sd).slice(2);
    if (!LISTS[id]) continue;
    const items = findSdts(contentOf(sd) || sd, 'i:').map(it => {
      const cells: Record<string, string> = {};
      for (const c of findSdts(contentOf(it) || it, 'c:')) cells[tagOf(c).slice(2)] = textOf(c);
      return { id: tagOf(it).slice(2), cells };
    });
    out.lists[id] = items;
  }
  return out;
}

export interface ApplyResult { fields: number; items: number; errors: string[]; moved: Item[] }

/** Writes parsed values into the scope. Lists in the file replace the scope's lists: items keep their
    ids where the file still has them, new items are added, items missing from the file are removed. */
export function applyDocx(sc: Scope, p: ParsedDocx, near: LatLon | null, newId: () => string): ApplyResult {
  const res: ApplyResult = { fields: 0, items: 0, errors: [], moved: [] }, made = new Set<Item>();
  for (const [id, v] of Object.entries(p.fields)) {
    const f = FIELDS[id];
    if (getField(sc, f) !== v) { setField(sc, f, v); res.fields++; }
  }
  for (const [id, rows] of Object.entries(p.lists)) {
    const L = LISTS[id];
    if (L.src.k === 'grid') {
      const arr = sc[L.src.key] as string[][];
      arr.length = 0;
      for (const r of rows) arr.push(L.cols.map(c => r.cells[c.id] || ''));
      res.items += rows.length;
      continue;
    }
    const old = listItems(sc, L).slice(), used = new Set<Item>();
    for (const r of rows.filter(q => Object.values(q.cells).some(v => v.trim()))) {
      let it = old.find(o => !used.has(o) && r.id && itemId(sc, L, o) === r.id);
      if (!it) it = addItem(sc, L, newId());
      used.add(it);
      for (const c of L.cols) {
        const v = r.cells[c.id];
        if (v === undefined || getCell(L, it, c, sc) === v) continue;
        const s = setCell(L, it, c, v, near, sc, newId);
        if (s.made) for (const m of s.made) { res.moved.push(m); made.add(m); }
        if (!s.ok) res.errors.push(`${L.label}: ${s.err || v}`);
        if (s.moved && L.src.k === 'points') res.moved.push(it);
      }
      res.items++;
    }
    for (const o of old) if (!used.has(o) && !made.has(o)) removeItem(sc, L, o);
  }
  return res;
}
