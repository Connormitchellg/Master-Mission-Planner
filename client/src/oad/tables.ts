/* WPT table (W, IP, HA, BP, OP) and TGT table (TRPs). */
import { S, PTS } from '../state';
import { $, esc } from '../lib/dom';
import { mgrs } from '../lib/mgrs';
import { fc } from './page';
import { WK, numOf } from './overlays';

export function renderTables(): void {
  for (const k of ['wpt', 'tgt']) {
    const kinds: string[] = k === 'wpt' ? WK : ['T'], dg = +(k === 'wpt' ? S.pw : S.pt);
    const pts = PTS().filter(p => kinds.includes(p.kind)).sort((a, b) => numOf(a) - numOf(b));
    const g = fc ? mgrs(fc[0], fc[1], dg) : { gzd: '', sq: '' };
    const ms = pts.map(p => mgrs(p.lat, p.lon, dg)), one = ms.length && ms.every(m => m.gzd === ms[0].gzd && m.sq === ms[0].sq);
    let h = `<tr><th>WGS 84</th><th>WPT</th><th>${one ? ms[0].gzd + ' ' + ms[0].sq : g.gzd}</th><th>ELEV</th></tr>`;
    if (!pts.length) h += `<tr><td class="l" colspan="4" style="font-weight:400;color:#555"></td></tr>`;
    pts.forEach((p, i) => {
      const m = ms[i], ev = typeof p.elev === 'number' ? p.elev + '&rsquo;' : esc(p.elev);
      h += `<tr><td class="l">${esc(p.name)}</td><td>${esc(p.num)}</td><td>${one ? '' : m.sq + ' '}${m.e} ${m.n}</td><td>${ev}</td></tr>`;
    });
    $('el-' + k).firstElementChild!.innerHTML = h;
  }
}
