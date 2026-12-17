/* WPT table (W, IP, HA, BP, OP) and TGT table (TRPs). */
import { S } from '../state';
import type { OverlayPoint } from '../data/types';
import { $, esc } from '../lib/dom';
import { mgrs } from '../lib/mgrs';
import { fc } from './page';
import { WK, numOf } from './overlays';
import { pointShown } from './visible';

export function renderTables(): void {
  for (const k of ['wpt', 'tgt']) {
    const kinds: string[] = k === 'wpt' ? WK : ['T'], dg = +(k === 'wpt' ? S.pw : S.pt);
    const pts = (S.points as OverlayPoint[]).filter(p => kinds.includes(p.kind) && pointShown(p)).sort((a, b) => numOf(a) - numOf(b));
    const g = fc ? mgrs(fc[0], fc[1], dg) : { gzd: '', sq: '' };
    /* points without a grid stay in the table with the grid blank */
    const ms = pts.map(p => Number.isFinite(p.lat) && Number.isFinite(p.lon) ? mgrs(p.lat, p.lon, dg) : null), pm = ms.filter((m): m is NonNullable<typeof m> => !!m);
    const one = pm.length > 0 && pm.every(m => m.gzd === pm[0].gzd && m.sq === pm[0].sq);
    let h = `<tr><th>WGS 84</th><th>WPT</th><th>${one ? pm[0].gzd + ' ' + pm[0].sq : g.gzd}</th><th>ELEV</th></tr>`;
    if (!pts.length) h += `<tr><td class="l" colspan="4" style="font-weight:400;color:#555"></td></tr>`;
    pts.forEach((p, i) => {
      const m = ms[i], ev = typeof p.elev === 'number' ? p.elev + '&rsquo;' : esc(p.elev);
      h += `<tr><td class="l">${esc(p.name)}</td><td>${esc(p.num)}</td><td>${m ? (one ? '' : m.sq + ' ') + m.e + ' ' + m.n : ''}</td><td>${ev}</td></tr>`;
    });
    $('el-' + k).firstElementChild!.innerHTML = h;
  }
}
