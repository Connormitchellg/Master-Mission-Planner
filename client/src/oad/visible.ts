/* Waypoint and route visibility, kept per OAD. Waypoints and routes in the frame show unless set by hand. */
import { S, LNS, slideNow, oadOf, save } from '../state';
import { $, esc } from '../lib/dom';
import type { OverlayLine, OverlayPoint } from '../data/types';
import { inPage, pathInPage, itemShown } from '../analysis/inframe';
import { P, PW, PH, fc, mpx } from './page';
import { KN, WK, drawPoints, numOf } from './overlays';
import { renderTables } from './tables';
import { settle } from './blocks';

const showMap = (): Record<string, boolean> | undefined => oadOf(slideNow())?.show;

/** A waypoint is shown on the open OAD. Points without a grid stay listed in the table. */
export function pointShown(p: OverlayPoint): boolean {
  if (!WK.includes(p.kind)) return true;
  if (!fc || !Number.isFinite(p.lat) || !Number.isFinite(p.lon)) return itemShown(showMap(), p.id, true);
  const [x, y] = P(p.lat, p.lon), box = p.kind === 'HA' || p.kind === 'BP', k = 1000 / mpx();
  return itemShown(showMap(), p.id, inPage(x, y, PW, PH, box ? p.wk! * k : 0, box ? p.hk! * k : 0));
}

/** A route is shown on the open OAD. Other lines always are. */
export function lineShown(l: OverlayLine): boolean {
  return l.kind !== 'route' || itemShown(showMap(), l.id, !fc || pathInPage(l.pts.map(q => P(q[0], q[1])), PW, PH));
}

const wpts = (): OverlayPoint[] => (S.points as OverlayPoint[]).filter(p => WK.includes(p.kind)).sort((a, b) => numOf(a) - numOf(b));
const routes = (): OverlayLine[] => LNS().filter(l => l.kind === 'route');

let built = '';
/** Brings the checkbox list up to date. Rebuilt only when its items change, so a focused box keeps focus. */
export function renderVisible(): void {
  const ws = wpts(), rs = routes(), on = new Map<string, boolean>();
  for (const p of ws) on.set(p.id, pointShown(p));
  for (const l of rs) on.set(l.id, lineShown(l));
  const row = (id: string, text: string) => `<label class="tg"><input type="checkbox" data-vid="${esc(id)}"><span>${esc(text)}</span></label>`;
  const grp = (t: string, rows: string[]) => rows.length ? `<div class="vh">${t}</div>${rows.join('')}` : '';
  const html = grp('Waypoints', ws.map(p => row(p.id, `${p.num} ${p.name}${p.kind === 'W' ? '' : ' · ' + KN[p.kind]}`))) + grp('Routes', rs.map(l => row(l.id, l.name || 'Route')));
  if (html !== built) { $('vislist').innerHTML = html; built = html; }
  $('vislist').querySelectorAll<HTMLInputElement>('[data-vid]').forEach(i => { i.checked = !!on.get(i.dataset.vid!); });
  $('ct-vis').textContent = on.size ? `${[...on.values()].filter(Boolean).length} of ${on.size}` : '';
}

export function initVisible(): void {
  const redraw = () => { save(); drawPoints(); renderTables(); settle(); };
  const setAll = (v: boolean) => {
    const o = oadOf(slideNow());
    if (!o) return;
    o.show = Object.fromEntries([...wpts(), ...routes()].map(x => [x.id, v]));
    redraw();
  };
  $('vislist').onchange = e => {
    const t = e.target as HTMLInputElement, o = oadOf(slideNow());
    if (!o || !t.dataset.vid) return;
    (o.show || (o.show = {}))[t.dataset.vid] = t.checked;
    redraw();
  };
  $('visall').onclick = () => setAll(true);
  $('visnone').onclick = () => setAll(false);
  $('visframe').onclick = () => { const o = oadOf(slideNow()); if (o) { delete o.show; redraw(); } };
}
