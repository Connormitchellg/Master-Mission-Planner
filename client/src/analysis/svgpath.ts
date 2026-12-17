/* SVG path data to absolute segments, and 2D affine transforms on them. */

export type Pt = [number, number];
export type Seg =
  | { t: 'M'; p: Pt }
  | { t: 'L'; p: Pt }
  | { t: 'Q'; c: Pt; p: Pt }
  | { t: 'C'; c1: Pt; c2: Pt; p: Pt }
  | { t: 'Z' };

/** Affine matrix a b c d e f, as in SVG: x' = a x + c y + e, y' = b x + d y + f. */
export type Mat = [number, number, number, number, number, number];
export const IDM: Mat = [1, 0, 0, 1, 0, 0];

const ARGS: Record<string, number> = { M: 2, L: 2, H: 1, V: 1, Q: 4, T: 2, C: 6, S: 4, A: 7, Z: 0 };

/** Parses path data into absolute M, L, Q, C and Z segments. H/V become L, T/S become Q/C, arcs become cubic curves. */
export function parsePath(d: string): Seg[] {
  const tok = d.match(/[a-zA-Z]|[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g) || [];
  const out: Seg[] = [];
  let i = 0, cmd = '', x = 0, y = 0, sx = 0, sy = 0;
  let lc: Pt | null = null, lq: Pt | null = null;
  const num = () => +tok[i++];
  while (i < tok.length) {
    if (/[a-zA-Z]/.test(tok[i])) cmd = tok[i++];
    else if (!cmd) { i++; continue; }
    const C = cmd.toUpperCase(), rel = cmd !== C, n = ARGS[C];
    if (n === undefined) { cmd = ''; continue; }
    if (C === 'Z') { out.push({ t: 'Z' }); x = sx; y = sy; lc = lq = null; continue; }
    if (i + n > tok.length || tok.slice(i, i + n).some(t => /[a-zA-Z]/.test(t))) break;
    const ox = rel ? x : 0, oy = rel ? y : 0;
    let nc: Pt | null = null, nq: Pt | null = null;
    if (C === 'M') {
      x = ox + num(); y = oy + num(); sx = x; sy = y;
      out.push({ t: 'M', p: [x, y] });
      cmd = rel ? 'l' : 'L';
    } else if (C === 'L') { x = ox + num(); y = oy + num(); out.push({ t: 'L', p: [x, y] }); }
    else if (C === 'H') { x = ox + num(); out.push({ t: 'L', p: [x, y] }); }
    else if (C === 'V') { y = (rel ? y : 0) + num(); out.push({ t: 'L', p: [x, y] }); }
    else if (C === 'Q' || C === 'T') {
      const c: Pt = C === 'Q' ? [ox + num(), oy + num()] : lq ? [2 * x - lq[0], 2 * y - lq[1]] : [x, y];
      x = ox + num(); y = oy + num();
      out.push({ t: 'Q', c, p: [x, y] }); nq = c;
    } else if (C === 'C' || C === 'S') {
      const c1: Pt = C === 'C' ? [ox + num(), oy + num()] : lc ? [2 * x - lc[0], 2 * y - lc[1]] : [x, y];
      const c2: Pt = [ox + num(), oy + num()];
      x = ox + num(); y = oy + num();
      out.push({ t: 'C', c1, c2, p: [x, y] }); nc = c2;
    } else {
      const rx = Math.abs(num()), ry = Math.abs(num()), rot = num(), la = num(), sw = num(), ex = ox + num(), ey = oy + num();
      for (const s of arcToCubic(x, y, rx, ry, rot, !!la, !!sw, ex, ey)) out.push(s);
      x = ex; y = ey;
    }
    lc = nc; lq = nq;
  }
  return out;
}

/** Endpoint arc to cubic segments (SVG implementation notes, F.6). */
function arcToCubic(x1: number, y1: number, rx: number, ry: number, rotDeg: number, large: boolean, sweep: boolean, x2: number, y2: number): Seg[] {
  if (!rx || !ry || (x1 === x2 && y1 === y2)) return [{ t: 'L', p: [x2, y2] }];
  const ph = rotDeg * Math.PI / 180, cp = Math.cos(ph), sp = Math.sin(ph);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = cp * dx + sp * dy, yp = -sp * dx + cp * dy;
  const lam = xp * xp / (rx * rx) + yp * yp / (ry * ry);
  if (lam > 1) { rx *= Math.sqrt(lam); ry *= Math.sqrt(lam); }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
  const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, num / den));
  const cxp = k * rx * yp / ry, cyp = -k * ry * xp / rx;
  const cx = cp * cxp - sp * cyp + (x1 + x2) / 2, cy = sp * cxp + cp * cyp + (y1 + y2) / 2;
  const ang = (ux: number, uy: number, vx: number, vy: number) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const t1 = ang(1, 0, (xp - cxp) / rx, (yp - cyp) / ry);
  let dt = ang((xp - cxp) / rx, (yp - cyp) / ry, (-xp - cxp) / rx, (-yp - cyp) / ry);
  if (!sweep && dt > 0) dt -= 2 * Math.PI;
  if (sweep && dt < 0) dt += 2 * Math.PI;
  const n = Math.ceil(Math.abs(dt) / (Math.PI / 2)), st = dt / n, a = 4 / 3 * Math.tan(st / 4);
  const P = (t: number): Pt => [cx + rx * Math.cos(t) * cp - ry * Math.sin(t) * sp, cy + rx * Math.cos(t) * sp + ry * Math.sin(t) * cp];
  const D = (t: number): Pt => [-rx * Math.sin(t) * cp - ry * Math.cos(t) * sp, -rx * Math.sin(t) * sp + ry * Math.cos(t) * cp];
  const out: Seg[] = [];
  for (let j = 0; j < n; j++) {
    const ta = t1 + j * st, tb = ta + st, pa = P(ta), pb = P(tb), da = D(ta), db = D(tb);
    out.push({ t: 'C', c1: [pa[0] + a * da[0], pa[1] + a * da[1]], c2: [pb[0] - a * db[0], pb[1] - a * db[1]], p: j === n - 1 ? [x2, y2] : pb });
  }
  return out;
}

export const apply = (m: Mat, p: Pt): Pt => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]];
export const mul = (a: Mat, b: Mat): Mat => [
  a[0] * b[0] + a[2] * b[1], a[1] * b[0] + a[3] * b[1],
  a[0] * b[2] + a[2] * b[3], a[1] * b[2] + a[3] * b[3],
  a[0] * b[4] + a[2] * b[5] + a[4], a[1] * b[4] + a[3] * b[5] + a[5],
];

export function mapSegs(segs: Seg[], m: Mat): Seg[] {
  return segs.map(s => s.t === 'Z' ? s : s.t === 'Q' ? { t: 'Q', c: apply(m, s.c), p: apply(m, s.p) }
    : s.t === 'C' ? { t: 'C', c1: apply(m, s.c1), c2: apply(m, s.c2), p: apply(m, s.p) } : { t: s.t, p: apply(m, s.p) });
}

/** Bounds of every point and control point. */
export function segBounds(segs: Seg[]): { x: number; y: number; w: number; h: number } | null {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const add = (p: Pt) => { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); };
  for (const s of segs) {
    if (s.t === 'Z') continue;
    add(s.p);
    if (s.t === 'Q') add(s.c);
    if (s.t === 'C') { add(s.c1); add(s.c2); }
  }
  return isFinite(x0) ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}

/** Uniform scale, rotation (degrees clockwise) and skew-free check of a matrix. */
export function decompose(m: Mat): { s: number; rot: number; similar: boolean } {
  const sx = Math.hypot(m[0], m[1]), sy = Math.hypot(m[2], m[3]);
  const dot = m[0] * m[2] + m[1] * m[3], det = m[0] * m[3] - m[1] * m[2];
  return { s: Math.sqrt(Math.abs(det)), rot: Math.atan2(m[1], m[0]) * 180 / Math.PI, similar: Math.abs(dot) < 1e-6 * sx * sy + 1e-9 && Math.abs(sx - sy) < 1e-6 * sx + 1e-9 && det > 0 };
}

/** SVG dash array (stroke widths) to the nearest PowerPoint preset dash. */
export function dashPreset(arr: number[], width: number): 'solid' | 'sysDot' | 'sysDash' | 'dash' | 'lgDash' {
  if (!arr.length || arr.every(v => !v)) return 'solid';
  const w = Math.max(width, 1e-6), on = arr[0] / w, off = (arr[1] ?? arr[0]) / w;
  if (on <= 1.5) return 'sysDot';
  if (on <= 2.5) return 'sysDash';
  if (on <= 5 && off <= 4) return 'dash';
  return 'lgDash';
}

/** CSS color text (rgb, rgba, #hex) to 6-digit hex and alpha 0-1. Null for none, transparent or a paint server. */
export function cssColor(c: string | null | undefined): { hex: string; a: number } | null {
  if (!c) return null;
  c = c.trim();
  const h2 = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0').toUpperCase();
  let m = c.match(/^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)$/i);
  if (m) {
    const a = m[4] == null ? 1 : m[4].endsWith('%') ? parseFloat(m[4]) / 100 : +m[4];
    return a <= 0 ? null : { hex: h2(+m[1]) + h2(+m[2]) + h2(+m[3]), a };
  }
  m = c.match(/^#([0-9a-f]{3,8})$/i);
  if (m) {
    let s = m[1];
    if (s.length <= 4) s = s.split('').map(x => x + x).join('');
    const a = s.length === 8 ? parseInt(s.slice(6), 16) / 255 : 1;
    return a <= 0 ? null : { hex: s.slice(0, 6).toUpperCase(), a };
  }
  const named: Record<string, string> = { black: '000000', white: 'FFFFFF', red: 'FF0000', blue: '0000FF', green: '008000', yellow: 'FFFF00', gray: '808080', grey: '808080', orange: 'FFA500' };
  return named[c.toLowerCase()] ? { hex: named[c.toLowerCase()], a: 1 } : null;
}
