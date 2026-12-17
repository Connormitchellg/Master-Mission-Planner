/* Elevation analysis slide: firing points, line-of-sight launch altitude, profile callouts. */
import { S, V, DB, PTS, save, curSlide } from '../state';
import { $, esc, flash, tw, uid } from '../lib/dom';
import { D2R, R2D, gridOf, parseLocNear, type LatLon } from '../lib/mgrs';
import { brg, distNM, M2FT, pad3 } from '../lib/geo';
import { demLoadLine, demLoadLineQuick, demAt, type TileSet } from '../terrain/dem';
import { lowestLos, shotNumbers, type LosAnalysis, type ShotNumbers } from '../analysis/los';
import type { FiringPoint, OverlayPoint } from '../data/types';
import { P, LL, PW, PH, fc, mpx, magOf, pagePt } from '../oad/page';
import { SK, trps } from '../oad/overlays';
import { adding, draft, setMode, stopAdd } from '../oad/overlayEditor';
import { relabel, type Rect } from '../oad/blocks';
import { drawVS } from './coverage';
import { fmEditor, initFireModes } from './fireModes';

const FPC: Record<string, string> = { green: '#18a148', red: '#e3141b', orange: '#f2a100', blue: '#1f6fe0', purple: '#8e44ad', black: '#000' };

const fpsOf = (): FiringPoint[] | null => {
  const s = curSlide();
  if (s.type !== 'elev') return null;
  if (!s.fps) s.fps = [];
  return s.fps;
};
/** Never a default: the TRP is always picked. */
const tgtOf = (fp: FiringPoint): OverlayPoint | null => fp.tgt ? PTS().find(q => q.kind === 'T' && q.id === fp.tgt) || null : null;

/** Profile from the firing point to the TRP every 10 m; each sample = highest terrain within 50 m. */
export async function analyze(a: LatLon, b: LatLon): Promise<LosAnalysis> {
  return analyzeTiles(a, b, await demLoadLine(a, b, 120));
}

/** First answer from quick tiles (10 m DEM where US lidar is not cached yet); final = same as analyze(). */
export async function analyzeQuick(a: LatLon, b: LatLon): Promise<{ x: LosAnalysis; final: boolean }> {
  const q = await demLoadLineQuick(a, b, 120);
  return { x: analyzeTiles(a, b, q.T), final: q.final };
}

function analyzeTiles(a: LatLon, b: LatLon, T: TileSet): LosAnalysis {
  const D = distNM(a, b) * 1852, cl = Math.cos(a[0] * D2R);
  const R = 50, off: number[][] = [];
  for (let dx = -R; dx <= R; dx += 10) for (let dy = -R; dy <= R; dy += 10) if (dx * dx + dy * dy <= R * R) off.push([dy / 111320, dx / (111320 * cl)]);
  const N = Math.max(2, Math.ceil(D / 10)), prof: [number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const f = i / N, la = a[0] + (b[0] - a[0]) * f, lo = a[1] + (b[1] - a[1]) * f;
    let h = -1e9;
    for (const [p, q] of off) { const v = demAt(T, la + p, lo + q); if (v > h) h = v; }
    prof.push([f * D, h * M2FT]);
  }
  if (prof.some(p => !isFinite(p[1]))) throw new Error('Terrain tiles did not load');
  const g0 = demAt(T, a[0], a[1]) * M2FT, tz = demAt(T, b[0], b[1]) * M2FT;
  const { need, crit } = lowestLos(prof, D, tz);
  return { D, prof, g0, tz, need, crit };
}

type FpResult = { none?: boolean; busy?: boolean; prelim?: boolean; err?: string; t?: OverlayPoint; x?: LosAnalysis; mhdg?: string } & Partial<ShotNumbers>;
/** busy until the final answer; a = first answer meanwhile (prelim), then the final one. */
type Res = { key: string; busy: boolean; prelim?: boolean; a?: LosAnalysis; err?: string };
const RES = new Map<string, Res>();

export function fpResult(fp: FiringPoint): FpResult {
  const t = tgtOf(fp);
  if (!t) return { none: true, err: 'No TRP selected' };
  const key = [fp.lat.toFixed(6), fp.lon.toFixed(6), t.lat.toFixed(6), t.lon.toFixed(6)].join();
  let r = RES.get(fp.id);
  if (!r || r.key !== key) {
    const rr: Res = { key, busy: true };
    r = rr;
    RES.set(fp.id, rr);
    const show = () => { drawElev(); if (curSlide().type === 'elev') fpEditor(); };
    const a: LatLon = [fp.lat, fp.lon], b: LatLon = [t.lat, t.lon];
    /* the quick pass answers in a second or two; the full pass replaces it when the lidar arrives */
    analyzeQuick(a, b)
      .then(q => { if (RES.get(fp.id) === rr && rr.busy) { rr.a = q.x; rr.prelim = !q.final; if (q.final) rr.busy = false; show(); } })
      .catch(() => { /* the full pass reports errors */ });
    analyze(a, b)
      .then(x => { if (RES.get(fp.id) === rr) { const was = rr.busy; rr.busy = false; rr.prelim = false; rr.a = x; rr.err = undefined; if (was) show(); } })
      .catch(e => { if (RES.get(fp.id) === rr) { rr.busy = false; if (rr.a) rr.prelim = false; else rr.err = e.message; show(); } });
  }
  if (r.busy && !r.a) return { busy: true, t };
  if (r.err) return { err: r.err, t };
  const x = r.a!;
  const n = shotNumbers(x, { minAgl: +fp.minagl || 0, altOverride: +fp.alt, targetElev: typeof t.elev === 'number' ? t.elev : null, modes: DB.fire });
  return { t, x, prelim: r.prelim, mhdg: pad3(magOf(brg([fp.lat, fp.lon], [t.lat, t.lon]))), ...n };
}

/** Filler marker and note color. */
export const FILLER = '#d0021b';
type BoxLine = { t: string; gen?: boolean; note?: boolean };

function boxLines(r: FpResult): BoxLine[] {
  const L: BoxLine[] = [];
  const mode = (n: string, m: { tof: number | null; cc: number | null; generic: boolean }) => {
    const p = [m.tof != null ? `${m.tof} sec TOF` : '', m.cc != null ? `CC ${m.cc}’ MSL` : ''].filter(Boolean).join(' / ');
    L.push({ t: `${n}: ${p || 'out of range'}`, gen: m.generic && !!p });
  };
  L.push({ t: `${r.mhdg}° @ ${r.km!.toFixed(1)} KM` });
  L.push({ t: `(${r.agl}’ AGL / ${r.msl}’ MSL) ${r.hat}’ HAT` });
  mode('HIGH', r.hi!);
  if (r.lo) {
    const a = r.lo.at;
    if (a) L.push({ t: `LOW @ ${a.km.toFixed(1)} KM: (${a.agl}’ AGL / ${a.msl}’ MSL) ${a.hat}’ HAT` });
    mode('LOW', r.lo);
  }
  if (L.some(l => l.gen)) L.push({ t: '* Filler data', note: true });
  return L;
}
const lineText = (l: BoxLine) => l.t + (l.gen ? '*' : '');

/** JMPS-style terrain profile: gray field, black terrain, teal 1000 ft lines, white line of sight, points 1 and 2. */
function profSvg(r: FpResult, W: number, H: number): string {
  const x = r.x!, P2 = x.prof, ys = P2.map(p => p[1]);
  const lo = Math.min(...ys), hi = Math.max(...ys, r.msl!, x.tz, r.lo && r.lo.at ? r.lo.at.msl : -1e9);
  const span = Math.max(1200, hi - lo), y0 = Math.max(-1000, lo - span * .45), y1 = hi + span * .3, X0 = 7, X1 = W - 9;
  const X = (d: number) => X0 + (X1 - X0) * d / x.D, Y = (v: number) => H - (v - y0) / (y1 - y0) * H;
  let s = `<rect width="${W}" height="${H}" fill="#c0c0c0"/>`;
  const st = (y1 - y0) > 6000 ? 2000 : 1000;
  for (let v = Math.ceil(y0 / st) * st; v < y1; v += st) {
    const y = Y(v);
    s += `<line x1="${X0}" y1="${y}" x2="${W}" y2="${y}" stroke="#118f8f" stroke-width=".8"/><text x="${X0 + 2}" y="${y - 2}" font-size="6.5" font-family="Arial" fill="#0b6f6f">${v}ft</text>`;
  }
  const nm = x.D / 1852;
  for (let n = 1; n < nm; n++) {
    const xx = X(n * 1852);
    s += `<line x1="${xx}" y1="0" x2="${xx}" y2="${H}" stroke="#118f8f" stroke-width=".8"/><text x="${xx + 2}" y="7" font-size="6.5" font-family="Arial" fill="#000">${n}</text>`;
  }
  s += `<text x="${X0 + 2}" y="7" font-size="6.5" font-family="Arial" fill="#000">0nm</text><line x1="${X0}" y1="0" x2="${X0}" y2="${H}" stroke="#118f8f" stroke-width=".8"/>`;
  const step = Math.max(1, Math.floor(P2.length / 400));
  let d = `M${X0} ${H}`;
  for (let i = 0; i < P2.length; i += step) d += `L${X(P2[i][0]).toFixed(1)} ${Y(P2[i][1]).toFixed(1)}`;
  d += `L${X1} ${Y(P2[P2.length - 1][1]).toFixed(1)}L${X1} ${H}Z`;
  s += `<path d="${d}" fill="#000"/>`;
  const ya = Y(r.msl!), yb = Y(x.tz);
  s += `<line x1="${X0}" y1="${ya}" x2="${X1}" y2="${yb}" stroke="#fff" stroke-width="1.3"/>`;
  const at = r.lo && r.lo.at;
  if (at) {
    const xl = X(at.d), yl = Y(at.msl);
    s += `<line x1="${xl}" y1="${yl}" x2="${X1}" y2="${yb}" stroke="#fff" stroke-width="1" stroke-dasharray="3 2"/><circle cx="${xl}" cy="${yl}" r="3.5" fill="#fff" stroke="#000" stroke-width="1"/>`;
  }
  s += `<circle cx="${X0}" cy="${ya}" r="5.5" fill="#1424e8" stroke="#000" stroke-width=".8"/><text x="${X0}" y="${ya + 2.6}" text-anchor="middle" font-size="7.5" font-weight="700" font-family="Arial" fill="#fff">1</text>`;
  s += `<circle cx="${X1}" cy="${yb}" r="5.5" fill="#fff" stroke="#000" stroke-width="1"/><text x="${X1}" y="${yb + 2.6}" text-anchor="middle" font-size="7.5" font-weight="700" font-family="Arial" fill="#000">2</text>`;
  return s;
}

/** Callout rectangles: edge grid labels move clear of them like the blocks. */
export let ER: Rect[] = [];

export function drawElev(): void {
  drawVS();
  const g = document.getElementById('oelev');
  if (!g) return;
  const fps = fpsOf();
  if (!fps || !fc) { g.innerHTML = ''; if (ER.length) { ER = []; relabel(); } return; }
  const K = SK(), prevER = JSON.stringify(ER);
  ER = [];
  let shots = '', boxes = '', tips = '';
  for (const fp of fps) {
    const r = fpResult(fp), col = '#000', [fx, fy] = P(fp.lat, fp.lon), s = V.sel === fp.id;
    if (r.none) { shots += `<circle class="hit" data-act="fpmove" data-id="${fp.id}" cx="${fx}" cy="${fy}" r="${6 * K}" fill="#ff3d1f" stroke="#000" stroke-width="${K}"/>`; continue; }
    if (r.t) {
      const [tx, ty] = P(r.t.lat, r.t.lon), an = Math.atan2(ty - fy, tx - fx), c = Math.cos(an), sn = Math.sin(an), ex = tx - c * 7 * K, ey = ty - sn * 7 * K;
      shots += `<line x1="${fx}" y1="${fy}" x2="${ex - c * 10 * K}" y2="${ey - sn * 10 * K}" stroke="#ff3d1f" stroke-width="${3.4 * K}"/><g transform="translate(${ex} ${ey}) rotate(${an * R2D}) scale(${K})"><path d="M2 0L-13 7L-13 -7Z" fill="#ff3d1f"/></g>`;
      const at = r.lo && r.lo.at && r.x ? r.lo.at : null;
      if (at) { const f = at.d / r.x!.D, lx = fx + (tx - fx) * f, ly = fy + (ty - fy) * f; shots += `<circle cx="${lx}" cy="${ly}" r="${4.5 * K}" fill="#fff" stroke="#000" stroke-width="${1.2 * K}"/>`; }
      tips += `<circle class="tip" data-act="fprepick" data-id="${fp.id}" cx="${ex - c * 5 * K}" cy="${ey - sn * 5 * K}" r="${11 * K}" fill="#fff" fill-opacity=".01"><title>Select TRP</title></circle>`;
      if (r.km) {
        let a = an * R2D;
        if (a > 90) a -= 180;
        if (a < -90) a += 180;
        const t = `${r.km.toFixed(1)}km (${r.mhdg}⁰)`, w = tw(t, '400 10px Arial') + 10, mx = fx + (tx - fx) * .42, my = fy + (ty - fy) * .42, o = -12;
        shots += `<g transform="translate(${mx} ${my}) rotate(${a}) scale(${K}) translate(0 ${o})"><rect x="${-w / 2}" y="-7.5" width="${w}" height="15" fill="#fff" stroke="#000" stroke-width="1"/><text y="3.6" text-anchor="middle" font-family="Arial" font-size="10">${esc(t)}</text></g>`;
      }
    }
    shots += `<circle class="hit" data-act="fpmove" data-id="${fp.id}" cx="${fx}" cy="${fy}" r="${9 * K}" fill="#ff3d1f" fill-opacity="${s ? .35 : .01}" ${s ? `stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"` : ''}/>`;
    /* callout: profile on top, text box below */
    const lines: BoxLine[] = r.x ? boxLines(r) : [{ t: r.busy ? 'Computing line of sight…' : (r.err || '') }];
    const W = Math.max(210, Math.ceil(Math.max(...lines.map(l => tw(lineText(l), '400 11px Arial'))) + 16)), H = 100, th = 8 + 15 + lines.length * 14, bh = H + th + 4;
    let bx: number | null = null, by: number | null = null;
    if (fp.bll) [bx, by] = P(fp.bll[0], fp.bll[1]);
    if (bx == null || by == null) { bx = fx - W * K / 2 + (fx < PW / 2 ? -60 : 60) * K; by = fy < PH / 2 ? fy + 26 * K : fy - bh * K - 26 * K; }
    bx = Math.max(0, Math.min(PW - W * K, bx));
    by = Math.max(0, Math.min(PH - bh * K, by));
    ER.push({ x: bx, y: by, w: W * K, h: bh * K });
    let b = `<rect x="0" y="0" width="${W}" height="${H}" fill="#c0c0c0" stroke="${col}" stroke-width="2"/>`;
    b += r.x ? `<svg x="1" y="1" width="${W - 2}" height="${H - 2}" viewBox="0 0 ${W - 2} ${H - 2}">${profSvg(r, W - 2, H - 2)}</svg>` : '';
    b += `<rect x="0" y="${H + 4}" width="${W}" height="${th}" fill="#fff" stroke="${col}" stroke-width="3"/>`;
    const ty0 = H + 4 + 16;
    b += `<text x="7" y="${ty0}" font-family="Arial" font-weight="700" font-size="11.5" text-decoration="underline">${esc(fp.name)}</text>`;
    lines.forEach((l, i) => {
      const y = ty0 + 15 + i * 14;
      b += l.note ? `<text x="7" y="${y}" font-family="Arial" font-size="11" fill="${FILLER}">${esc(l.t)}</text>`
        : `<text x="7" y="${y}" font-family="Arial" font-size="11">${esc(l.t)}${l.gen ? `<tspan fill="${FILLER}">*</tspan>` : ''}</text>`;
    });
    boxes += `<g class="hit" data-act="fpbox" data-id="${fp.id}" transform="translate(${bx} ${by}) scale(${K})">${b}</g>`;
  }
  g.innerHTML = shots + boxes + tips;
  if (JSON.stringify(ER) !== prevER) relabel();
}

const resText = (r: FpResult) => r.x ? `Lowest LOS altitude: ${r.losMin}’ MSL\n${boxLines(r).map(lineText).join('\n')}${r.prelim ? '\nRefining…' : ''}` : (r.busy ? 'Computing…' : r.err || '');

export function fpEditor(): void {
  const fps = fpsOf();
  if (!fps) { $('ed-fp').innerHTML = ''; return; }
  if (!$('ed-fm').contains(document.activeElement)) fmEditor();
  $('ct-fp').textContent = fps.length ? String(fps.length) : '';
  const box = $('ed-fp');
  if (box.contains(document.activeElement) && box.querySelectorAll('[data-fid]').length === fps.length) {
    for (const fp of fps) { const el = box.querySelector(`[data-fid="${fp.id}"] .res`); if (el) el.textContent = resText(fpResult(fp)); }
    return;
  }
  const tg = trps();
  $('ed-fp').innerHTML = fps.map(fp => {
    const r = fpResult(fp);
    return `<div class="card${V.sel === fp.id ? ' sel' : ''}" data-fid="${fp.id}">
    <div class="r"><span class="k">FP</span><input data-g="name" value="${esc(fp.name)}" style="flex:1"><button class="x" data-fdel="${fp.id}" title="Delete">&times;</button></div>
    <div class="r"><span class="lb">Grid</span><input class="mono" data-g="grid" value="${gridOf(fp.lat, fp.lon)}" style="flex:1"><span class="lb">TRP</span><button data-pick="${fp.id}" style="padding:2px 7px;font-size:12px" title="Select TRP">Pick</button><select data-g="tgt" style="width:0;flex:1"><option value="">select…</option>${tg.map(t => `<option value="${t.id}" ${tgtOf(fp) === t ? 'selected' : ''}>${esc(t.num + ' ' + t.name)}</option>`).join('')}</select></div>
    <div class="r"><span class="lb">Min AGL</span><input data-g="minagl" value="${esc(fp.minagl || '')}" placeholder="0" style="width:52px"><span class="lb">Alt</span><input data-g="alt" value="${esc(fp.alt || '')}" placeholder="auto" title="Altitude override, ft MSL" style="width:56px"></div>
    <div class="res">${esc(resText(r))}</div></div>`;
  }).join('');
}

export function addFP(lat: number, lon: number): void {
  const fps = fpsOf();
  if (!fps) return;
  const [x, y] = P(lat, lon);
  let name = 'FP ' + (fps.length + 1);
  for (const p of PTS()) if (p.kind === 'HA' || p.kind === 'BP') {
    const [cx, cy] = P(p.lat, p.lon), w = p.wk! * 1000 / mpx() / 2, h = p.hk! * 1000 / mpx() / 2;
    if (Math.abs(x - cx) <= w && Math.abs(y - cy) <= h) { name = p.kind + ' ' + p.name; break; }
  }
  const cols = Object.keys(FPC), fp: FiringPoint = { id: uid(), name, lat, lon, tgt: '', color: cols[fps.length % 4] === 'green' ? 'green' : cols[fps.length % 4], minagl: '', alt: '' };
  fps.push(fp);
  V.sel = fp.id;
  save(); drawElev(); fpEditor(); startPick(fp);
}

/* after placing a firing point, click its TRP on the OAD */
export let pickFor: string | null = null;
let skipClick = false;
function startPick(fp: FiringPoint): void {
  if (!PTS().some(q => q.kind === 'T')) { flash('No TRPs on this OAD.'); return; }
  setTimeout(() => { pickFor = fp.id; }, 0);
  $('page').classList.add('adding');
  $('pickmsg').textContent = `Select a TRP: ${fp.name}`;
  $('pickmsg').style.display = 'block';
}
function stopPick(): void { pickFor = null; if (!adding) $('page').classList.remove('adding'); $('pickmsg').style.display = 'none'; }

export function initElevation(): void {
  initFireModes(() => { drawElev(); fpEditor(); });
  $('ed-fp').addEventListener('change', e => {
    const t = e.target as HTMLInputElement, fp = fpOf(t);
    if (!fp) return;
    const k = t.dataset.g, v = t.value;
    if (k === 'grid') {
      const r = parseLocNear(v, fc!);
      if (!r) { flash('Invalid grid.'); t.value = gridOf(fp.lat, fp.lon); return; }
      fp.lat = r[0]; fp.lon = r[1];
    } else if (k === 'tgt') fp.tgt = v;
    else if (k === 'color') fp.color = v;
    else if (k === 'minagl') fp.minagl = v.trim();
    else if (k === 'alt') fp.alt = v.trim();
    else if (k === 'name') fp.name = v.toUpperCase();
    save(); drawElev(); fpEditor();
  });
  $('ed-fp').addEventListener('input', e => {
    const t = e.target as HTMLInputElement, fp = fpOf(t);
    if (fp && t.dataset.g === 'name') { fp.name = t.value.toUpperCase(); save(); drawElev(); }
  });
  $('ed-fp').addEventListener('click', e => {
    const tg = e.target as HTMLElement;
    const pk = tg.closest('[data-pick]') as HTMLElement | null;
    if (pk) { const f = (fpsOf() || []).find(x => x.id === pk.dataset.pick); if (f) { pickFor = null; startPick(f); } return; }
    const d = tg.closest('[data-fdel]') as HTMLElement | null, fps = fpsOf();
    if (d && fps) { const i = fps.findIndex(f => f.id === d.dataset.fdel); if (i >= 0) fps.splice(i, 1); save(); drawElev(); fpEditor(); return; }
    const fp = fpOf(tg);
    if (fp && V.sel !== fp.id) {
      V.sel = fp.id;
      document.querySelectorAll<HTMLElement>('#ed-fp .card').forEach(c => c.classList.toggle('sel', c.dataset.fid === fp.id));
      drawElev();
    }
  });
  $('addfp').onclick = () => {
    if (adding && adding.kind === 'FP') { setMode(null); return; }
    if (draft) stopAdd();
    setMode({ kind: 'FP' });
    $('addfp').classList.add('on');
  };
  $('page').addEventListener('click', e => {
    if (skipClick) { skipClick = false; return; }
    if (!pickFor) return;
    const fp = (fpsOf() || []).find(f => f.id === pickFor);
    if (!fp) { stopPick(); return; }
    const [x, y] = pagePt(e), K = SK();
    let best: OverlayPoint | null = null, bd = 28 * K;
    for (const t of PTS().filter(q => q.kind === 'T')) { const [tx, ty] = P(t.lat, t.lon), d = Math.hypot(tx - x, ty - y); if (d < bd) { bd = d; best = t; } }
    if (!best) { flash('Select a TRP.'); return; }
    fp.tgt = best.id;
    stopPick(); save(); drawElev(); fpEditor();
  });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && pickFor) stopPick(); });

  let edrag: { act: string; fp: FiringPoint; start: [number, number]; o: [number, number]; b: [number, number] | null; moved: boolean } | null = null;
  $('oelev').addEventListener('pointerdown', e => {
    if (adding || pickFor) return;
    const t = (e.target as Element).closest('[data-act]') as SVGElement | null;
    if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const fp = (fpsOf() || []).find(f => f.id === t.dataset.id);
    if (!fp) return;
    if (t.dataset.act === 'fprepick') { skipClick = true; V.sel = fp.id; startPick(fp); return; }
    const g = t.getAttribute('transform') || '', m = g.match(/translate\(([-\d.e]+) ([-\d.e]+)\)/);
    edrag = { act: t.dataset.act!, fp, start: pagePt(e), o: P(fp.lat, fp.lon), b: m ? [+m[1], +m[2]] : null, moved: false };
    $('oelev').setPointerCapture(e.pointerId);
  });
  $('oelev').addEventListener('pointermove', e => {
    if (!edrag) return;
    const [x, y] = pagePt(e), dx = x - edrag.start[0], dy = y - edrag.start[1];
    if (!edrag.moved && Math.hypot(dx, dy) < 3) return;
    edrag.moved = true;
    const fp = edrag.fp;
    if (edrag.act === 'fpmove') { const ll = LL(edrag.o[0] + dx, edrag.o[1] + dy); fp.lat = ll[0]; fp.lon = ll[1]; }
    else if (edrag.b) fp.bll = LL(edrag.b[0] + dx, edrag.b[1] + dy);
    drawElev();
  });
  $('oelev').addEventListener('pointerup', () => {
    if (!edrag) return;
    const { fp } = edrag;
    edrag = null;
    V.sel = fp.id;
    save(); drawElev(); fpEditor();
    const c = document.querySelector(`#ed-fp [data-fid="${fp.id}"]`);
    if (c) c.scrollIntoView({ block: 'nearest' });
  });
}

const fpOf = (el: HTMLElement): FiringPoint | null => {
  const c = el.closest('[data-fid]') as HTMLElement | null, fps = fpsOf();
  return c && fps ? fps.find(f => f.id === c.dataset.fid) || null : null;
};
