/* Drawing overlays on the OAD: TRPs, waypoints, IPs, HAs, BPs, OPs and lines. */
import { S, V, DB, PTS, LNS, SHP } from '../state';
import { $, esc, tw } from '../lib/dom';
import { D2R, R2D } from '../lib/mgrs';
import { brg, distNM, pad3 } from '../lib/geo';
import type { OverlayLine, OverlayPoint, OverlayShape, PointKind } from '../data/types';
import { nextPointNum } from '../data/brief';
import { syncRoutes } from '../data/routes';
import { DASH, drawColor } from '../data/drawing';
import { P, LL, PW, PH, fc, mpx, magOf, pageAng } from './page';
import { edgeExit } from '../analysis/offmap';
import { draft } from './overlayEditor';
import { drawElev } from '../slides/elevation';
import { drawHM } from './hamap';
import { lineShown, pointShown, renderVisible } from './visible';

export const KN: Record<string, string> = { T: 'TRP', W: 'WPT', IP: 'IP', HA: 'HA', BP: 'BP', OP: 'OP', LZ: 'LZ', rect: 'square', circle: 'circle', cross: 'cross', FP: 'firing point', LP: 'comm point', TH: 'threat', HC: 'comm point', HT: 'threat' };
/** These share the W numbers and live in the WPT table. */
export const WK = ['W', 'IP', 'HA', 'BP', 'OP', 'LZ'];

const F_LBL = '700 10px Arial', F_ALT = '700 10px Arial', F_BAN = '700 14px Arial', F_FAH = '700 11px Arial', F_IP = '700 9.5px Arial';

export const numOf = (p: { num: string }): number => +String(p.num).replace(/\D/g, '') || 0;
export const nextNum = (kind: string): string => nextPointNum(S.points, kind as PointKind);
export const trps = (): OverlayPoint[] => PTS().filter(q => q.kind === 'T').sort((a, b) => numOf(a) - numOf(b));
function refTgt(p: OverlayPoint): OverlayPoint | null { const ts = trps(); return ts.find(q => q.id === p.ref) || ts[0] || null; }
/** IP arrow heading, true. Toward the reference TRP unless set. */
export function ipHdg(p: OverlayPoint): number {
  if (typeof p.hdg === 'number') return p.hdg;
  const t = refTgt(p);
  return t ? brg([p.lat, p.lon], [t.lat, t.lon]) : 0;
}
/** Off-map IP callout: magnetic bearing from the OAD center and NM beyond the page edge. Null when on the page. */
export function ipOff(p: OverlayPoint): { brg: number; nm: number } | null {
  const [x, y] = P(p.lat, p.lon), e = edgeExit(x, y, PW, PH);
  if (!e) return null;
  const c = LL(PW / 2, PH / 2);
  return { brg: magOf(brg(c, [p.lat, p.lon])), nm: distNM(LL(e[0], e[1]), [p.lat, p.lon]) };
}

export function lblBox(cx: number, top: number, lines: string[], font: string, act: string, id: string): string {
  const lh = parseFloat(font.split(' ')[1]) + 2.5, w = Math.max(...lines.map(t => tw(t, font))) + 10, h = lines.length * lh + 4;
  return `<g class="hit" data-act="${act}" data-id="${id}"><rect x="${cx - w / 2}" y="${top}" width="${w}" height="${h}" fill="#fff" stroke="#000" stroke-width="1.2"/>${lines.map((t, i) => `<text x="${cx}" y="${top + 2 + lh * (i + 1) - 3}" text-anchor="middle" font-family="Arial" font-weight="700" font-size="${parseFloat(font.split(' ')[1])}">${esc(t)}</text>`).join('')}</g>`;
}
const blk = (x: number, y: number, t: string, anchorR?: boolean) => {
  const w = tw(t, F_ALT) + 8, x0 = anchorR ? x - w : x;
  return `<rect x="${x0}" y="${y}" width="${w}" height="14" fill="#000"/><text x="${x0 + w / 2}" y="${y + 10.5}" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="700" font-size="10">${esc(t)}</text>`;
};
/** Map symbol scale: the user's size setting. Every OAD sits on the standard slide. */
export const SK = (): number => S.sscale || 1;
/** Reference charts are printed at 60%, so IPs and waypoints are drawn 1.3x to match them against the 1 km grid. */
export const KF = (p: OverlayPoint | null | undefined): number => (p && (p.kind === 'IP' || p.kind === 'W')) ? 1.3 : 1;
const TS = (x: number, y: number, k: number, inner: string, extra = '') => `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) scale(${k.toFixed(4)})" ${extra}>${inner}</g>`;

function drawPt(p: OverlayPoint): string {
  const K = SK() * KF(p);
  let [x, y] = P(p.lat, p.lon);
  const lx = p.lx || 0, ly = p.ly || 0, id = p.id, s = V.sel === id;
  if (p.kind === 'T') {
    const g = `<path class="hit" data-act="move" data-id="${id}" d="M0 -11Q1.6 -1.6 11 0Q1.6 1.6 0 11Q-1.6 1.6 -11 0Q-1.6 -1.6 0 -11Z" fill="#ff0000" stroke="#7a0000" stroke-width=".7"/>`;
    return TS(x, y, K, g + (s ? `<circle r="15" fill="none" stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"/>` : '') + lblBox(lx, -31 + ly, [p.name], F_LBL, 'lbl', id));
  }
  if (p.kind === 'W') {
    return TS(x, y, K, `<circle class="hit" data-act="move" data-id="${id}" r="5" fill="#fff" stroke="#000" stroke-width="2.2"/>` + (s ? `<circle r="10" fill="none" stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"/>` : '') + lblBox(lx, 10 + ly, [p.name], F_LBL, 'lbl', id));
  }
  if (p.kind === 'LZ') {
    /* landing zone: inverted Y */
    const sym = `<path d="M0 -12V1M0 1L-10 11M0 1L10 11" fill="none" stroke="#000" stroke-width="3.4" stroke-linecap="square"/><circle class="hit" data-act="move" data-id="${id}" r="13" fill="#fff" fill-opacity=".01"/>`;
    return TS(x, y, K, sym + (s ? `<circle r="16" fill="none" stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"/>` : '') + lblBox(lx, 14 + ly, [p.name], F_LBL, 'lbl', id));
  }
  if (p.kind === 'OP') {
    return TS(x, y, K, `<path class="hit" data-act="move" data-id="${id}" d="M0 -10L10 8L-10 8Z" fill="#fff" fill-opacity=".01" stroke="#000" stroke-width="3.4" stroke-linejoin="miter"/>` + (s ? `<circle cy="2" r="15" fill="none" stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"/>` : '') + lblBox(lx, 12 + ly, [p.name], F_LBL, 'lbl', id));
  }
  if (p.kind === 'IP') {
    /* an IP off the page sits on the page edge, like standard edge callouts */
    const m = 16 * K;
    x = Math.max(m, Math.min(PW - m, x)); y = Math.max(m, Math.min(PH - m, y));
    const t = ipHdg(p), a = pageAng(t) * D2R, ux = Math.sin(a), uy = -Math.cos(a), r = 8, L = 22;
    const x1 = ux * (r + 3), y1 = uy * (r + 3), x2 = ux * (r + L), y2 = uy * (r + L), hx = x2 - ux * 10, hy = y2 - uy * 10, px_ = -uy * 4.5, py_ = ux * 4.5;
    const off = ipOff(p), lines = off ? [p.name, pad3(off.brg) + '/ ' + off.nm.toFixed(1) + 'NM'] : [p.name];
    return TS(x, y, K, `<circle class="hit" data-act="move" data-id="${id}" r="${r}" fill="#fff" fill-opacity=".01" stroke="#000" stroke-width="3.6" stroke-dasharray="4.6 3.8"/>`
      + `<line x1="${x1}" y1="${y1}" x2="${hx}" y2="${hy}" stroke="#000" stroke-width="2.6"/><path d="M${x2} ${y2}L${hx + px_} ${hy + py_}L${hx - px_} ${hy - py_}Z" fill="#000"/>`
      + `<line class="rot" data-act="rot" data-id="${id}" x1="${ux * (r + 8)}" y1="${uy * (r + 8)}" x2="${x2 + ux * 4}" y2="${y2 + uy * 4}" stroke="#000" stroke-opacity="0" stroke-width="14"/>`
      + (s ? `<circle cx="${x2}" cy="${y2}" r="5" fill="#3fa7ff" pointer-events="none"/><circle r="14" fill="none" stroke="#3fa7ff" stroke-width="1.5" stroke-dasharray="3 2"/>` : '')
      + lblBox(lx, -r - 34 + ly, lines, F_IP, 'lbl', id));
  }
  /* HA / BP: thick box (true ground size), black name banner on an edge, corner altitude boxes, W# at bottom right */
  const w = p.wk! * 1000 / mpx(), h = p.hk! * 1000 / mpx(), x0 = x - w / 2, y0 = y - h / 2, x1 = x + w / 2, y1 = y + h / 2;
  let o = `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#000" stroke-width="${3.4 * K}"/><rect class="hits" data-act="move" data-id="${id}" x="${x0}" y="${y0}" width="${w}" height="${h}" fill="none" stroke="#000" stroke-opacity="0" stroke-width="${12 * K}"/>`;
  const a = p.a || ['', '', '', ''], top = p.ban !== 'bottom', i = 5 * K, yt = y0 + i, yb = y1 - i - 14 * K;
  const bk = (bx: number, by: number, t: string, r?: boolean) => TS(bx, by, K, blk(0, 0, t, r));
  if (a[0]) o += bk(x0 + i, top ? yt + 4 * K : yt, a[0]);
  if (a[1]) o += bk(x1 - i, top ? yt + 4 * K : yt, a[1], true);
  if (a[2]) o += bk(x0 + i, yb, a[2]);
  o += bk(x1 - i, a[3] ? yb - 14 * K : yb, p.num, true);
  if (a[3]) o += bk(x1 - i, yb, a[3], true);
  const fl = String(p.fah || '').split(/\s*[,;\n]\s*/).filter(Boolean), nm = p.name;
  const fahL = fl.length ? ['FAH: ' + fl[0], ...fl.slice(1)] : [];
  const bw = Math.max(tw(nm, F_BAN), ...fahL.map((t, j) => tw(t, F_FAH) + (j ? tw('FAH: ', F_FAH) : 0))) + 14, bh = 19 + fahL.length * 13;
  const by = top ? -bh * 0.45 : -bh * 0.55, bx = -bw / 2;
  let b = `<rect x="${bx}" y="${by}" width="${bw}" height="${bh}" fill="#000"/>`;
  const nmY = top ? by + 16 : by + bh - 5;
  b += `<text x="0" y="${nmY}" text-anchor="middle" fill="#fff" font-family="Arial" font-weight="700" font-size="14">${esc(nm)}</text>`;
  const fx = -Math.max(...fahL.map((t, j) => tw(t, F_FAH) + (j ? tw('FAH: ', F_FAH) : 0)), 0) / 2;
  fahL.forEach((t, j) => {
    const fy = top ? by + 19 + 13 * (j + 1) - 2 : by + 13 * (j + 1) - 1;
    b += `<text x="${fx + (j ? tw('FAH: ', F_FAH) : 0)}" y="${fy}" fill="#fff" font-family="Arial" font-weight="700" font-size="11">${esc(t)}</text>`;
  });
  o += TS(x, top ? y0 : y1, K, b, `class="hit" data-act="move" data-id="${id}"`);
  if (s) for (const [c, hx, hy] of [['tl', x0, y0], ['tr', x1, y0], ['bl', x0, y1], ['br', x1, y1]] as const)
    o += `<rect class="hnd" data-act="rs" data-c="${c}" data-id="${id}" x="${hx - 5}" y="${hy - 5}" width="10" height="10" fill="#fff" stroke="#3fa7ff" stroke-width="2"/>`;
  return o;
}

const dashK = (st: string, K: number) => DASH[st] ? `stroke-dasharray="${DASH[st].split(' ').map(v => (+v * K).toFixed(2)).join(' ')}"` : '';

/** Point and angle at distance d along a polyline (extends past both ends). */
function alongPl(px: number[][], d: number): [number, number, number] {
  let acc = 0;
  for (let i = 1; i < px.length; i++) {
    const [ax, ay] = px[i - 1], [bx, by] = px[i], L = Math.hypot(bx - ax, by - ay);
    if (d <= acc + L || i === px.length - 1) { const t = L ? (d - acc) / L : 0; return [ax + (bx - ax) * t, ay + (by - ay) * t, Math.atan2(by - ay, bx - ax)]; }
    acc += L;
  }
  return [px[0][0], px[0][1], 0];
}

function drawLine(l: OverlayLine): string {
  if (l.kind === 'route' && S.vis.routes === false) return '';
  /* a route follows its waypoints: drag the waypoints, not the line */
  const K = SK(), px = l.pts.map(q => P(q[0], q[1])), s = V.sel === l.id && !l.wp, id = l.id;
  if (px.length < 2) return '';
  const d = 'M' + px.map(q => q[0].toFixed(1) + ' ' + q[1].toFixed(1)).join('L');
  const col = (l.kind || 'line') === 'line' ? drawColor(l) : '#000';
  let o = `<path d="${d}" fill="none" stroke="${col}" stroke-width="${(l.style === 'dotted' ? 4.2 : 4) * K}" stroke-linecap="butt" stroke-linejoin="round" ${dashK(l.style, K)}/>`;
  o += `<path class="hits" data-act="${l.wp ? 'lsel' : 'lmove'}" data-id="${id}" d="${d}" fill="none" stroke="#000" stroke-opacity="0" stroke-width="${14 * K}"/>`;
  const n = px.length;
  let Ltot = 0;
  for (let i = 1; i < n; i++) Ltot += Math.hypot(px[i][0] - px[i - 1][0], px[i][1] - px[i - 1][1]);
  if (l.arrow) {
    const [ax, ay] = px[n - 2], [bx, by] = px[n - 1], an = Math.atan2(by - ay, bx - ax) * R2D;
    o += `<g transform="translate(${bx.toFixed(1)} ${by.toFixed(1)}) rotate(${an.toFixed(1)}) scale(${K.toFixed(4)})"><path d="M4 0L-12 7L-12 -7Z" fill="${col}"/></g>`;
  }
  if (l.kind === 'pl') {
    /* phase line: "PL NAME" at both ends */
    if (l.name) for (const end of [0, 1]) {
      const t = 'PL ' + l.name, w = (tw(t, F_LBL) + 10) * K;
      let [cx, cy, an] = alongPl(px, end ? Ltot + w / 2 + 3 * K : -w / 2 - 3 * K);
      an *= R2D;
      if (an > 90) an -= 180;
      if (an < -90) an += 180;
      o += `<g class="hit" data-act="lmove" data-id="${id}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${an.toFixed(1)}) scale(${K.toFixed(4)})"><rect x="${-w / K / 2}" y="-7.5" width="${w / K}" height="15" fill="#fff" stroke="#000" stroke-width="1.2"/><text x="0" y="3.6" text-anchor="middle" font-family="Arial" font-weight="700" font-size="10">${esc(t)}</text></g>`;
    }
  } else if (l.name) {
    const w = (tw(l.name, F_LBL) + 10) * K, dd = l.lpos === 'mid' ? Ltot / 2 : l.lpos === 'end' ? Ltot + w / 2 + (l.arrow ? 8 : 3) * K : -w / 2 - 3 * K;
    let [cx, cy, an] = alongPl(px, dd);
    an *= R2D;
    if (an > 90) an -= 180;
    if (an < -90) an += 180;
    const wl = w / K;
    o += `<g class="hit" data-act="lmove" data-id="${id}" transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${an.toFixed(1)}) scale(${K.toFixed(4)})"><rect x="${-wl / 2}" y="-7.5" width="${wl}" height="15" fill="#fff" stroke="#000" stroke-width="1.2"/><text x="0" y="3.6" text-anchor="middle" font-family="Arial" font-weight="700" font-size="10">${esc(l.name)}</text></g>`;
  }
  if (l.box && l.box.trim()) {
    const [mx, my] = alongPl(px, Ltot / 2);
    o += TS(mx, my, K, lblBox(l.bx || 0, -44 + (l.by || 0), l.box.split('\n').map(t => t.trim().toUpperCase()).filter(Boolean), F_LBL, 'lbox', id));
  }
  if (s) px.forEach((q, i) => { o += `<circle class="vx" data-act="vx" data-i="${i}" data-id="${id}" cx="${q[0]}" cy="${q[1]}" r="${Math.max(8, 8 * K)}" fill="#fff" fill-opacity="0"/>`; });
  return o;
}

/** Shape outline in page pixels around its center: square/rectangle, circle, cross. */
function drawShape(sh: OverlayShape): string {
  const K = SK(), [x, y] = P(sh.lat, sh.lon), s = V.sel === sh.id, id = sh.id;
  const w = sh.w * 1000 / mpx(), h = (sh.kind === 'rect' ? sh.h : sh.w) * 1000 / mpx(), sw = (sh.style === 'dotted' ? 4.2 : 4) * K;
  let body = '';
  if (sh.kind === 'rect') body = `<rect x="${-w / 2}" y="${-h / 2}" width="${w}" height="${h}"/>`;
  else if (sh.kind === 'circle') body = `<circle r="${w / 2}"/>`;
  else body = `<path d="M${-w / 2} 0H${w / 2}M0 ${-w / 2}V${w / 2}"/>`;
  const rot = sh.rot || 0;
  let o = `<g transform="translate(${x.toFixed(1)} ${y.toFixed(1)}) rotate(${rot.toFixed(1)})">`;
  o += `<g fill="none" stroke="${drawColor(sh)}" stroke-width="${sw}" stroke-linecap="butt" ${dashK(sh.style, K)}>${body}</g>`;
  o += `<g class="hits" data-act="smove" data-id="${id}" fill="none" stroke="#000" stroke-opacity="0" stroke-width="${14 * K}">${body}</g>`;
  if (s) o += `<rect class="hnd" data-act="srs" data-id="${id}" x="${w / 2 - 5}" y="${(sh.kind === 'rect' ? h / 2 : 0) - 5}" width="10" height="10" fill="#fff" stroke="#3fa7ff" stroke-width="2"/>`;
  o += '</g>';
  if (sh.name) o += TS(x, y, K, lblBox(0, (sh.kind === 'cross' ? w / 2 : h / 2) / K + 4, [sh.name], F_LBL, 'smove', id));
  return o;
}

export function drawDraft(): void {
  const g = document.getElementById('odraft');
  if (!g) return;
  if (!draft || !draft.pts.length) { g.innerHTML = ''; return; }
  const px = draft.pts.map(q => P(q[0], q[1]));
  if (draft.cur) px.push(draft.cur);
  g.innerHTML = `<path d="M${px.map(q => q[0] + ' ' + q[1]).join('L')}" fill="none" stroke="#000" stroke-width="${4 * SK()}" ${dashK(draft.style, SK())} opacity=".75"/>`;
}

/** Local points library on the OAD: airfield symbol and ident. */
function drawLocal(): string {
  if (!S.vis.local) return '';
  const K = SK();
  let o = '';
  for (const a of DB.local || []) {
    if (!Number.isFinite(a.lat)) continue;
    const [x, y] = P(a.lat, a.lon);
    if (x < -10 || y < -10 || x > PW + 10 || y > PH + 10) continue;
    o += TS(x, y, K, `<circle r="7" fill="none" stroke="#000" stroke-width="2.4"/><path d="M-11 0H11" stroke="#000" stroke-width="2.4"/>` + lblBox(0, 10, [a.ident || a.name], F_LBL, 'none', a.id).replace(' class="hit" data-act="none"', ''));
  }
  return o;
}

export function drawPoints(): void {
  const g = $('opts');
  if (!fc) { g.innerHTML = ''; return; }
  syncRoutes(S.points, S.lines);
  renderVisible();
  if (!S.vis.points) { g.innerHTML = drawLocal(); return; }
  const ord: Record<string, number> = { HA: 0, BP: 0, W: 1, OP: 1, LZ: 1, IP: 2, T: 3 };
  g.innerHTML = drawLocal() + (SHP() || []).map(drawShape).join('') + LNS().filter(lineShown).map(drawLine).join('') + PTS().filter(pointShown).sort((a, b) => ord[a.kind] - ord[b.kind]).map(drawPt).join('') + '<g id="odraft"></g>';
  drawDraft();
  drawElev();
  drawHM();
}
