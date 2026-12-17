/* Brief export: the whole deck in briefing order as an editable PowerPoint file.
   Product slides are captured from the app; the rest are titled slides with native tables. */
import { S, V, STD, curM, isStd, syncBack } from '../state';
import type { Slide, SlideType } from '../data/types';
import { $, flash, show } from '../lib/dom';
import { mgrs, mgrsStr } from '../lib/mgrs';
import { renderMBar, applySlide } from '../slides/slides';
import { PS } from '../oad/page';
import { capturePage } from './capture';
import type { PageCapture } from './ir';
import { addCaptured, addCover, addDivider, addTitled, defineLayouts, type TableSpec } from './pptx';
import { numOf } from '../oad/overlays';

type Item =
  | { k: 'cover' }
  | { k: 'titled'; title: string; labels?: string[]; table?: TableSpec | (() => TableSpec) }
  | { k: 'divider'; title: string }
  | { k: 'product'; type: SlideType; title: string };

/** Briefing order (reference brief). */
const DECK: Item[] = [
  { k: 'cover' },
  { k: 'titled', title: 'GEOGRAPHIC OVERVIEW' },
  { k: 'product', type: 'slap', title: 'SLAP' },
  { k: 'titled', title: 'EOTDA', table: { head: ['TSS', 'NTTP L/M', 'L', 'M'], rows: [['D', '', '', ''], ['R', '', '', ''], ['I', '', '', ''], ['NVG', '', '', '']], colW: [1, 2, 1.5, 1.5], y: 4.6 } },
  { k: 'divider', title: 'ENEMY SITUATION S-2' },
  { k: 'titled', title: 'THREAT ASSESSMENT', table: { head: ['THREAT', 'DESCRIPTION', 'RANGE', 'COUNTERMEASURES / TACTICS', 'INDICATIONS', 'RW THREAT LEVEL'], rows: [], colW: [1.2, 1.3, 0.9, 2.6, 1.6, 1.4] } },
  { k: 'titled', title: 'ASSETS AVAILABLE' },
  { k: 'titled', title: 'CONCEPT OF OPERATIONS', labels: ['Mission:', '', 'Intent:', '', 'Phases:'] },
  { k: 'titled', title: 'SCHEME OF MANEUVER' },
  { k: 'titled', title: 'FR AIR / EFSTs', table: { head: ['EFST', 'TASK', 'PURPOSE', 'METHOD', 'EFFECTS', 'ORD REQ'], rows: [], colW: [1, 1.6, 1.8, 1.5, 1.8, 1.3] } },
  { k: 'titled', title: 'AIR FLOW' },
  { k: 'titled', title: 'CALA AND ARMING / DEARMING AREA DIAGRAM' },
  { k: 'titled', title: 'ROUTE' },
  { k: 'titled', title: 'WEAPONS CHECKS' },
  { k: 'titled', title: 'DRI VALIDATION' },
  { k: 'titled', title: 'EAB DIAGRAM' },
  { k: 'titled', title: 'OBJ AREA ORIENTATION' },
  { k: 'product', type: 'oad', title: 'OAD' },
  { k: 'titled', title: 'TRPs', table: trpTable },
  { k: 'product', type: 'los', title: 'LOS COMMS' },
  { k: 'product', type: 'wez', title: 'THREAT WEZ' },
  { k: 'titled', title: 'JAMMER' },
  { k: 'titled', title: 'DRI RINGS' },
  { k: 'product', type: 'elev', title: 'HA SHOT GEOMETRY' },
  { k: 'titled', title: 'HA TACTICS' },
  { k: 'titled', title: 'RISK MANAGEMENT', table: { head: ['', 'RED THREAT', 'BLUE THREAT'], rows: [['THREAT TO FORCE', '', ''], ['MITIGATION', '', ''], ['THREAT TO MISSION', '', ''], ['MITIGATION', '', '']], colW: [2.2, 3.4, 3.4] } },
  { k: 'titled', title: 'ADMIN' },
  { k: 'titled', title: 'QUESTIONS?' },
];

function trpTable(): TableSpec {
  const pts = (S.points || []).filter((p: any) => p.kind === 'T').sort((a: any, b: any) => numOf(a) - numOf(b));
  const ms = pts.map((p: any) => mgrs(p.lat, p.lon, 8));
  const one = ms.length && ms.every(m => m.gzd === ms[0].gzd && m.sq === ms[0].sq);
  return {
    head: ['NAME', one ? `GRID (${ms[0].gzd} ${ms[0].sq})` : 'GRID', 'ELEVATION', 'TRP'],
    rows: pts.map((p: any, i: number) => [p.name || '', (one ? '' : `${ms[i].gzd} ${ms[i].sq} `) + `${ms[i].e} ${ms[i].n}`, typeof p.elev === 'number' ? `${p.elev}'` : '', p.num || '']),
    colW: [2.6, 3, 1.8, 1.6],
  };
}

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
const frame = () => new Promise(r => requestAnimationFrame(() => r(null)));

/** Waits for tiles, contours and slide analyses to finish and the page to stop changing. */
async function settled(maxMs = 90000): Promise<void> {
  await frame(); await frame();
  const page = $('page');
  let last = performance.now();
  const mo = new MutationObserver(() => { last = performance.now(); });
  mo.observe(page, { subtree: true, childList: true, attributes: true, characterData: true });
  const t0 = performance.now();
  const working = () => {
    if ($('obusy').classList.contains('on')) return true;
    if (Array.from(page.querySelectorAll<HTMLImageElement>('img.leaflet-tile')).some(i => !i.complete)) return true;
    return ['hmstat', 'vsstat-los', 'vsstat-wez', 'ed-fp'].some(id => /Computing|Refining/.test(document.getElementById(id)?.textContent || ''))
      || /Computing/.test(document.getElementById('oelev')?.textContent || '');
  };
  while (performance.now() - t0 < maxMs) {
    await sleep(200);
    if (!working() && performance.now() - last > 800) break;
  }
  mo.disconnect();
  await frame();
}

function progress(t: string | null): void {
  let el = document.getElementById('xprog');
  if (!t) { el?.remove(); return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'xprog';
    el.style.cssText = 'position:fixed;left:50%;top:14px;transform:translateX(-50%);z-index:9999;background:#12161b;color:#e8eef5;border:1px solid #3fa7ff;border-radius:6px;padding:8px 16px;font:600 13px system-ui,sans-serif';
    document.body.appendChild(el);
  }
  el.textContent = t;
}

const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Brief';

/** Repacks the file without folder entries, which some cloud viewers reject. */
async function noDirs(b: Blob): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const src = await JSZip.loadAsync(b), out = new JSZip();
  for (const [p, f] of Object.entries(src.files)) if (!f.dir) out.file(p, await f.async('uint8array'), { createFolders: false });
  return out.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
}

let running = false;

/** Builds the brief deck for the open mission and saves it. */
export async function exportBrief(): Promise<void> {
  if (running) return;
  running = true;
  const keep = { slide: S.slide, sel: V.sel, view: document.querySelector('.view.act')?.id || 'oad' };
  const slides: Slide[] = [...(S.slides || [])];
  const caps = new Map<string, PageCapture>();
  try {
    progress('Loading');
    const { default: PptxGenJS } = await import('pptxgenjs');
    V.sel = null;
    if (slides.length) show('oad');
    for (let i = 0; i < slides.length; i++) {
      progress(`Slide ${i + 1} of ${slides.length}`);
      S.slide = slides[i].id;
      renderMBar(); applySlide();
      await settled();
      caps.set(slides[i].id, await capturePage(PS));
    }
    progress('Writing');
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_4x3';
    const mname = isStd() ? (STD().name || '') : (curM().name || '');
    pres.title = mname;
    defineLayouts(pres);
    for (const it of DECK) {
      if (it.k === 'cover') {
        const oad = slides.find(s => s.type === 'oad' && s.frame);
        const slap = slides.find(s => s.type === 'slap' && s.slap && s.slap.date);
        addCover(pres, mname.toUpperCase(), [
          isStd() ? '' : (STD().name || '').toUpperCase(),
          oad ? mgrsStr(oad.frame!.c[0], oad.frame!.c[1], 8) : '',
          slap ? slap.slap!.date : '',
        ]);
      } else if (it.k === 'divider') addDivider(pres, it.title);
      else if (it.k === 'titled') addTitled(pres, it.title, { labels: it.labels, table: typeof it.table === 'function' ? it.table() : it.table });
      else {
        const mine = slides.filter(s => s.type === it.type && caps.has(s.id));
        if (!mine.length) addTitled(pres, it.title);
        for (const s of mine) addCaptured(pres, caps.get(s.id)!, s.name);
      }
    }
    progress('Saving');
    const blob = await noDirs(await pres.write({ outputType: 'blob' }) as Blob);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${fileSafe(mname)} brief ${stamp()}.pptx`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    flash('Brief exported.');
  } catch (e) {
    flash('Export failed: ' + (e as Error).message);
  } finally {
    S.slide = keep.slide;
    V.sel = keep.sel;
    syncBack();
    renderMBar();
    if (S.slide) applySlide();
    if (keep.view !== 'oad') show(keep.view);
    progress(null);
    running = false;
  }
}

/** Adds the export button to the slide bar. */
export function initExport(): void {
  const bar = $('slidebar');
  if (!bar || document.getElementById('xbrief')) return;
  const b = document.createElement('button');
  b.id = 'xbrief';
  b.textContent = 'Export brief';
  b.title = 'PowerPoint';
  b.style.marginLeft = 'auto';
  b.onclick = () => { void exportBrief(); };
  bar.appendChild(b);
}
