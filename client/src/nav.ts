/* App navigation: Home, then one top bar inside a mission with four workspaces.
   Map: where things are. Data: what they are. Products: how each slide looks. Brief: slides and written brief. */
import { S, STD, curM, isStd, save, slideNow, syncFrame } from './state';
import { $, esc, flash, show } from './lib/dom';
import { showViewer, drawViewerGrid } from './map/viewer';
import { openOAD } from './oad/page';
import { openData, openLibrary } from './datapage/datapage';
import { openDeck } from './deck/view';
import { deckPages } from './deck/model';
import { writtenSections } from './brief/written';
import { goHome } from './slides/slides';
import type { Slide } from './data/types';

type Tab = 'map' | 'data' | 'products' | 'brief';
const VIEW_TAB: Record<string, Tab> = { viewer: 'map', data: 'data', oad: 'products', deck: 'brief', wbrief: 'brief' };
let briefMode: 'slides' | 'written' = 'slides';

const CSS = `
#top{position:fixed;left:0;right:0;top:0;height:44px;display:flex;align-items:center;gap:12px;padding:0 12px;background:#0b0e11;border-bottom:1px solid var(--line);z-index:3000}
body.home #top{display:none}
body.lib #ttabs,body.lib #tcrumb,body.lib #dnav,body.lib #dio{display:none}
body.lib #dmain{left:0}
body:not(.home) .view:not(#start){top:44px}
#tcrumb{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#tcrumb span{color:var(--mute);margin:0 6px}#tcrumb i{font-style:normal;color:var(--mute);font-weight:400;font-size:12px;margin-left:6px}
#ttabs{display:flex;gap:4px;margin-left:auto}
#ttabs button{border-color:transparent;background:transparent;padding:6px 16px;font-weight:600;color:var(--mute)}
#ttabs button:hover{color:var(--txt);border-color:var(--line)}
#ttabs button.on{background:var(--acc);color:#04121f}
.seg{display:inline-flex;border:1px solid var(--line);border-radius:6px;overflow:hidden}
.seg button{border:0;border-radius:0;background:transparent;padding:5px 12px}
.seg button.on{background:var(--ui3);color:var(--acc);font-weight:600}
#wbrief{background:#0b0e11;display:none;flex-direction:column}
#wbrief.act{display:flex}
#wbar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);background:var(--ui2)}
#wdoc{flex:1;overflow-y:auto;padding:28px 16px 80px}
#wpage{max-width:816px;margin:0 auto;background:#fff;color:#000;padding:64px 72px;font:12pt/1.4 Arial,Helvetica,sans-serif;box-shadow:0 4px 30px rgba(0,0,0,.6)}
#wpage h1{font-size:16pt;text-align:center;margin:0 0 4px}
#wpage .sub{text-align:center;margin:0 0 24px}
#wpage h2{font-size:13pt;margin:22px 0 6px;border-bottom:1px solid #000;padding-bottom:2px}
#wpage h4{font-size:12pt;margin:10px 0 4px;text-decoration:underline}
#wpage p{margin:0 0 6px}#wpage ul{margin:0 0 8px;padding-left:22px}
#wpage table{border-collapse:collapse;width:100%;margin:6px 0 10px;font-size:10pt}
#wpage th,#wpage td{border:1px solid #000;padding:2px 5px;text-align:left;vertical-align:top}
#wpage th{background:#e6e6e6}
#wpage .fig{font-style:italic;color:#333}
#wpage .none{color:#666}
`;

const segHtml = () => `<span class="seg"><button data-bm="slides">Slides</button><button data-bm="written">Written brief</button></span>`;

function markTabs(view: string): void {
  document.body.classList.toggle('home', view === 'start');
  const t = VIEW_TAB[view];
  $('ttabs').querySelectorAll<HTMLElement>('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === t && !document.body.classList.contains('lib')));
  document.querySelectorAll<HTMLElement>('[data-bm]').forEach(b => b.classList.toggle('on', b.dataset.bm === briefMode));
}

export function renderCrumb(): void {
  $('tcrumb').innerHTML = isStd() ? `${esc(STD().name)}<i>Master mission</i>` : `${esc(STD().name)}<span>›</span>${esc(curM().name)}`;
}

function openProducts(): void {
  const sl: Slide[] = S.slides || [];
  if (!sl.some(x => x.type === 'oad')) { flash('Build an OAD on the map first.'); return; }
  if (!slideNow()) S.slide = sl[sl.length - 1].id;
  syncFrame();
  if (S.frame) { show('oad'); openOAD(); }
}

function renderWritten(): void {
  const secs = writtenSections(deckPages(), (S.slides || []) as Slide[]);
  const name = isStd() ? STD().name : curM().name;
  $('wpage').innerHTML = `<h1>${esc(name || '')}</h1><div class="sub">${esc(STD().name || '')}</div>`
    + secs.map((s, i) => `<h2>${i + 1}. ${esc(s.title)}</h2>${s.html || '<p class="none">—</p>'}`).join('');
}

function openBrief(): void {
  if (briefMode === 'slides') openDeck('oad');
  else { renderWritten(); show('wbrief'); }
  markTabs(briefMode === 'slides' ? 'deck' : 'wbrief');
}

export function goTab(t: Tab): void {
  save();
  document.body.classList.remove('lib');
  if (t === 'map') { showViewer(); drawViewerGrid(); }
  if (t === 'data') openData();
  if (t === 'products') openProducts();
  if (t === 'brief') openBrief();
}

export function initNav(): void {
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);

  const w = document.createElement('div');
  w.id = 'wbrief'; w.className = 'view';
  w.innerHTML = `<div id="wbar">${segHtml()}</div><div id="wdoc"><article id="wpage"></article></div>`;
  document.body.appendChild(w);

  /* the deck view's own back button gives way to the shared top bar */
  const kb = document.getElementById('kback');
  if (kb) { kb.nextElementSibling?.tagName === 'B' && kb.nextElementSibling.remove(); kb.outerHTML = segHtml(); }

  document.addEventListener('click', e => {
    const b = (e.target as HTMLElement).closest('[data-bm]') as HTMLElement | null;
    if (!b) return;
    briefMode = b.dataset.bm as typeof briefMode;
    openBrief();
  });
  $('ttabs').onclick = e => {
    const b = (e.target as HTMLElement).closest('[data-tab]') as HTMLElement | null;
    if (b) goTab(b.dataset.tab as Tab);
  };
  $('thome').onclick = () => { document.body.classList.remove('lib'); goHome(); };
  $('slocal').onclick = () => { document.body.classList.add('lib'); openLibrary(); $('dmain').scrollTop = 0; };
  document.addEventListener('mmp:view', e => markTabs((e as CustomEvent<string>).detail));
  markTabs(document.querySelector('.view.act')?.id || 'start');
  renderCrumb();
}
