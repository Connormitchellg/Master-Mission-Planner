/* HA heat map: planning overlay on an OAD slide scoring each spot as a holding area by
   LOS comms, threat masking and sensor acquisition of the selected TRPs, with adjustable weights. */
import { S, V, save, curSlide } from '../state';
import { $, esc, flash, tw, uid } from '../lib/dom';
import { gridOf, parseLocNear } from '../lib/mgrs';
import { FT } from '../lib/geo';
import { minVisAlt, buffered, haMeasure, haScore, haCellAt, haColor, type HaCell, type HaMeasure, type HaInput } from '../analysis/hamap';
import { THREATS, thRange } from '../analysis/threats';
import type { CoveragePoint, HaMap, OverlayPoint, Scope, Slide } from '../data/types';
import { P, LL, PW, PH, ROT, fc, mpx, pagePt } from './page';
import { SK, trps } from './overlays';
import { terrainGrid, type TerrainGrid } from './tgrid';
import { adding, draft, setMode, stopAdd } from './overlayEditor';
import { missile, fromDataHtml, fromDataPick } from '../slides/coverage';
import { push, pull } from '../data/links';

export const HM_ADD: Record<'HC' | 'HT', string> = { HC: '+ Place comm point', HT: '+ Place threat' };

const W0 = [5, 10, 7, 3];
const newHm = (): HaMap => ({ on: false, op: 45, w: [...W0], trps: [], cp: [], th: [], rng: 8, lo: 100, hi: 2000 });
/** Heat map of the open OAD slide, or null on analysis slides. */
const hmSlide = (): Slide | null => { const s = curSlide(); return s.type === 'oad' && s.id ? s : null; };
const hmOf = (sl: Slide): HaMap => {
  if (!sl.hm) sl.hm = newHm();
  const h = sl.hm;
  while (h.w.length < W0.length) h.w.push(W0[h.w.length]);
  h.trps = h.trps.filter(id => trps().some(t => t.id === id));
  return h;
};
const selTrps = (h: HaMap): OverlayPoint[] => trps().filter(t => h.trps.includes(t.id));

/* ---------- compute ---------- */

interface Fields { tg: TerrainGrid; I: HaInput }
interface Entry { key: string; busy: boolean; fine: boolean; f?: Fields; err?: string; fk?: string; F?: HaMeasure; ik?: string; img?: string; sc?: Float32Array | null }
const HMC = new Map<string, Entry>();

function fieldKey(h: HaMap): string {
  const r = (v: { lat: number; lon: number }) => [v.lat.toFixed(6), v.lon.toFixed(6)];
  return JSON.stringify([S.frame, PW, PH, ROT.toFixed(4), selTrps(h).map(r), h.rng, h.cp.map(v => [r(v), v.ht]), h.th.map(v => [r(v), v.ht, v.rng])]);
}

const tick = (): Promise<void> => new Promise(r => setTimeout(r, 0));

async function compute(h: HaMap, cells: number): Promise<Fields> {
  const ts = selTrps(h), cps = h.cp, ths = h.th.filter(v => +v.rng! > 0);
  let x0 = 0, y0 = 0, x1 = PW, y1 = PH;
  const pp = [...ts, ...cps, ...ths].map(v => P(v.lat, v.lon));
  for (const [x, y] of pp) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  const tg = await terrainGrid(x0 - 4, y0 - 4, x1 + 4, y1 + 4, cells);
  const { G, nx, ny, mpc } = tg, M = mpx();
  const at = (v: { lat: number; lon: number }) => { const [x, y] = P(v.lat, v.lon); return { x: (x - tg.x0) / tg.st, y: (y - tg.y0) / tg.st }; };
  const I: HaInput = { G, nx, ny, mpc, trps: [], com: [], thr: [] };
  /* TRP and comms LOS over terrain buffered 50 m (conservative); threat masking over bare terrain */
  const O = buffered(G, nx, ny, mpc, 50);
  for (const t of ts) {
    const c = at(t);
    await tick();
    const i = Math.max(0, Math.min(nx - 1, Math.round(c.x))), j = Math.max(0, Math.min(ny - 1, Math.round(c.y)));
    I.trps.push({ ...c, z: G[j * nx + i], f: minVisAlt(G, nx, ny, mpc, { ...c, htM: 2, maxCells: h.rng * 1000 / mpc }, O) });
  }
  for (const v of cps) { await tick(); I.com.push(minVisAlt(G, nx, ny, mpc, { ...at(v), htM: (+v.ht || 0) * FT, maxCells: 1e9 }, O)); }
  for (const v of ths) {
    await tick();
    const c = at(v), rc = +v.rng! * 1000 / M / tg.st;
    I.thr.push({ ...c, rc, f: minVisAlt(G, nx, ny, mpc, { ...c, htM: (+v.ht || 0) * FT, maxCells: rc }) });
  }
  return { tg, I };
}

function result(sl: Slide, h: HaMap): Entry {
  const key = fieldKey(h);
  let r = HMC.get(sl.id);
  if (!r || r.key !== key) {
    const rr: Entry = { key, busy: true, fine: false };
    r = rr;
    HMC.set(sl.id, rr);
    const live = () => HMC.get(sl.id) === rr;
    const done = () => { if (hmSlide() === sl) { drawHM(); hmStat(); } };
    setTimeout(async () => {
      if (!live()) return;
      try {
        const c = await compute(h, 40000);
        if (!live()) return;
        rr.f = c; done();
        const f = await compute(h, 250000);
        if (!live()) return;
        rr.f = f; rr.fine = true; rr.busy = false; rr.fk = rr.ik = undefined; done();
      } catch (e) {
        if (!live()) return;
        rr.busy = false; rr.err = (e as Error).message; done();
      }
    }, 60);
  }
  return r;
}

/** Factor scores and the combined image, recomputed only when altitude limits or weights change. */
function scored(r: Entry, h: HaMap): void {
  if (!r.f) return;
  const { I, tg } = r.f, fk = [h.lo, h.hi, h.rng].join(), N = tg.nx * tg.ny;
  if (r.fk !== fk) { r.F = haMeasure(I, { minAgl: h.lo * FT, maxAgl: Math.max(h.lo, h.hi) * FT, slantM: h.rng * 1000 }); r.fk = fk; r.ik = undefined; }
  const ik = fk + '|' + h.w.join();
  if (r.ik === ik) return;
  r.ik = ik;
  r.sc = haScore(r.F!, h.w);
  if (!r.sc) { r.img = ''; return; }
  const c = document.createElement('canvas');
  c.width = tg.nx; c.height = tg.ny;
  const g = c.getContext('2d')!, im = g.createImageData(tg.nx, tg.ny), d = im.data;
  for (let id = 0; id < N; id++) {
    const [R, G2, B] = haColor(r.sc[id]);
    d[id * 4] = R; d[id * 4 + 1] = G2; d[id * 4 + 2] = B; d[id * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0);
  r.img = c.toDataURL();
}

function hmStat(): void {
  const sl = hmSlide(), el = document.getElementById('hmstat');
  if (!el) return;
  if (!sl || !sl.hm || !sl.hm.on) { el.textContent = ''; return; }
  const h = sl.hm, r = HMC.get(sl.id);
  if (!h.trps.length && !h.cp.length && !h.th.some(v => +v.rng! > 0)) { el.textContent = 'No inputs'; return; }
  el.textContent = !r ? '' : r.err ? r.err : r.busy ? (r.f ? 'Refining…' : 'Computing…') : '';
}

/* ---------- draw ---------- */

let trpSig = '';
export function drawHM(): void {
  const g = document.getElementById('ohm');
  if (!g) return;
  const sl = hmSlide();
  const sig = trps().map(t => t.id + t.num + t.name).join();
  if (sl && sig !== trpSig) { trpSig = sig; hmEditor(); }
  if (!sl || !fc || !sl.hm || !sl.hm.on) { g.innerHTML = ''; hmStat(); return; }
  const h = hmOf(sl), K = SK();
  let out = '';
  if (h.trps.length || h.cp.length || h.th.some(v => +v.rng! > 0)) {
    const r = result(sl, h);
    if (r.f) {
      scored(r, h);
      const t = r.f.tg;
      if (r.img) out += `<image href="${r.img}" x="${t.x0 - t.st / 2}" y="${t.y0 - t.st / 2}" width="${t.nx * t.st}" height="${t.ny * t.st}" opacity="${h.op / 100}" preserveAspectRatio="none"/>`;
    }
  }
  for (const v of h.th) {
    if (!(+v.rng! > 0)) continue;
    const [x, y] = P(v.lat, v.lon);
    out += `<circle cx="${x}" cy="${y}" r="${+v.rng! * 1000 / mpx()}" fill="none" stroke="#8b0d0d" stroke-width="${2 * K}" stroke-dasharray="${8 * K} ${5 * K}"/>`;
  }
  const mk = (v: CoveragePoint, th: boolean) => {
    const [x, y] = P(v.lat, v.lon), nm = (v.name || '').toUpperCase(), w = tw(nm, '700 11px Arial') + 10;
    let s = `<g transform="translate(${x} ${y})">${th ? missile(K, '#e3141b') : `<g transform="scale(${K})"><path d="M0 0L-6 -14H6Z" fill="#1f6fe0" stroke="#000" stroke-width="1"/></g>`}</g>`;
    if (nm) s += `<g transform="translate(${x} ${y}) scale(${K})"><rect x="${-w / 2}" y="12" width="${w}" height="16" fill="#fff" stroke="#000" stroke-width="1"/><text y="24" text-anchor="middle" font-family="Arial" font-weight="700" font-size="11">${esc(nm)}</text></g>`;
    s += `<circle class="hit" data-id="${v.id}" cx="${x}" cy="${y}" r="${12 * K}" fill="#fff" fill-opacity=".01" ${V.sel === v.id ? `stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"` : ''}/>`;
    return s;
  };
  for (const v of h.cp) out += mk(v, false);
  for (const v of h.th) out += mk(v, true);
  g.innerHTML = out;
  hmStat();
}

/** Readout text for a page pixel. */
export function hmReadout(x: number, y: number): string {
  const sl = hmSlide();
  if (!sl || !sl.hm || !sl.hm.on) return '';
  const r = HMC.get(sl.id);
  if (!r || !r.f || !r.F || !r.sc) return '';
  const t = r.f.tg, i = Math.round((x - t.x0) / t.st), j = Math.round((y - t.y0) / t.st);
  if (i < 0 || j < 0 || i >= t.nx || j >= t.ny) return '';
  const c = haCellAt(r.F, sl.hm.w, j * t.nx + i, true) as HaCell, ft = (m: number) => Math.round(m / FT / 10) * 10;
  if (isNaN(c.agl)) return 'HA 0  EXPOSED';
  const nT = r.f.I.trps.length, p: string[] = [`HA ${Math.round(r.sc[j * t.nx + i] * 100)}`, `${ft(c.agl)}’ AGL`];
  if (nT) p.push(c.seen === nT ? `TRP ${(c.slant / 1000).toFixed(1)} KM` : `TRP ${c.seen}/${nT}`);
  if (c.com != null) p.push(c.com ? 'COMMS' : isNaN(c.climb) ? 'NO COMMS' : `COMMS +${ft(c.climb)}’`);
  if (c.margin != null) p.push(!isFinite(c.margin) ? 'OUTSIDE WEZ' : `MASKED ${ft(c.margin)}’`);
  return p.join('  ');
}

/* ---------- side panel ---------- */

export function addHmPoint(k: 'HC' | 'HT', lat: number, lon: number): void {
  const sl = hmSlide();
  if (!sl) return;
  const h = hmOf(sl);
  const v: CoveragePoint = k === 'HT' ? { id: uid(), lat, lon, sys: '', name: 'THREAT', rng: '', ht: 10 } : { id: uid(), lat, lon, name: 'JTAC', ht: 6 };
  (k === 'HT' ? h.th : h.cp).push(v);
  linkHm(h);
  h.on = true;
  V.sel = v.id;
  save(); hmEditor(); drawHM();
}

const linkHm = (h: HaMap) => { push(S as unknown as Scope, 'threats', h.th, uid); push(S as unknown as Scope, 'jtacs', h.cp, uid); };
/** Reads the heat map's points from their Data rows. */
export function pullHm(sl: Slide): void {
  if (!sl.hm) return;
  sl.hm.th = pull(S as unknown as Scope, 'threats', sl.hm.th);
  sl.hm.cp = pull(S as unknown as Scope, 'jtacs', sl.hm.cp);
  if ([...sl.hm.th, ...sl.hm.cp].some(v => !v.ref)) { linkHm(sl.hm); save(); }
}

export function hmEditor(): void {
  const sl = hmSlide(), box = document.getElementById('hm');
  if (!sl || !box) return;
  const h = hmOf(sl);
  ($('hmon') as HTMLInputElement).checked = h.on;
  $('hmop').value = String(h.op);
  h.w.forEach((w, k) => { $('hmw' + k).value = String(w); $('hmw' + k + 'v').textContent = String(w); });
  $('hmrng').value = String(h.rng); $('hmlo').value = String(h.lo); $('hmhi').value = String(h.hi);
  const ts = trps();
  trpSig = ts.map(t => t.id + t.num + t.name).join();
  $('hmtrps').innerHTML = ts.length ? ts.map(t => `<label class="tg"><input type="checkbox" data-trp="${t.id}"${h.trps.includes(t.id) ? ' checked' : ''}><span>${esc(t.num)}${t.name ? ' ' + esc(t.name) : ''}</span></label>`).join('') : '<span class="lb">None</span>';
  const thOpts = (v: CoveragePoint) => `<option value="">Custom</option>` + (['SAM', 'ADA'] as const).map(g => `<optgroup label="${g}">${THREATS[g].map(([n]) => `<option${v.sys === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
  const card = (v: CoveragePoint, th: boolean) => `<div class="card${V.sel === v.id ? ' sel' : ''}" data-hid="${v.id}">
    <div class="r"><span class="k">${th ? 'TH' : 'CP'}</span><input data-v="name" value="${esc(v.name || '')}" style="flex:1"><button class="x" data-hdel="${v.id}" title="Delete">&times;</button></div>
    ${th ? `<div class="r"><span class="lb">System</span><select data-v="sys" style="flex:1">${thOpts(v)}</select></div>` : ''}
    <div class="r"><span class="lb">Grid</span><input class="mono" data-v="grid" value="${gridOf(v.lat, v.lon)}" style="flex:1"></div>
    <div class="r">${th ? `<span class="lb">Range km</span><input data-v="rng" value="${esc(v.rng)}" style="width:52px">` : ''}<span class="lb">Ht ft AGL</span><input data-v="ht" value="${esc(v.ht)}" style="width:44px"></div></div>`;
  $('ed-hm').innerHTML = fromDataHtml(['threats', 'jtacs'], [...h.cp, ...h.th]) + h.cp.map(v => card(v, false)).join('') + h.th.map(v => card(v, true)).join('');
  hmStat();
}

const hpOf = (el: HTMLElement): CoveragePoint | null => {
  const c = el.closest('[data-hid]') as HTMLElement | null, sl = hmSlide();
  if (!c || !sl || !sl.hm) return null;
  return [...sl.hm.cp, ...sl.hm.th].find(v => v.id === c.dataset.hid) || null;
};

export function initHM(): void {
  const upd = (f: (h: HaMap) => void, ed = false) => { const sl = hmSlide(); if (!sl) return; f(hmOf(sl)); save(); if (ed) hmEditor(); drawHM(); };
  $('hmon').onchange = () => upd(h => { h.on = ($('hmon') as HTMLInputElement).checked; });
  $('hmop').oninput = () => upd(h => { h.op = +$('hmop').value; });
  [0, 1, 2, 3].forEach(k => {
    $('hmw' + k).oninput = () => upd(h => { h.w[k] = +$('hmw' + k).value; $('hmw' + k + 'v').textContent = String(h.w[k]); });
  });
  const num = (id: string, f: (h: HaMap, n: number) => void, min: number) => {
    $(id).onchange = () => { const n = parseFloat($(id).value); if (isFinite(n) && n >= min) upd(h => f(h, n), true); else hmEditor(); };
  };
  num('hmrng', (h, n) => { h.rng = n; }, 0.5);
  num('hmlo', (h, n) => { h.lo = Math.round(n); }, 0);
  num('hmhi', (h, n) => { h.hi = Math.round(n); }, 0);
  $('hmtrps').onchange = e => {
    const t = e.target as HTMLInputElement, id = t.dataset.trp;
    if (id) upd(h => { h.trps = h.trps.filter(x => x !== id); if (t.checked) h.trps.push(id); });
  };
  (['HC', 'HT'] as const).forEach(k => {
    $('add' + k.toLowerCase()).onclick = () => { if (adding && adding.kind === k) { setMode(null); return; } if (draft) stopAdd(); setMode({ kind: k }); };
  });
  $('ed-hm').addEventListener('change', e => {
    const el = e.target as HTMLInputElement, v = hpOf(el), sl = hmSlide();
    if (el.dataset.from && sl) {
      const p = fromDataPick(el.value), h = hmOf(sl);
      if (p) { (p.L === 'threats' ? h.th : h.cp).push(p.v); h.on = true; V.sel = p.v.id; }
      save(); hmEditor(); drawHM(); return;
    }
    if (!v) return;
    const k = el.dataset.v, x = el.value.trim();
    if (k === 'grid') {
      const r = parseLocNear(x, fc!);
      if (!r) { flash('Invalid grid.'); el.value = gridOf(v.lat, v.lon); return; }
      v.lat = r[0]; v.lon = r[1];
    } else if (k === 'sys') { v.sys = x; if (x) { v.name = x.toUpperCase(); v.rng = thRange(x); } }
    else if (k === 'rng') { const n = parseFloat(x); v.rng = isNaN(n) ? '' : n; }
    else if (k === 'ht') { const n = parseFloat(x); v.ht = isNaN(n) ? 0 : n; }
    else if (k === 'name') v.name = x.toUpperCase();
    linkHm(hmOf(sl!));
    save(); hmEditor(); drawHM();
  });
  $('ed-hm').addEventListener('click', e => {
    const el = e.target as HTMLElement, d = el.closest('[data-hdel]') as HTMLElement | null, sl = hmSlide();
    if (d && sl && sl.hm) {
      sl.hm.cp = sl.hm.cp.filter(v => v.id !== d.dataset.hdel); sl.hm.th = sl.hm.th.filter(v => v.id !== d.dataset.hdel);
      save(); hmEditor(); drawHM(); return;
    }
    const v = hpOf(el);
    if (v && V.sel !== v.id) { V.sel = v.id; hmEditor(); drawHM(); }
  });

  let drag: { v: CoveragePoint; start: [number, number]; o: [number, number]; moved: boolean } | null = null;
  $('ohm').addEventListener('pointerdown', e => {
    if (adding) return;
    const t = (e.target as Element).closest('.hit') as SVGElement | null, sl = hmSlide();
    if (!t || !sl || !sl.hm) return;
    const v = [...sl.hm.cp, ...sl.hm.th].find(x => x.id === t.dataset.id);
    if (!v) return;
    e.preventDefault(); e.stopPropagation();
    drag = { v, start: pagePt(e), o: P(v.lat, v.lon), moved: false };
    $('ohm').setPointerCapture(e.pointerId);
  });
  $('ohm').addEventListener('pointermove', e => {
    if (!drag) return;
    const [x, y] = pagePt(e), dx = x - drag.start[0], dy = y - drag.start[1];
    if (!drag.moved && Math.hypot(dx, dy) < 3) return;
    drag.moved = true;
    const ll = LL(drag.o[0] + dx, drag.o[1] + dy);
    drag.v.lat = ll[0]; drag.v.lon = ll[1];
    drawHM();
  });
  $('ohm').addEventListener('pointerup', () => {
    if (!drag) return;
    V.sel = drag.v.id;
    drag = null;
    const sl = hmSlide();
    if (sl) linkHm(hmOf(sl));
    save(); hmEditor(); drawHM();
  });
}
