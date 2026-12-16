/* Contour lines from Terrarium elevation tiles, drawn over the OAD page. */
import { contours } from 'd3-contour';
import { S } from '../state';
import { $ } from '../lib/dom';
import { R2D } from '../lib/mgrs';
import { M2FT } from '../lib/geo';
import { demUrl, loadImg, decodeTerrarium } from '../terrain/dem';
import { omap, fc, PW, PH, OW, OH, ROT, c2p } from './page';

interface DemGrid { z: number; cw: number; ch: number; e: Float32Array; px0: number; py0: number }
let demCache: { key: string; p: Promise<DemGrid> | null } = { key: '', p: null };
let contSeq = 0;

/** Elevation grid (ft) covering the page, in DEM tile pixels at zoom z. */
function demGrid(): Promise<DemGrid & { k: number; ox: number; oy: number }> {
  const Z = omap.getZoom(), z = Math.max(8, Math.min(14, Math.round(Z))), k = 2 ** (Z - z);
  const o = omap.project(omap.containerPointToLatLng([0, 0]), Z);
  const m = 24, gx0 = Math.floor((o.x - m) / k), gy0 = Math.floor((o.y - m) / k), gx1 = Math.ceil((o.x + OW + m) / k), gy1 = Math.ceil((o.y + OH + m) / k);
  const tx0 = Math.floor(gx0 / 256), ty0 = Math.floor(gy0 / 256), tx1 = Math.floor(gx1 / 256), ty1 = Math.floor(gy1 / 256);
  const key = [z, tx0, ty0, tx1, ty1].join('/');
  if (demCache.key === key) return demCache.p!.then(g => Object.assign({}, g, { k, ox: o.x, oy: o.y }));
  const cw = (tx1 - tx0 + 1) * 256, ch = (ty1 - ty0 + 1) * 256, cv = document.createElement('canvas');
  cv.width = cw; cv.height = ch;
  const cx = cv.getContext('2d', { willReadFrequently: true })!;
  const jobs: Promise<void>[] = [];
  for (let ty = ty0; ty <= ty1; ty++) for (let tx = tx0; tx <= tx1; tx++)
    jobs.push(loadImg(demUrl(z, tx, ty)).then(i => cx.drawImage(i, (tx - tx0) * 256, (ty - ty0) * 256)));
  const p = Promise.all(jobs).then(() => {
    const d = cx.getImageData(0, 0, cw, ch).data, n = cw * ch, e = new Float32Array(n);
    for (let i = 0; i < n; i++) { const j = i * 4; e[i] = decodeTerrarium(d[j], d[j + 1], d[j + 2]) * M2FT; }
    /* light 3x3 smoothing so lines are not jagged */
    const s = new Float32Array(n);
    for (let y = 0; y < ch; y++) for (let x = 0; x < cw; x++) {
      let t = 0, c = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= ch) continue;
        for (let dx = -1; dx <= 1; dx++) { const xx = x + dx; if (xx < 0 || xx >= cw) continue; t += e[yy * cw + xx]; c++; }
      }
      s[y * cw + x] = t / c;
    }
    return { z, cw, ch, e: s, px0: tx0 * 256, py0: ty0 * 256 };
  });
  demCache = { key, p };
  p.catch(() => { demCache = { key: '', p: null }; });
  return p.then(g => Object.assign({}, g, { k, ox: o.x, oy: o.y }));
}

export function drawContours(): void {
  const svg = $('ocont'), seq = ++contSeq;
  if (S.obase !== 'contour' || !fc) { svg.innerHTML = ''; return; }
  const iv = Math.max(5, +S.cint || 50), ix = Math.max(2, +S.cidx || 5);
  demGrid().then(g => {
    if (seq !== contSeq) return;
    /* only contour the cells that land on the page */
    let lo = 1e9, hi = -1e9;
    const X0 = Math.max(0, Math.floor(g.ox / g.k - g.px0)), Y0 = Math.max(0, Math.floor(g.oy / g.k - g.py0));
    const X1 = Math.min(g.cw, Math.ceil((g.ox + OW) / g.k - g.px0)), Y1 = Math.min(g.ch, Math.ceil((g.oy + OH) / g.k - g.py0));
    for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) { const v = g.e[y * g.cw + x]; if (v < lo) lo = v; if (v > hi) hi = v; }
    const th: number[] = [];
    for (let t = Math.ceil(lo / iv) * iv; t <= hi; t += iv) th.push(t);
    if (th.length > 400) { svg.innerHTML = ''; return; }
    const cs = contours().size([g.cw, g.ch]).smooth(true).thresholds(th)(g.e as unknown as number[]);
    const P = (pt: number[]) => [((pt[0] + g.px0) * g.k - g.ox).toFixed(1), ((pt[1] + g.py0) * g.k - g.oy).toFixed(1)];
    /* contours are drawn in the map container, which turns with the map; page tests go through c2p */
    const onPage = (x: number, y: number) => { const [a, b] = c2p(x, y); return a > -2 && a < PW + 2 && b > -2 && b < PH + 2; };
    let minor = '', major = '';
    const labels: { x: number; y: number; ang: number; v: number; len: number }[] = [];
    for (const c of cs) {
      const isIdx = Math.round(c.value / iv) % ix === 0;
      let d = '';
      for (const poly of c.coordinates) for (const ring of poly) {
        /* drop the outline the contour algorithm adds along the grid edge */
        let seg: number[][] = [];
        const segs: number[][][] = [];
        for (const q of ring) {
          const edge = q[0] <= 0.5 || q[1] <= 0.5 || q[0] >= g.cw - 0.5 || q[1] >= g.ch - 0.5;
          if (edge) { if (seg.length > 1) segs.push(seg); seg = []; } else seg.push(q);
        }
        if (seg.length > 1) segs.push(seg);
        for (const sg of segs) {
          const pts = sg.map(P);
          d += 'M' + pts.map(p => p.join(' ')).join('L');
          if (isIdx && pts.length > 40) {
            const mid = pts[Math.floor(pts.length / 2)], a = pts[Math.floor(pts.length / 2) - 3], b = pts[Math.floor(pts.length / 2) + 3];
            if (onPage(+mid[0], +mid[1])) labels.push({ x: +mid[0], y: +mid[1], ang: Math.atan2(+b[1] - +a[1], +b[0] - +a[0]) * R2D, v: c.value, len: pts.length });
          }
        }
      }
      if (isIdx) major += d; else minor += d;
    }
    /* sparse labels on index contours */
    labels.sort((a, b) => b.len - a.len);
    const keep: typeof labels = [];
    for (const l of labels) {
      if (keep.length >= 24) break;
      const [px, py] = c2p(l.x, l.y);
      if (px < 30 || px > PW - 30 || py < 20 || py > PH - 20) continue;
      if (keep.some(o => Math.hypot(o.x - l.x, o.y - l.y) < 120)) continue;
      keep.push(l);
    }
    const lt = keep.map(l => {
      /* keep labels upright on the page */
      let a = l.ang + ROT;
      if (a > 90) a -= 180;
      if (a < -90) a += 180;
      a -= ROT;
      return `<text x="${l.x}" y="${l.y}" transform="rotate(${a.toFixed(0)} ${l.x} ${l.y})" dy="3" text-anchor="middle" font-family="Arial" font-size="9" fill="#333" stroke="#fff" stroke-width="3" paint-order="stroke">${Math.round(l.v)}</text>`;
    }).join('');
    svg.innerHTML = `<rect width="${OW}" height="${OH}" fill="#fff"/><path d="${minor}" fill="none" stroke="#6b6b6b" stroke-width=".6"/><path d="${major}" fill="none" stroke="#2b2b2b" stroke-width="1.3"/>${lt}`;
  }).catch(() => { if (seq === contSeq) svg.innerHTML = ''; });
}
