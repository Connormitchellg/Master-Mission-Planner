/* PowerPoint page: the brief deck with a slide sorter, the selected slide large, the template library,
   layout choices and the export. Slides fill from mission data; only conclusion fields are edited here. */
import { S, save } from '../state';
import type { DeckEntry, Slide } from '../data/types';
import { $, esc, flash, show, uid } from '../lib/dom';
import { FIELDS, setField, getField } from '../data/brief';
import { TEMPLATES, TPL, PW, PH, PRODUCT_NAMES } from './templates';
import { ensureDeck, deckPages, baseDeck, productSlides, type DeckPage } from './model';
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
#kstage{flex:1;position:relative;overflow:hidden}
#kpage{position:absolute;left:0;top:0;width:${PW}px;height:${PH}px;background:#fff;color:#000;transform-origin:0 0;box-shadow:0 4px 30px rgba(0,0,0,.6);overflow:hidden}
.pg-svg{position:absolute;left:0;top:0;pointer-events:none;overflow:visible}
.pg-box p{margin:0}
#kpage .pg-edit{outline:2px dashed #e0a800;outline-offset:2px;cursor:text}
#kpage .pg-edit:hover{background:rgba(255,230,0,.08)}
#kpage textarea.ked{position:absolute;font:400 19.4px Arial,Helvetica,sans-serif;color:#000;background:#fffde0;border:2px solid #e0a800;padding:2px;resize:none;z-index:5}
#kadd{position:relative}
#kmenu{display:none;position:absolute;right:0;top:calc(100% + 4px);background:var(--ui2);border:1px solid var(--line);border-radius:6px;padding:6px;z-index:50;width:520px;max-height:70vh;overflow:auto;column-count:2}
#kmenu.open{display:block}
#kmenu .kg{break-inside:avoid;margin-bottom:8px}
#kmenu .kg b{display:block;font-size:11px;text-transform:uppercase;color:var(--mute);padding:2px 6px}
#kmenu button{display:block;width:100%;text-align:left;border:0;background:none;padding:4px 8px;border-radius:4px}
#kmenu button:hover{background:var(--acc);color:#04121f}
`;

function ctxName(e: DeckEntry): string {
  const t = TPL[e.t];
  if (!t) return e.t;
  if (t.product && e.src && e.src !== 'all') { const s = ((S.slides || []) as Slide[]).find(x => x.id === e.src); return s ? s.name : t.name; }
  return t.name;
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
  if (t && t.variants) h += `<select id="kvar">${t.variants.map(v => `<option value="${v.id}" ${(e.v || t.variants![0].id) === v.id ? 'selected' : ''}>${esc(v.label)}</option>`).join('')}</select>`;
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
}

function menuHtml(): string {
  const groups = [...new Set(TEMPLATES.map(t => t.group))];
  return groups.map(g => `<div class="kg"><b>${esc(g)}</b>${TEMPLATES.filter(t => t.group === g).map(t => `<button data-kt="${t.id}">${esc(t.name)}</button>`).join('')}</div>`).join('');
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
    <div id="kadd"><button id="kaddb" class="pri">+ Add slide</button><div id="kmenu">${menuHtml()}</div></div>
    <button id="kexport" class="pri">Export PowerPoint</button></div>
    <div id="kbody"><div id="ksort"></div><div id="kmain"><div id="ktools"></div><div id="kstage"><div id="kpage"></div></div></div></div>`;
  document.body.appendChild(v);

  $('kback').onclick = () => { save(); show(back); if (onBack) onBack(); };
  $('kaddb').onclick = e => { e.stopPropagation(); $('kmenu').classList.toggle('open'); };
  document.addEventListener('click', e => { if (!(e.target as HTMLElement).closest('#kadd')) $('kmenu').classList.remove('open'); });
  $('kmenu').onclick = e => {
    const b = (e.target as HTMLElement).closest('[data-kt]') as HTMLElement | null;
    if (!b) return;
    $('kmenu').classList.remove('open');
    const d = ensureDeck(), cur = pages[sel]?.entry, at = cur ? d.indexOf(cur) + 1 : d.length;
    const ne: DeckEntry = { id: uid(), t: b.dataset.kt! };
    d.splice(at, 0, ne);
    save(); renderDeck(ne);
  };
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
    if (!drag) return;
    e.preventDefault();
    $('ksort').querySelectorAll('.drop').forEach(x => x.classList.remove('drop'));
    (e.target as HTMLElement).closest('[data-pg]')?.classList.add('drop');
  });
  $('ksort').addEventListener('drop', e => {
    e.preventDefault();
    const t = (e.target as HTMLElement).closest('[data-pg]') as HTMLElement | null;
    if (drag && t) moveEntry(drag, ensureDeck().indexOf(pages[+t.dataset.pg!].entry));
    drag = null;
  });
  $('ksort').addEventListener('dragend', () => { drag = null; $('ksort').querySelectorAll('.drop').forEach(x => x.classList.remove('drop')); });
  $('ktools').addEventListener('change', e => {
    const t = e.target as HTMLSelectElement, en = pages[sel]?.entry;
    if (!en) return;
    if (t.id === 'kvar') en.v = t.value;
    if (t.id === 'ksrc') { if (t.value === 'all') delete en.src; else en.src = t.value; }
    save(); renderDeck(en);
  });
  $('ktools').addEventListener('click', e => {
    const id = (e.target as HTMLElement).id, en = pages[sel]?.entry, d = ensureDeck();
    if (!en) return;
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

  /* entry points: map bar, OAD panel head, slide bar */
  const btn = (id: string, after: Element | null, from: string, cb?: () => void) => {
    if (!after || document.getElementById(id)) return;
    const b = document.createElement('button');
    b.id = id; b.textContent = 'PowerPoint'; b.title = 'Brief';
    b.onclick = () => openDeck(from, cb);
    after.insertAdjacentElement('afterend', b);
  };
  btn('vdeck', document.getElementById('vdata'), 'viewer');
  const sb = document.getElementById('slidebar');
  if (sb && !document.getElementById('sdeck')) {
    const b = document.createElement('button');
    b.id = 'sdeck'; b.textContent = 'PowerPoint'; b.style.marginLeft = 'auto';
    b.onclick = () => openDeck('oad', () => window.dispatchEvent(new Event('resize')));
    sb.appendChild(b);
  }
}
