import { describe, expect, it } from 'vitest';
import { DOMParser } from '@xmldom/xmldom';
import { exportDocx, docxXml, parseDocx, applyDocx } from '../client/src/io/docx';
import { LISTS, FIELDS, addItem, setCell, setField, listItems } from '../client/src/data/brief';
import type { OverlayPoint, Scope } from '../client/src/data/types';

const scope = (): Scope => ({
  id: 'x', comm: [['A3*', 'DASC', 'BLACKLIST', 'F914', 'BOLT']], stack: [['', '']], tpl: 'TPL', data: { oca: '', zoom: '', cntr: '', bingo: '', ver: '' },
  points: [], lines: [], els: {}, vis: {}, pw: 6, pt: 8, cint: 50, cidx: 5, mvOver: false, mvVal: '', obase: 'contour', slides: [], slide: null,
});
const NEAR: [number, number] = [33.07, -117.44];
const parse = (bytes: Uint8Array) => parseDocx(new DOMParser().parseFromString(docxXml(bytes), 'application/xml') as unknown as Document);
let n = 0;
const id = () => 'n' + ++n;

/** Replaces the text of one tagged control in document.xml (what a person or an AI does in Word). */
function fill(xml: string, tag: string, value: string, nth = 0): string {
  let i = -1;
  for (let k = 0; k <= nth; k++) i = xml.indexOf(`<w:tag w:val="${tag}"/>`, i + 1);
  const a = xml.indexOf('<w:sdtContent>', i) + 14, b = xml.indexOf('</w:sdtContent>', a);
  return xml.slice(0, a) + value.split('\n').map(l => `<w:p><w:r><w:t>${l}</w:t></w:r></w:p>`).join('') + xml.slice(b);
}

describe('Word export and import', () => {
  it('round-trips fields, data rows, ACMs and the comm plan', () => {
    const sc = scope();
    setField(sc, FIELDS.general, 'Line one\nLine two');
    setField(sc, FIELDS.bingo, '900');
    const t = addItem(sc, LISTS.threats, 't1');
    setCell(LISTS.threats, t, LISTS.threats.cols[0], 'SA-8', NEAR);
    const a = addItem(sc, LISTS.acms, 'a1') as OverlayPoint;
    setCell(LISTS.acms, a, LISTS.acms.cols.find(c => c.id === 'grid')!, 'MS 605 605', NEAR);
    setCell(LISTS.acms, a, LISTS.acms.cols.find(c => c.id === 'name')!, 'HA TIGER', NEAR);

    const p = parse(exportDocx(sc, 'Mission 1'));
    expect(p.fields.general).toBe('Line one\nLine two');
    expect(p.fields.bingo).toBe('900');
    expect(p.lists.threats).toEqual([{ id: 't1', cells: { sys: 'SA-8' } }].map(r => ({ ...r, cells: { ...r.cells, type: '', grid: '', rng: '', cap: '', cm: '', lvl: '' } })));
    expect(p.lists.acms[0].id).toBe('a1');
    expect(p.lists.acms[0].cells.name).toBe('HA TIGER');
    expect(p.lists.comm[0].cells).toEqual({ 0: 'A3*', 1: 'DASC', 2: 'BLACKLIST', 3: 'F914', 4: 'BOLT' });
    expect(p.lists.timeline.every(r => Object.values(r.cells).every(v => !v))).toBe(true);

    /* applying the unchanged file changes nothing */
    const before = JSON.stringify(sc);
    const r = applyDocx(sc, p, NEAR, id);
    expect(r.errors).toEqual([]);
    expect(r.fields).toBe(0);
    expect(JSON.stringify(sc)).toBe(before);
  });

  it('reads values filled in Word, adds new entries and drops removed ones', () => {
    const sc = scope();
    const a = addItem(sc, LISTS.acms, 'a1') as OverlayPoint;
    setCell(LISTS.acms, a, LISTS.acms.cols.find(c => c.id === 'grid')!, 'MS 605 605', NEAR);
    let xml = docxXml(exportDocx(sc, 'M'));
    xml = fill(xml, 'f:statement', 'Destroy enemy armor');
    xml = fill(xml, 'c:sys', 'ZSU-23-4');         /* the blank threat entry */
    xml = fill(xml, 'c:grid', '11S MS 59000 59500', 0); /* first c:grid in document order: enemy list blank item */
    const cut = (s: string, tag: string) => { const i = s.indexOf(`<w:tag w:val="${tag}"/>`); const st = s.lastIndexOf('<w:sdt>', s.lastIndexOf('<w:sdtPr>', i)); let d = 0, k = st; do { const o = s.indexOf('<w:sdt>', k + 1), c = s.indexOf('</w:sdt>', k + 1); if (o !== -1 && o < c) { d++; k = o; } else { d--; k = c; } } while (d >= 0); return s.slice(0, st) + s.slice(k + 8); };
    xml = cut(xml, 'i:a1'); /* ACM deleted in Word */
    const p = parseDocx(new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document);
    const r = applyDocx(sc, p, NEAR, id);
    expect(r.errors).toEqual([]);
    expect(sc.brief!.statement).toBe('Destroy enemy armor');
    expect(listItems(sc, LISTS.threats).map((t: any) => t.sys)).toEqual(['ZSU-23-4']);
    expect((listItems(sc, LISTS.enemy)[0] as any).grid).toBe('11S MS 5900 5950');
    expect(listItems(sc, LISTS.acms)).toEqual([]);
    expect(sc.points).toEqual([]);
  });

  it('reports grids it cannot read', () => {
    const sc = scope();
    let xml = docxXml(exportDocx(sc, 'M'));
    const i = xml.indexOf('<w:tag w:val="l:targets"/>');
    const j = xml.indexOf('<w:tag w:val="c:grid"/>', i);
    xml = xml.slice(0, j) + fill(xml.slice(j), 'c:grid', 'not a grid');
    const r = applyDocx(sc, parseDocx(new DOMParser().parseFromString(xml, 'application/xml') as unknown as Document), NEAR, id);
    expect(r.errors[0]).toMatch(/Targets/);
    expect(sc.points).toHaveLength(1);
  });
});
