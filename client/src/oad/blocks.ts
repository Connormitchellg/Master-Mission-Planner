/* Info blocks (comm card, stack, TPL, tables, compass, data block): default spots, never overlapping,
   draggable; edge grid labels slide inward to clear them. */
import { S, save } from '../state';
import { $ } from '../lib/dom';
import { D2R } from '../lib/mgrs';
import { along } from '../map/grid';
import { PW, PH, PS, OL, ON, elIds, fc, ROT } from './page';
import { drawPoints } from './overlays';
import { ER } from '../slides/elevation';
import { VR } from '../slides/coverage';

export interface Rect { x: number; y: number; w: number; h: number }

/** Info-block scale: sized against a standard 10 x 7.5 in page, times the user's size setting. */
export let BK = 1;
const BW = (el: HTMLElement) => el.offsetWidth * BK, BH = (el: HTMLElement) => el.offsetHeight * BK;

export function applyBK(): void {
  BK = Math.min(PW / 1000, PH / 750) * (S.bscale || 1);
  for (const k of elIds) $('el-' + k).style.transform = `scale(${BK})`;
  if ($('bsval')) $('bsval').textContent = Math.round((S.bscale || 1) * 100) + '%';
}

const R = (el: HTMLElement): Rect => ({ x: el.offsetLeft, y: el.offsetTop, w: BW(el), h: BH(el) });
export const hit = (a: Rect, b: Rect, m = 0): boolean => a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
const clampX = (x: number, w: number) => Math.max(0, Math.min(PW - w, x)), clampY = (y: number, h: number) => Math.max(0, Math.min(PH - h, y));

function defaults(): Record<string, [number, number]> {
  const g = (k: string) => $('el-' + k), W = (k: string) => BW(g(k)), H = (k: string) => BH(g(k)), v = (k: string) => S.vis[k], p: Record<string, [number, number]> = {};
  p.comm = [0, 0];
  p.stack = [PW - W('stack'), 0];
  p.tpl = [PW - W('tpl'), (v('stack') ? H('stack') : 0) + 16];
  const dataY = PH - H('data');
  p.data = [PW - W('data'), dataY];
  const tgtY = (v('data') ? dataY : PH) - H('tgt');
  p.tgt = [PW - W('tgt'), tgtY];
  const wptY = (v('tgt') ? tgtY : (v('data') ? dataY : PH)) - H('wpt');
  p.wpt = [PW - W('wpt'), wptY];
  const tblL = PW - Math.max(v('wpt') ? W('wpt') : 0, v('tgt') ? W('tgt') : 0);
  p.compass = [tblL - W('compass') - 8, PH - H('compass') - (v('data') ? H('data') + 4 : 4)];
  return p;
}

/** Nearest spot to (x,y) for a w x h block that overlaps none of obs: it slides beside, above or below them. */
function freeSpot(x: number, y: number, w: number, h: number, obs: Rect[]): [number, number] | null {
  x = clampX(x, w); y = clampY(y, h);
  const ok = (a: number, b: number) => !obs.some(o => hit({ x: a, y: b, w, h }, o));
  if (ok(x, y)) return [x, y];
  const c: number[][] = [];
  for (const o of obs) c.push([o.x - w, y], [o.x + o.w, y], [x, o.y - h], [x, o.y + o.h]);
  for (const o of obs) for (const q of obs) c.push([o.x - w, q.y - h], [o.x - w, q.y + q.h], [o.x + o.w, q.y - h], [o.x + o.w, q.y + q.h], [o.x - w, q.y], [o.x + o.w, q.y], [q.x, o.y - h], [q.x, o.y + o.h]);
  let best: [number, number] | null = null, bd = 1e12;
  for (const [cx, cy] of c) {
    const a = clampX(cx, w), b = clampY(cy, h);
    if (!ok(a, b)) continue;
    const d = (a - x) ** 2 + (b - y) ** 2;
    if (d < bd) { bd = d; best = [a, b]; }
  }
  return best;
}

function put(k: string, x: number, y: number): void { const el = $('el-' + k); el.style.left = x + 'px'; el.style.top = y + 'px'; }

/** Dragged blocks keep their spot (pushed clear if content grew); the rest take default spots. */
export function settle(skip?: string): void {
  if (!fc) return;
  const p = defaults(), placed: Rect[] = [];
  const order = elIds.filter(k => ON(k)).sort((a, b) => (a === skip ? -1 : b === skip ? 1 : 0) || ((S.els[b] ? 1 : 0) - (S.els[a] ? 1 : 0)));
  for (const k of order) {
    const el = $('el-' + k), w = BW(el), h = BH(el);
    const [x0, y0] = k === skip ? [el.offsetLeft, el.offsetTop] : (S.els[k] || p[k]);
    const s = freeSpot(x0, y0, w, h, placed) || [clampX(x0, w), clampY(y0, h)];
    put(k, s[0], s[1]);
    placed.push({ x: s[0], y: s[1], w, h });
  }
  relabel();
}

export const ssShow = (): void => { $('sscale').value = String(Math.round((S.sscale || 1) * 100)); $('ssval').textContent = $('sscale').value + '%'; };

/** Edge grid labels: slide inward to clear blocks and callouts. The compass does not push them. */
export function relabel(): void {
  const box = $('labels');
  if (!S.vis.gridlabels || !OL.length) { box.innerHTML = ''; return; }
  const obs: Rect[] = elIds.filter(k => ON(k) && k !== 'compass').map(k => R($('el-' + k))).concat(ER).concat(VR);
  const PK = Math.min(PW / 1000, PH / 750), LW = 26 * PK, LH = 24 * PK, gap = 2, placed: Rect[] = [], out: string[] = [];
  for (const l of OL) {
    const lab = String(Math.floor(l.v / 1000) % 100).padStart(2, '0');
    for (const sd of (l.kind === 'e' ? ['t', 'b'] : ['l', 'r'])) {
      const at = (v: number): Rect | null => {
        if (sd === 't' || sd === 'b') {
          const y = sd === 't' ? v : PH - v - LH;
          const x = along(l.pts, y + LH / 2, 'y');
          return x == null ? null : { x: x - LW / 2, y, w: LW, h: LH };
        }
        const x = sd === 'l' ? v : PW - v - LW;
        const y = along(l.pts, x + LW / 2, 'x');
        return y == null ? null : { x, y: y - LH / 2, w: LW, h: LH };
      };
      let v = 0, r = at(v);
      for (let i = 0; i < 8 && r; i++) {
        const o = obs.find(b => hit(r!, b));
        if (!o) break;
        v = sd === 't' ? o.y + o.h + gap : sd === 'b' ? PH - o.y + gap : sd === 'l' ? o.x + o.w + gap : PW - o.x + gap;
        r = at(v);
      }
      if (!r || obs.some(b => hit(r!, b))) continue;
      if (v > ((sd === 't' || sd === 'b') ? PH : PW) * .45) continue;
      if (r.x < 0 || r.y < 0 || r.x + r.w > PW || r.y + r.h > PH) continue;
      if (placed.some(p => hit(r!, p, 2))) continue;
      placed.push(r);
      out.push(`<div class="gl ${l.kind}" style="left:${r.x.toFixed(1)}px;top:${r.y.toFixed(1)}px;width:${LW.toFixed(1)}px;height:${LH.toFixed(1)}px;font-size:${(17 * PK).toFixed(1)}px;border-width:${(1.5 * PK).toFixed(2)}px">${lab}</div>`);
    }
  }
  box.innerHTML = out.join('');
}

/** Small, opaque rose: heading numbers are the dominant ring, 30-degree radials run to the center. */
export function renderCompass(mvar: number): void {
  /* ring is magnetic; the page is grid-north-up, so magnetic north sits at mag var + true-north offset */
  const Rr = 51, cx = 57, cy = 70, mv = mvar + ROT;
  let t = '';
  for (let d = 0; d < 360; d += 10) {
    const a = (d + mv - 90) * D2R;
    if (d % 30) t += `<line x1="${cx + Rr * Math.cos(a)}" y1="${cy + Rr * Math.sin(a)}" x2="${cx + (Rr - 5) * Math.cos(a)}" y2="${cy + (Rr - 5) * Math.sin(a)}" stroke="#000" stroke-width="1"/>`;
    else {
      const rr = Rr - 9.5, x = cx + rr * Math.cos(a), y = cy + rr * Math.sin(a);
      t += `<text x="${x}" y="${y + 3.8}" font-size="10.5" font-weight="700" text-anchor="middle" font-family="Arial" transform="rotate(${d + mv} ${x} ${y})">${String(d).padStart(3, '0')}</text>`;
    }
  }
  let rad = '';
  for (let d = 0; d < 360; d += 30) {
    const q = (d + mv - 90) * D2R;
    rad += `<line x1="${cx}" y1="${cy}" x2="${cx + (Rr - 17) * Math.cos(q)}" y2="${cy + (Rr - 17) * Math.sin(q)}" stroke="#000" stroke-width="${d === 0 ? 1.6 : .9}"/>`;
  }
  const lbl = `N ${mvar >= 0 ? '+' : ''}${mvar.toFixed(1)}${mvar >= 0 ? 'E' : 'W'}`;
  $('el-compass').innerHTML = `<svg width="114" height="124" viewBox="0 0 114 124"><circle cx="${cx}" cy="${cy}" r="${Rr}" fill="#fff" stroke="#000" stroke-width="1.8"/><circle cx="${cx}" cy="${cy}" r="${Rr - 17}" fill="none" stroke="#000" stroke-width=".6"/>${t}${rad}<circle cx="${cx}" cy="${cy}" r="1.8" fill="#000"/><g transform="rotate(${mv} ${cx} ${cy})"><rect x="${cx - 27}" y="${cy - Rr - 16}" width="54" height="14" fill="#fff" stroke="#000"/><text x="${cx}" y="${cy - Rr - 5.5}" font-size="10" font-weight="700" text-anchor="middle" font-family="Arial">${lbl}</text></g></svg>`;
}

export function initBlocks(): void {
  $('reset').onclick = () => { S.els = {}; save(); settle(); };
  $('bscale').oninput = e => { S.bscale = +(e.target as HTMLInputElement).value / 100; save(); applyBK(); settle(); };
  $('sscale').oninput = e => { S.sscale = +(e.target as HTMLInputElement).value / 100; ssShow(); save(); drawPoints(); };
  $('ssreset').onclick = () => { S.sscale = 1; ssShow(); save(); drawPoints(); };
  $('bsreset').onclick = () => { S.bscale = 1; $('bscale').value = '100'; save(); applyBK(); settle(); };

  let drag: { k: string; el: HTMLElement; sx: number; sy: number; ox: number; oy: number; moved: boolean } | null = null;
  for (const k of elIds) {
    const el = $('el-' + k);
    el.addEventListener('pointerdown', e => {
      e.preventDefault();
      el.setPointerCapture(e.pointerId);
      drag = { k, el, sx: e.clientX, sy: e.clientY, ox: el.offsetLeft, oy: el.offsetTop, moved: false };
    });
    el.addEventListener('pointermove', e => {
      if (!drag || drag.el !== el) return;
      const dx = (e.clientX - drag.sx) / PS, dy = (e.clientY - drag.sy) / PS;
      if (!drag.moved && Math.hypot(dx, dy) < 3) return;
      drag.moved = true;
      el.classList.add('drag');
      const w = BW(el), h = BH(el), sn = 12;
      let x = drag.ox + dx, y = drag.oy + dy;
      if (x < sn) x = 0;
      if (y < sn) y = 0;
      if (x + w > PW - sn) x = PW - w;
      if (y + h > PH - sn) y = PH - h;
      const obs = elIds.filter(j => j !== k && ON(j)).map(j => R($('el-' + j)));
      const s = freeSpot(x, y, w, h, obs);
      if (s) put(k, s[0], s[1]);
      relabel();
    });
    const end = () => {
      if (!drag || drag.el !== el) return;
      el.classList.remove('drag');
      if (drag.moved) { S.els[k] = [el.offsetLeft, el.offsetTop]; save(); settle(k); }
      drag = null;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }
}
