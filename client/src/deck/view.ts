/* PowerPoint page: the brief deck with a slide sorter, the selected slide large, the template library,
   layout choices and the export. Slides fill from mission data; only conclusion fields are edited here. */
import { S, save } from '../state';
import type { DeckEntry, Slide } from '../data/types';
import { $, esc, flash, show, uid } from '../lib/dom';
import { FIELDS, setField, getField } from '../data/brief';
import { TPL, PW, PH, PRODUCT_NAMES, libraryGroups, refInsertAt, entryPages, type Template } from './templates';
import { ensureDeck, deckPages, deckCtx, baseDeck, productSlides, type DeckPage } from './model';
import { pageHtml } from './render';
import { exportBrief, captureProducts, busyExport, progress } from '../export/deck';

let back = 'oad';
let onBack: (() => void) | null = null;
let sel = 0;
let pages: DeckPage[] = [];

const CSS = `
#deck{background:var(--ui);display:none;flex-direction:column}
#deck.act{display:flex}
#kbar{display:flex;align-items:center;gap:8px;padding:8px 12px;border-bottom:1px solid var(--line);background:var(--ui2)}
#kbar .grow{flex:1}
#kbody{flex:1;display:flex;min-height:0}
#ksort{width:214px;flex:none;overflow-y:auto;padding:10px 12px;border-right:1px solid var(--line)}
.kth{position:relative;margin:0 0 10px 22px;cursor:pointer}
.kth .kn{position:absolute;left:-22px;top:0;font-size:11px;color:var(--mute);width:18px;text-align:right}
.kth .kf{width:170px;height:127.5px;overflow:hidden;position:relative;background:#fff;border:2px solid transparent;border-radius:3px}
.kth.on .kf{border-color:var(--acc)}
.kth.cont{margin-top:-4px}
.kth .kf>div{transform:scale(.17);transform-origin:0 0;width:${PW}px;height:${PH}px;position:absolute;left:0;top:0}
.kth.drop{box-shadow:0 -3px 0 var(--acc)}
#kmain{flex:1;display:flex;flex-direction:column;min-width:0}
#ktools{display:flex;align-items:center;gap:8px;padding:8px 14px;border-bottom:1px solid var(--line);min-height:38px}
#ktools b{font-size:14px}
#ktools .lb{color:var(--mute);font-size:12px}
#kstage{flex:1;position:relative;overflow:hidden}
#kpage{position:absolute;left:0;top:0;width:${PW}px;height:${PH}px;background:#fff;color:#000;transform-origin:0 0;box-shadow:0 4px 30px rgba(0,0,0,.6);overflow:hidden}
.pg-svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.pg-box p{margin:0}
#kpage .pg-edit{outline:2px dashed #e0a800;outline-offset:2px;cursor:text}
#kpage .pg-edit:hover{background:rgba(255,230,0,.08)}
#kpage textarea.ked{position:absolute;font:400 19.4px Arial,Helvetica,sans-serif;color:#000;background:#fffde0;border:2px solid #e0a800;padding:2px;resize:none;z-index:5}
.kseg{display:inline-flex;border:1px solid var(--line);border-radius:5px;overflow:hidden}
.kseg button{border:0;border-radius:0;padding:3px 9px;background:none;font-size:12px}
.kseg button+button{border-left:1px solid var(--line)}
.kseg button.on{background:var(--acc);color:#04121f}
#klibb.on{background:var(--acc);color:#04121f}
#klib{width:316px;flex:none;overflow-y:auto;padding:8px 10px 12px;border-left:1px solid var(--line);background:var(--ui2)}
#klib.off{display:none}
#klib h4{margin:10px 2px 6px;font:600 11px system-ui;text-transform:uppercase;letter-spacing:.04em;color:var(--mute)}
#klib h4:first-child{margin-top:2px}
.klg{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.kli{cursor:pointer;min-width:0}
.kli .kf{width:142px;height:106.5px;overflow:hidden;position:relative;background:#fff;border:2px solid transparent;border-radius:3px}
.kli:hover .kf{border-color:var(--acc)}
.kli .kf>div{transform:scale(.142);transform-origin:0 0;width:${PW}px;height:${PH}px;position:absolute;left:0;top:0}
.kli .kt{display:flex;align-items:center;gap:4px;font-size:11.5px;margin-top:3px}
.kli .kt span:first-child{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.kli .kin{font-size:10.5px;color:var(--mute)}
.kli .kseg{margin-top:3px}
.kli .kseg button{padding:1px 6px;font-size:11px}
#ksort.ldrop{box-shadow:inset 0 0 0 2px var(--acc)}
`;

function ctxName(e: DeckEntry): string {
  const t = TPL[e.t];
  if (!t) return e.t;
  if (t.product && e.src && e.src !== 'all') { const s = ((S.slides || []) as Slide[]).find(x => x.id === e.src); return s ? s.name : t.name; }
  return t.name;
}

/** Short layout label. */
const vShort = (id: string) => id === 'table' ? 'Table' : id;

/** Layout switch for a template with variants. */
function seg(t: Template, v: string | undefined, attr: string): string {
  const cur = v || t.variants![0].id;
  return `<span class="kseg">${t.variants!.map(x => `<button data-${attr}="${x.id}" class="${x.id === cur ? 'on' : ''}" title="${esc(x.label)}">${vShort(x.id)}</button>`).join('')}</span>`;
}

function fit(): void {
  const st = $('kstage'), p = $('kpage');
  if (!st || !p) return;
  const k = Math.min((st.clientWidth - 40) / PW, (st.clientHeight - 40) / PH);
  p.style.transform = `scale(${k})`;
  p.style.left = (st.clientWidth - PW * k) / 2 + 'px';
  p.style.top = (st.clientHeight - PH * k) / 2 + 'px';
}

function tools(): void {
  const p = pages[sel], box = $('ktools');
  if (!p) { box.innerHTML = ''; return; }
  const e = p.entry, t = TPL[e.t], deck = ensureDeck(), i = deck.indexOf(e);
  let h = `<b>${esc(ctxName(e))}</b>`;
  if (t && t.variants) h += `<span class="lb">Layout</span>${seg(t, e.v, 'kv')}`;
  if (t && t.product) {
    const ss = ((S.slides || []) as Slide[]).filter(s => s.type === t.product);
    h += `<select id="ksrc"><option value="all">All ${esc(PRODUCT_NAMES[t.product])} slides</option>${ss.map(s => `<option value="${s.id}" ${e.src === s.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>`;
  }
  h += `<span class="grow" style="flex:1"></span><button id="kup" ${i <= 0 ? 'disabled' : ''}>Move up</button><button id="kdn" ${i >= deck.length - 1 ? 'disabled' : ''}>Move down</button><button id="kdel">Remove</button>`;
  box.innerHTML = h;
}

function renderMain(): void {
  const p = pages[sel];
  $('kpage').innerHTML = p ? pageHtml(p.page.nodes, PW, PH) : '';
  tools();
  fit();
}

function renderSorter(): void {
  $('ksort').innerHTML = pages.map((p, i) => `<div class="kth${i === sel ? ' on' : ''}${p.n ? ' cont' : ''}" data-pg="${i}" draggable="true" title="${esc(ctxName(p.entry))}"><span class="kn">${i + 1}</span><div class="kf"><div>${pageHtml(p.page.nodes, PW, PH)}</div></div></div>`).join('');
}

/** Rebuilds every page from the data and redraws. Keeps the selected entry in view. */
export function renderDeck(keepEntry?: DeckEntry): void {
  pages = deckPages();
  if (keepEntry) { const j = pages.findIndex(p => p.entry.id === keepEntry.id); if (j >= 0) sel = j; }
  sel = Math.max(0, Math.min(sel, pages.length - 1));
  renderSorter();
  renderMain();
  renderLib();
}

/* ---------------- library ---------------- */

/** Layout picked in the library per template. */
const LIBV = new Map<string, string>();
const libOn = (): boolean => localStorage.getItem('mmp.klib') !== '0';

function renderLib(): void {
  const box = $('klib');
  box.classList.toggle('off', !libOn());
  $('klibb').classList.toggle('on', libOn());
  if (!libOn()) { fit(); return; }
  const c = deckCtx(), inDeck = new Map<string, number>();
  for (const e of ensureDeck()) inDeck.set(e.t, (inDeck.get(e.t) || 0) + 1);
  box.innerHTML = libraryGroups().map(g => `<h4>${esc(g.group)}</h4><div class="klg">${g.items.map(t => {
    const v = LIBV.get(t.id), pg = entryPages(c, { id: 'lib', t: t.id, v })[0], n = inDeck.get(t.id) || 0;
    return `<div class="kli" data-lt="${t.id}" draggable="true" title="${esc(t.name)}"><div class="kf"><div>${pg ? pageHtml(pg.nodes, PW, PH) : ''}</div></div>
      <div class="kt"><span>${esc(t.name)}</span>${n ? `<span class="kin">${n > 1 ? n + ' ' : ''}&#10003;</span>` : ''}</div>${t.variants ? seg(t, v, 'lv') : ''}</div>`;
  }).join('')}</div>`).join('');
  fit();
}

/** Adds a template to the deck at a deck index, or where it falls in briefing order. */
function addEntry(t: string, at?: number): void {
  const d = ensureDeck(), ne: DeckEntry = { id: uid(), t };
  const v = LIBV.get(t);
  if (v) ne.v = v;
  d.splice(at ?? refInsertAt(d, t), 0, ne);
  save(); renderDeck(ne);
}

function moveEntry(e: DeckEntry, to: number): void {
  const d = ensureDeck(), i = d.indexOf(e);
  if (i < 0) return;
  d.splice(i, 1);
  d.splice(Math.max(0, Math.min(d.length, to > i ? to - 1 : to)), 0, e);
  save(); renderDeck(e);
}

/** Opens the PowerPoint page. */
export function openDeck(from: string, after?: () => void): void {
  back = from; onBack = after || null;
  ensureDeck();
  show('deck');
  renderDeck();
}

function editField(el: HTMLElement): void {
  const id = el.dataset.edit!, f = FIELDS[id];
  if (!f) return;
  const page = $('kpage'), ta = document.createElement('textarea');
  ta.className = 'ked';
  ta.style.left = el.offsetLeft + 'px'; ta.style.top = el.offsetTop + 'px';
  ta.style.width = el.offsetWidth + 'px'; ta.style.height = Math.max(el.offsetHeight, 90) + 'px';
  const shown = Array.from(el.querySelectorAll('p')).slice(1).map(p => p.textContent || '').join('\n');
  const own = getField(S as any, f), start = own || shown;
  ta.value = start;
  page.appendChild(ta);
  ta.focus();
  const done = (keep: boolean) => {
    if (!ta.parentNode) return;
    if (keep && (own || ta.value !== start)) { setField(S as any, f, ta.value.trim()); save(); }
    ta.remove();
    renderDeck();
  };
  ta.onblur = () => done(true);
  ta.onkeydown = ev => { if (ev.key === 'Escape') { ev.preventDefault(); done(false); } };
}

export function initDeck(): void {
  const st = document.createElement('style');
  st.textContent = CSS;
  document.head.appendChild(st);
  const v = document.createElement('div');
  v.id = 'deck'; v.className = 'view';
  v.innerHTML = `<div id="kbar"><button id="kback">&larr; Back</button><b>Brief</b><span class="grow"></span>
    <button id="kreset">Standard deck</button><button id="krender">Render products</button>
    <button id="klibb">Library</button><button id="kexport" class="pri">Export PowerPoint</button></div>
    <div id="kbody"><div id="ksort"></div><div id="kmain"><div id="ktools"></div><div id="kstage"><div id="kpage"></div></div></div><div id="klib"></div></div>`;
  document.body.appendChild(v);

  $('kback').onclick = () => { save(); show(back); if (onBack) onBack(); };
  $('klibb').onclick = () => { localStorage.setItem('mmp.klib', libOn() ? '0' : '1'); renderLib(); };
  $('klib').addEventListener('click', e => {
    const el = e.target as HTMLElement, lv = el.closest('[data-lv]') as HTMLElement | null, it = el.closest('[data-lt]') as HTMLElement | null;
    if (!it) return;
    if (lv) { LIBV.set(it.dataset.lt!, lv.dataset.lv!); renderLib(); return; }
    addEntry(it.dataset.lt!);
  });
  let libDrag: string | null = null;
  $('klib').addEventListener('dragstart', e => {
    const it = (e.target as HTMLElement).closest('[data-lt]') as HTMLElement | null;
    libDrag = it ? it.dataset.lt! : null;
    if (libDrag && e.dataTransfer) { e.dataTransfer.setData('text/plain', libDrag); e.dataTransfer.effectAllowed = 'copy'; }
  });
  $('klib').addEventListener('dragend', () => { libDrag = null; $('ksort').classList.remove('ldrop'); $('ksort').querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
  $('kreset').onclick = () => {
    if (!confirm('Replace this deck with the standard deck?')) return;
    S.deck = baseDeck(); sel = 0; save(); renderDeck();
  };
  $('krender').onclick = async () => {
    if (busyExport()) return;
    const ss = productSlides();
    if (!ss.length) { flash('No product slides in this deck.'); return; }
    try { await captureProducts(ss); } finally { progress(null); show('deck'); renderDeck(); }
  };
  $('kexport').onclick = () => { void exportBrief(() => { show('deck'); renderDeck(); }); };
  $('ksort').onclick = e => {
    const t = (e.target as HTMLElement).closest('[data-pg]') as HTMLElement | null;
    if (!t) return;
    sel = +t.dataset.pg!;
    $('ksort').querySelectorAll('.kth').forEach((x, i) => x.classList.toggle('on', i === sel));
    renderMain();
  };
  let drag: DeckEntry | null = null;
  $('ksort').addEventListener('dragstart', e => { const t = (e.target as HTMLElement).closest('[data-pg]') as HTMLElement | null; drag = t ? pages[+t.dataset.pg!].entry : null; });
  $('ksort').addEventListener('dragover', e => {
    if (!drag && !libDrag) return;
    e.preventDefault();
    $('ksort').querySelectorAll('.drop').forEach(x => x.classList.remove('drop'));
    const t = (e.target as HTMLElement).closest('[data-pg]');
    t?.classList.add('drop');
    $('ksort').classList.toggle('ldrop', !!libDrag && !t);
  });
  $('ksort').addEventListener('dragleave', e => { if (e.target === $('ksort')) $('ksort').classList.remove('ldrop'); });
  $('ksort').addEventListener('drop', e => {
    e.preventDefault();
    const t = (e.target as HTMLElement).closest('[data-pg]') as HTMLElement | null;
    const at = t ? ensureDeck().indexOf(pages[+t.dataset.pg!].entry) : ensureDeck().length;
    if (drag && t) moveEntry(drag, at);
    else if (libDrag) addEntry(libDrag, at);
    drag = null; libDrag = null;
    $('ksort').classList.remove('ldrop');
  });
  $('ksort').addEventListener('dragend', () => { drag = null; $('ksort').querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
  $('ktools').addEventListener('change', e => {
    const t = e.target as HTMLSelectElement, en = pages[sel]?.entry;
    if (!en) return;
    if (t.id === 'ksrc') { if (t.value === 'all') delete en.src; else en.src = t.value; }
    save(); renderDeck(en);
  });
  $('ktools').addEventListener('click', e => {
    const id = (e.target as HTMLElement).id, en = pages[sel]?.entry, d = ensureDeck();
    if (!en) return;
    const kv = (e.target as HTMLElement).closest('[data-kv]') as HTMLElement | null;
    if (kv) { en.v = kv.dataset.kv; save(); renderDeck(en); return; }
    const i = d.indexOf(en);
    if (id === 'kup' && i > 0) moveEntry(en, i - 1);
    if (id === 'kdn' && i < d.length - 1) moveEntry(en, i + 2);
    if (id === 'kdel') { d.splice(i, 1); save(); renderDeck(); }
  });
  $('kpage').addEventListener('click', e => {
    const el = (e.target as HTMLElement).closest('.pg-edit') as HTMLElement | null;
    if (el && !$('kpage').querySelector('textarea.ked')) editField(el);
  });
  window.addEventListener('resize', () => { if ($('deck').classList.contains('act')) fit(); });
}
