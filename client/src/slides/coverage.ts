/* LOS comms and Threat WEZ slides: terrain-masked coverage by altitude band. */
import { contours } from 'd3-contour';
import { V, save, curSlide } from '../state';
import { $, esc, flash, tw, uid } from '../lib/dom';
import { D2R, gridOf, parseLocNear } from '../lib/mgrs';
import { FT, mercX, mercY } from '../lib/geo';
import { demTileZ, type DemTile } from '../terrain/dem';
import { viewshed, smoothMask, type ViewshedObserver } from '../analysis/viewshed';
import { THREATS, thRange } from '../analysis/threats';
import type { Band, CoveragePoint, Slide } from '../data/types';
import { P, LL, PW, PH, ROT, fc, mpx, pagePt } from '../oad/page';
import { SK } from '../oad/overlays';
import { BK, relabel, type Rect } from '../oad/blocks';
import { adding, draft, setMode, stopAdd } from '../oad/overlayEditor';
import { pickFor } from './elevation';
import { oadOf } from '../state';

export const VS_BANDS: Record<'los' | 'wez', Band[]> = {
  los: [{ alt: 300, ref: 'AGL', col: '#0050d0' }, { alt: 1500, ref: 'AGL', col: '#00ffff' }, { alt: 3500, ref: 'MSL', col: '#33ff33' }],
  wez: [{ alt: 300, ref: 'AGL', col: '#ff0000' }, { alt: 800, ref: 'AGL', col: '#ffb000' }, { alt: 1500, ref: 'AGL', col: '#ffff00' }],
};
export const VS_ADD: Record<'LP' | 'TH', string> = { LP: '+ Place comm point', TH: '+ Place threat' };

const vsSlide = (): Slide | null => { const s = curSlide(); return (s.type === 'los' || s.type === 'wez') ? s : null; };
/** Legend rectangle: edge grid labels move clear of it. */
export let VR: Rect[] = [];

interface Coverage { bands: { col: string; d: string }[] }

/** Coverage for one slide: terrain grid over the page (plus every observer), ray sweep from each observer, OR per band. */
async function vsCompute(sl: Slide): Promise<Coverage> {
  const vps = sl.vp!.filter(v => sl.type !== 'wez' || +v.rng! > 0);
  if (!vps.length) return { bands: [] };
  const M = mpx(), obs = vps.map(v => { const [x, y] = P(v.lat, v.lon); return { v, x, y }; });
  let x0 = 0, y0 = 0, x1 = PW, y1 = PH;
  for (const o of obs) { x0 = Math.min(x0, o.x); y0 = Math.min(y0, o.y); x1 = Math.max(x1, o.x); y1 = Math.max(y1, o.y); }
  if (sl.type === 'wez') {
    let a = 1e9, b = 1e9, c = -1e9, d = -1e9;
    for (const o of obs) { const r = +o.v.rng! * 1000 / M; a = Math.min(a, o.x - r); b = Math.min(b, o.y - r); c = Math.max(c, o.x + r); d = Math.max(d, o.y + r); }
    x0 = Math.max(x0, a); y0 = Math.max(y0, b); x1 = Math.min(x1, c); y1 = Math.min(y1, d);
  }
  x0 -= 4; y0 -= 4; x1 += 4; y1 += 4;
  const st = Math.max(1.5, Math.sqrt((x1 - x0) * (y1 - y0) / 260000)), nx = Math.ceil((x1 - x0) / st) + 1, ny = Math.ceil((y1 - y0) / st) + 1, mpc = st * M;
  const clat = LL(PW / 2, PH / 2)[0], z = Math.max(9, Math.min(14, Math.round(Math.log2(156543.03 * Math.cos(clat * D2R) / mpc)))), n = 2 ** z;
  /* page pixels map to web-mercator pixels by an affine transform (the page may be turned to grid north) */
  const W = (x: number, y: number): [number, number] => { const l = LL(x, y); return [mercX(l[1], n) * 256 - .5, mercY(l[0], n) * 256 - .5]; };
  const A0 = W(x0, y0), Ai = W(x0 + st * 64, y0), Aj = W(x0, y0 + st * 64);
  const ix = (Ai[0] - A0[0]) / 64, iy = (Ai[1] - A0[1]) / 64, jx = (Aj[0] - A0[0]) / 64, jy = (Aj[1] - A0[1]) / 64;
  const cxs = [0, nx - 1].flatMap(i => [0, ny - 1].map(j => A0[0] + i * ix + j * jx)), cys = [0, nx - 1].flatMap(i => [0, ny - 1].map(j => A0[1] + i * iy + j * jy));
  const tx0 = Math.floor(Math.min(...cxs) / 256), tx1 = Math.floor(Math.max(...cxs) / 256) + 1, ty0 = Math.floor(Math.min(...cys) / 256), ty1 = Math.floor(Math.max(...cys) / 256) + 1;
  if ((tx1 - tx0 + 1) * (ty1 - ty0 + 1) > 400) throw new Error('Area too large');
  const T: Record<string, DemTile> = {}, ps: Promise<void>[] = [];
  for (let x = tx0; x <= tx1; x++) for (let y = ty0; y <= ty1; y++) ps.push(demTileZ(z, x, y).then(a => { T[x + '/' + y] = a; }));
  await Promise.all(ps);
  const gp = (X: number, Y: number) => { const a = T[Math.floor(X / 256) + '/' + Math.floor(Y / 256)]; return a ? a[(Y & 255) * 256 + (X & 255)] : NaN; };
  const G = new Float32Array(nx * ny);
  let bad = 0;
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const px = A0[0] + i * ix + j * jx, py = A0[1] + i * iy + j * jy, xx = Math.floor(px), yy = Math.floor(py), tx = px - xx, ty = py - yy;
      const v = (gp(xx, yy) * (1 - tx) + gp(xx + 1, yy) * tx) * (1 - ty) + (gp(xx, yy + 1) * (1 - tx) + gp(xx + 1, yy + 1) * tx) * ty;
      if (!isFinite(v)) bad++;
      G[j * nx + i] = v;
    }
  }
  if (bad > nx * ny * .02) throw new Error('Terrain tiles did not load');
  const B = sl.bands!.filter(b => isFinite(+b.alt));
  const observers: ViewshedObserver[] = obs.map(o => ({
    x: (o.x - x0) / st, y: (o.y - y0) / st, htM: (+o.v.ht || 0) * FT,
    maxCells: sl.type === 'wez' ? +o.v.rng! * 1000 / mpc : 1e9,
  }));
  const Vm = viewshed(G, nx, ny, mpc, observers, B.map(b => ({ altM: +b.alt * FT, msl: b.ref === 'MSL' })));
  /* light smoothing, then outlines */
  const out: Coverage['bands'] = [];
  for (let k = 0; k < B.length; k++) {
    const f = smoothMask(Vm[k], nx, ny);
    const cs = contours().size([nx, ny]).thresholds([0.5])(f as unknown as number[])[0];
    let d = '';
    for (const poly of cs.coordinates) for (const ring of poly) {
      if (ring.length < 4) continue;
      d += 'M' + ring.map(([x, y]) => `${(x0 + (x - .5) * st).toFixed(1)} ${(y0 + (y - .5) * st).toFixed(1)}`).join('L') + 'Z';
    }
    out.push({ col: B[k].col, d });
  }
  return { bands: out };
}

type VsEntry = { key: string; busy: boolean; x?: Coverage; err?: string };
export const VSC = new Map<string, VsEntry>();
function vsKey(sl: Slide): string {
  const f = oadOf(sl);
  return JSON.stringify([f && f.frame, PW, PH, ROT.toFixed(4), sl.type, sl.vp!.map(v => [v.lat.toFixed(6), v.lon.toFixed(6), v.ht, sl.type === 'wez' ? v.rng : 0]), sl.bands!.map(b => [b.alt, b.ref, b.col])]);
}
export function vsResult(sl: Slide): VsEntry {
  const key = vsKey(sl);
  let r = VSC.get(sl.id);
  if (!r || r.key !== key) {
    const rr: VsEntry = { key, busy: true };
    r = rr;
    VSC.set(sl.id, rr);
    setTimeout(() => {
      if (VSC.get(sl.id) !== rr) return;
      vsCompute(sl)
        .then(x => { if (VSC.get(sl.id) === rr) { rr.busy = false; rr.x = x; if (vsSlide() === sl) { drawVS(); vsStat(); } } })
        .catch(e => { if (VSC.get(sl.id) === rr) { rr.busy = false; rr.err = e.message; if (vsSlide() === sl) { drawVS(); vsStat(); } } });
    }, 60);
  }
  return r;
}

function vsStat(): void {
  const sl = vsSlide();
  if (!sl) return;
  const r = VSC.get(sl.id), el = document.getElementById('vsstat-' + sl.type);
  if (el) el.textContent = !r || !sl.vp!.length ? '' : r.busy ? 'Computing…' : r.err || '';
}

function missile(K: number, col: string): string {
  return `<g transform="scale(${K})"><path d="M0 -10L1.5 -7.3V-3L4 0.8H1.5V5.2L4.3 9.6H-4.3L-1.5 5.2V0.8H-4L-1.5 -3V-7.3Z" fill="${col}" stroke="#000" stroke-width=".8" stroke-linejoin="round"/><path d="M0 -2.6V-0.2M0 6.4V9.6" stroke="#000" stroke-width=".6"/></g>`;
}

export function drawVS(): void {
  const g = document.getElementById('ovs'), gx = document.getElementById('ovsx');
  if (!g || !gx) return;
  const sl = vsSlide();
  if (!sl || !fc) { g.innerHTML = ''; gx.innerHTML = ''; if (VR.length) { VR = []; relabel(); } return; }
  const K = SK(), r = sl.vp!.length ? vsResult(sl) : null, prev = JSON.stringify(VR);
  VR = [];
  let defs = '', fill = '';
  if (r && r.x) {
    const hs = (6 * K).toFixed(2);
    sl.bands!.forEach((b, k) => { defs += `<pattern id="vh${k}" width="${hs}" height="${hs}" patternUnits="userSpaceOnUse"><path d="M0 0H${hs}M0 0V${hs}" stroke="${b.col}" stroke-width="${(.9 * K).toFixed(2)}"/></pattern>`; });
    for (let k = r.x.bands.length - 1; k >= 0; k--) {
      const b = r.x.bands[k];
      if (!b.d) continue;
      fill += `<path d="${b.d}" fill="${b.col}" fill-opacity=".14" fill-rule="evenodd"/><path d="${b.d}" fill="url(#vh${k})" fill-rule="evenodd"/><path d="${b.d}" fill="none" stroke="${b.col}" stroke-width="${(1.6 * K).toFixed(2)}" stroke-linejoin="round"/>`;
    }
  }
  let rings = '';
  if (sl.type === 'wez') for (const v of sl.vp!) {
    if (!(+v.rng! > 0)) continue;
    const [x, y] = P(v.lat, v.lon);
    rings += `<circle cx="${x}" cy="${y}" r="${+v.rng! * 1000 / mpx()}" fill="none" stroke="#8b0d0d" stroke-width="${2.6 * K}"/>`;
  }
  g.innerHTML = `<defs>${defs}</defs>${fill}${rings}`;
  /* markers, labels, legend */
  let h = '';
  for (const v of sl.vp!) {
    const [x, y] = P(v.lat, v.lon), s = V.sel === v.id, nm = (v.name || '').toUpperCase(), w = tw(nm, '700 11px Arial') + 10;
    h += `<g transform="translate(${x} ${y})">${sl.type === 'wez' ? missile(K, '#e3141b') : `<g transform="scale(${K})"><path d="M0 0L-6 -14H6Z" fill="#e3141b" stroke="#000" stroke-width="1"/></g>`}</g>`;
    if (nm) h += `<g transform="translate(${x} ${y}) scale(${K})"><rect x="${-w / 2}" y="12" width="${w}" height="16" fill="#fff" stroke="#000" stroke-width="1"/><text y="24" text-anchor="middle" font-family="Arial" font-weight="700" font-size="11">${esc(nm)}</text></g>`;
    h += `<circle class="hit" data-act="vpmove" data-id="${v.id}" cx="${x}" cy="${y}" r="${12 * K}" fill="#fff" fill-opacity=".01" ${s ? `stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"` : ''}/>`;
  }
  if (sl.bands!.length) {
    const L = BK, cw = 85, rh = 24, W = cw * 2, H = rh * (sl.bands!.length + 1);
    let lx: number, ly: number;
    if (sl.lg) [lx, ly] = P(sl.lg[0], sl.lg[1]); else { lx = 0; ly = PH - H * L; }
    lx = Math.max(0, Math.min(PW - W * L, lx));
    ly = Math.max(0, Math.min(PH - H * L, ly));
    VR.push({ x: lx, y: ly, w: W * L, h: H * L });
    let t = `<rect width="${W}" height="${rh}" fill="#000"/><text x="${cw / 2}" y="${rh / 2 + 5}" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="700" font-size="13.5">${sl.type === 'wez' ? 'ALT (A)' : 'ALT'}</text><text x="${cw * 1.5}" y="${rh / 2 + 5}" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="700" font-size="13.5">COLOR</text>`;
    sl.bands!.forEach((b, k) => {
      const y = rh * (k + 1), lab = `${b.alt}’${sl.type === 'wez' && b.ref === 'AGL' ? '' : ' ' + b.ref}`;
      t += `<rect y="${y}" width="${cw}" height="${rh}" fill="#d9d9d9" stroke="#000" stroke-width="1"/><text x="${cw / 2}" y="${y + rh / 2 + 5}" text-anchor="middle" font-family="Arial" font-size="13">${esc(lab)}</text><rect x="${cw}" y="${y}" width="${cw}" height="${rh}" fill="${b.col}" stroke="#000" stroke-width="1"/>`;
    });
    t += `<rect width="${W}" height="${H}" fill="none" stroke="#000" stroke-width="1.5"/>`;
    h += `<g class="hit" data-act="vplg" transform="translate(${lx} ${ly}) scale(${L})">${t}</g>`;
  }
  gx.innerHTML = h;
  if (JSON.stringify(VR) !== prev) relabel();
}

export function addVP(k: 'LP' | 'TH', lat: number, lon: number): void {
  const sl = vsSlide();
  if (!sl) return;
  const v: CoveragePoint = k === 'TH' ? { id: uid(), lat, lon, sys: '', name: 'THREAT', rng: '', ht: 10 } : { id: uid(), lat, lon, name: 'JTAC', ht: 6 };
  sl.vp!.push(v);
  V.sel = v.id;
  save(); drawVS(); vsEditor();
}

export function vsEditor(): void {
  const sl = vsSlide();
  if (!sl) return;
  const t = sl.type, box = $('ed-vp-' + t);
  const thOpts = (v: CoveragePoint) => `<option value="">Custom</option>` + (['SAM', 'ADA'] as const).map(g => `<optgroup label="${g}">${THREATS[g].map(([n]) => `<option${v.sys === n ? ' selected' : ''}>${esc(n)}</option>`).join('')}</optgroup>`).join('');
  box.innerHTML = sl.vp!.map(v => `<div class="card${V.sel === v.id ? ' sel' : ''}" data-vid="${v.id}">
    <div class="r"><span class="k">${t === 'wez' ? 'TH' : 'CP'}</span><input data-v="name" value="${esc(v.name || '')}" style="flex:1"><button class="x" data-vdel="${v.id}" title="Delete">&times;</button></div>
    ${t === 'wez' ? `<div class="r"><span class="lb">System</span><select data-v="sys" style="flex:1">${thOpts(v)}</select></div>` : ''}
    <div class="r"><span class="lb">Grid</span><input class="mono" data-v="grid" value="${gridOf(v.lat, v.lon)}" style="flex:1"></div>
    <div class="r">${t === 'wez' ? `<span class="lb">Range km</span><input data-v="rng" value="${esc(v.rng)}" style="width:52px">` : ''}<span class="lb">Ht ft AGL</span><input data-v="ht" value="${esc(v.ht)}" style="width:44px"></div></div>`).join('');
  $('bands-' + t).innerHTML = `<table class="bt"><tr><th>Alt ft</th><th>Ref</th><th>Color</th><th></th></tr>${sl.bands!.map((b, k) => `<tr data-bk="${k}"><td><input data-b="alt" value="${esc(b.alt)}" style="width:58px"></td><td><select data-b="ref"><option${b.ref === 'AGL' ? ' selected' : ''}>AGL</option><option${b.ref === 'MSL' ? ' selected' : ''}>MSL</option></select></td><td><input type="color" data-b="col" value="${b.col}"></td><td><button class="x" data-bdel="${k}" title="Delete">&times;</button></td></tr>`).join('')}</table><div class="btns"><button data-badd="1">+ Add altitude</button></div>`;
  vsStat();
}

const vpOf = (el: HTMLElement): CoveragePoint | null => {
  const c = el.closest('[data-vid]') as HTMLElement | null, sl = vsSlide();
  return c && sl ? sl.vp!.find(v => v.id === c.dataset.vid) || null : null;
};

export function initCoverage(): void {
  (['los', 'wez'] as const).forEach(t => {
    $('ed-vp-' + t).addEventListener('change', e => {
      const el = e.target as HTMLInputElement, v = vpOf(el);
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
      save(); drawVS(); vsEditor();
    });
    $('ed-vp-' + t).addEventListener('click', e => {
      const el = e.target as HTMLElement, d = el.closest('[data-vdel]') as HTMLElement | null, sl = vsSlide();
      if (d && sl) { sl.vp = sl.vp!.filter(v => v.id !== d.dataset.vdel); save(); drawVS(); vsEditor(); return; }
      const v = vpOf(el);
      if (v && V.sel !== v.id) {
        V.sel = v.id;
        document.querySelectorAll<HTMLElement>(`#ed-vp-${t} .card`).forEach(c => c.classList.toggle('sel', c.dataset.vid === v.id));
        drawVS();
      }
    });
    $('bands-' + t).addEventListener('change', e => {
      const el = e.target as HTMLInputElement, sl = vsSlide(), tr = el.closest('[data-bk]') as HTMLElement | null;
      if (!sl || !tr) return;
      const b: any = sl.bands![+tr.dataset.bk!], k = el.dataset.b!;
      if (k === 'alt') { const n = parseFloat(el.value); if (!isNaN(n)) b.alt = Math.round(n); } else b[k] = el.value;
      save(); drawVS(); vsEditor();
    });
    $('bands-' + t).addEventListener('click', e => {
      const sl = vsSlide();
      if (!sl) return;
      const el = e.target as HTMLElement, d = el.closest('[data-bdel]') as HTMLElement | null;
      if (d) { sl.bands!.splice(+d.dataset.bdel!, 1); save(); drawVS(); vsEditor(); return; }
      if (el.closest('[data-badd]')) {
        const l = sl.bands![sl.bands!.length - 1];
        sl.bands!.push({ alt: l ? l.alt + 500 : 300, ref: l ? l.ref : 'AGL', col: '#ff00ff' });
        save(); drawVS(); vsEditor();
      }
    });
  });
  $('addlp').onclick = () => { if (adding && adding.kind === 'LP') { setMode(null); return; } if (draft) stopAdd(); setMode({ kind: 'LP' }); };
  $('addth').onclick = () => { if (adding && adding.kind === 'TH') { setMode(null); return; } if (draft) stopAdd(); setMode({ kind: 'TH' }); };

  let vdrag: { act: string; v: CoveragePoint | null; sl: Slide; start: [number, number]; o: [number, number]; moved: boolean } | null = null;
  $('ovsx').addEventListener('pointerdown', e => {
    if (adding || pickFor) return;
    const t = (e.target as Element).closest('[data-act]') as SVGElement | null, sl = vsSlide();
    if (!t || !sl) return;
    e.preventDefault(); e.stopPropagation();
    const m = (t.getAttribute('transform') || '').match(/translate\(([-\d.e]+) ([-\d.e]+)\)/);
    const v = t.dataset.act === 'vpmove' ? sl.vp!.find(x => x.id === t.dataset.id) || null : null;
    vdrag = { act: t.dataset.act!, v, sl, start: pagePt(e), o: v ? P(v.lat, v.lon) : m ? [+m[1], +m[2]] : [0, 0], moved: false };
    $('ovsx').setPointerCapture(e.pointerId);
  });
  $('ovsx').addEventListener('pointermove', e => {
    if (!vdrag) return;
    const [x, y] = pagePt(e), dx = x - vdrag.start[0], dy = y - vdrag.start[1];
    if (!vdrag.moved && Math.hypot(dx, dy) < 3) return;
    vdrag.moved = true;
    const ll = LL(vdrag.o[0] + dx, vdrag.o[1] + dy);
    if (vdrag.v) { vdrag.v.lat = ll[0]; vdrag.v.lon = ll[1]; } else vdrag.sl.lg = ll;
    drawVS();
  });
  $('ovsx').addEventListener('pointerup', () => {
    if (!vdrag) return;
    const { v } = vdrag;
    vdrag = null;
    if (v) V.sel = v.id;
    save(); drawVS(); vsEditor();
  });
}
