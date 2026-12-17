/* Brief export: the mission's deck as an editable PowerPoint file. Product slides are captured from the app;
   every other slide is laid out from the mission data by its template. */
import { S, V, STD, curM, isStd, syncBack, syncFrame } from '../state';
import type { Slide } from '../data/types';
import { $, flash, show } from '../lib/dom';
import { renderMBar } from '../slides/slides';
import { PS, openOAD } from '../oad/page';
import { capturePage } from './capture';
import { addPage, defineLayouts } from './pptx';
import { CAPS, deckCtx, deckPages, productSlides } from '../deck/model';
import { PW } from '../deck/templates';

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

export function progress(t: string | null): void {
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

let running = false;
export const busyExport = (): boolean => running;

/** Renders product slides in the OAD view and keeps their captures. Returns to the view that was open. */
export async function captureProducts(slides: Slide[]): Promise<void> {
  if (!slides.length) return;
  const keep = { slide: S.slide, sel: V.sel, view: document.querySelector('.view.act')?.id || 'oad' };
  try {
    V.sel = null;
    show('oad');
    for (let i = 0; i < slides.length; i++) {
      progress(`Rendering ${i + 1} of ${slides.length}`);
      S.slide = slides[i].id;
      syncFrame();
      renderMBar(); openOAD();
      await settled();
      CAPS.set(slides[i].id, await capturePage(PS));
    }
  } finally {
    S.slide = keep.slide;
    V.sel = keep.sel;
    syncBack();
    syncFrame();
    renderMBar();
    if (S.slide && S.frame) openOAD();
    show(keep.view);
  }
}

/** Repacks the file without folder entries, which some cloud viewers reject. */
async function noDirs(b: Blob): Promise<Blob> {
  const { default: JSZip } = await import('jszip');
  const src = await JSZip.loadAsync(b), out = new JSZip();
  for (const [p, f] of Object.entries(src.files)) if (!f.dir) out.file(p, await f.async('uint8array'), { createFolders: false });
  return out.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', compression: 'DEFLATE' });
}

const stamp = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };
const fileSafe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() || 'Brief';

/** Builds the brief deck for the open mission and saves it. Product slides are rendered fresh. */
export async function exportBrief(after?: () => void): Promise<void> {
  if (running) return;
  running = true;
  try {
    progress('Loading');
    const { default: PptxGenJS } = await import('pptxgenjs');
    await captureProducts(productSlides());
    progress('Writing');
    const pres = new PptxGenJS();
    pres.layout = 'LAYOUT_4x3';
    const mname = isStd() ? (STD().name || '') : (curM().name || '');
    pres.title = mname;
    defineLayouts(pres);
    for (const p of deckPages(deckCtx())) if (!p.page.ph) addPage(pres, p.page.nodes, PW);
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
    progress(null);
    running = false;
    if (after) after();
  }
}
