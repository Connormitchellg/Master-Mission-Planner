/* SLAP slide: solar and lunar analysis in the four-quadrant brief layout. */
import { save, curSlide, slideNow, oadOf } from '../state';
import { $, esc, tw } from '../lib/dom';
import type { Slide, SlapData } from '../data/types';
import {
  type Body, type DayEvents, type Pos, type Site, CLOUDS, LUNAR_THRESHOLD, dayEvents, durHHMM, dmText, hhmm, instant,
  moonPhase, offText, parseHHMM, parseOff, position, zoneOffset,
} from '../analysis/astro';

export const SLAP_DEF = (): SlapData => ({ loc: '', date: '', off: '', tos: ['', ''], win: ['', ''], start: '', body: 'auto', hl: {}, notes: '', concl: '' });

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const BLUE = '#0000ff', RED = '#ff0000', GREEN = '#008000', HLF = '#f6d9c4', HLS = '#e0702a';
const CC = ['#0000ff', '#ffff00', '#ff0000', '#008000'];

/** Everything the quadrants draw, from the slide inputs and the base OAD center. */
interface Ctx {
  name: string; site: Site; date: string; y: number; m: number; d: number;
  tos: [number, number]; win: [number, number]; start: number;
  ev: DayEvents; phase: { pct: number; name: string };
  top: Body | 'both'; prim: Body;
}

const slapOf = (sl: Slide): SlapData => (sl.slap || (sl.slap = SLAP_DEF()));

/** Local hours of the slide inputs; null until date and TOS are valid. */
function ctxOf(sl: Slide): Ctx | null {
  const D = slapOf(sl), base = oadOf(sl);
  if (!base || !base.frame || !/^\d{4}-\d{2}-\d{2}$/.test(D.date)) return null;
  const t0 = parseHHMM(D.tos[0]);
  let t1 = parseHHMM(D.tos[1]);
  if (t0 === null || t1 === null) return null;
  if (t1 < t0) t1 += 24;
  const [lat, lon] = base.frame.c;
  const off = parseOff(D.off) ?? zoneOffset(lat, lon, instant(D.date, t0, Math.round(lon * 4)));
  const site: Site = { lat, lon, off };
  let w0 = parseHHMM(D.win[0]), w1 = parseHHMM(D.win[1]);
  w0 = w0 === null ? Math.floor(t0) - 1 : (w0 > t0 ? w0 - 24 : w0);
  w1 = w1 === null ? Math.ceil(t1) + 1 : (w1 < w0 ? w1 + 24 : w1);
  if (w1 < t1) w1 += 24;
  w1 = Math.min(w1, w0 + 12);
  const at = (h: number) => instant(D.date, h, off);
  let sunUp = false;
  for (let h = t0; h <= t1 + 1e-9; h += 1 / 12) if (position('Sun', site, at(h)).alt > -6) { sunUp = true; break; }
  const top: Body | 'both' = D.body === 'sun' ? 'Sun' : D.body === 'moon' ? 'Moon' : D.body === 'both' ? 'both' : sunUp ? 'Sun' : 'Moon';
  const prim: Body = top === 'both' ? (sunUp ? 'Sun' : 'Moon') : top;
  const st = parseHHMM(D.start);
  const start = st !== null ? st : prim === 'Sun' ? 4 : ((Math.floor(t0) - 3) % 24 + 24) % 24;
  const [y, m, d] = D.date.split('-').map(Number);
  return {
    name: D.loc || base.name, site, date: D.date, y, m, d, tos: [t0, t1], win: [w0, w1], start,
    ev: dayEvents(site, D.date), phase: moonPhase(at((t0 + t1) / 2)), top, prim,
  };
}

const T = (x: number, y: number, t: string, o: { a?: string; s?: number; f?: string; c?: string; i?: boolean; b?: boolean; r?: number } = {}): string =>
  `<text x="${x.toFixed(1)}" y="${y.toFixed(1)}"${o.a ? ` text-anchor="${o.a}"` : ''} font-size="${o.s || 7}" font-family="${o.f || 'Arial'}"${o.c ? ` fill="${o.c}"` : ''}${o.i ? ' font-style="italic"' : ''}${o.b ? ' font-weight="700"' : ''}${o.r ? ` transform="rotate(${o.r} ${x} ${y})"` : ''}>${esc(t)}</text>`;
const box = (x: number, y: number, w: number, h: number): string => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#fff" stroke="#000" stroke-width="1"/>`;
const TIMES = 'Times New Roman, Times, serif';
const offStr = (c: Ctx): string => offText(c.site.off);
const at = (c: Ctx, h: number): Date => instant(c.date, h, c.site.off);
const bodyWord = (b: Body): string => (b === 'Sun' ? 'Solar' : 'Lunar');

function arrow(x1: number, y1: number, x2: number, y2: number, c: string): string {
  const a = Math.atan2(y2 - y1, x2 - x1), k = 6;
  return `<line x1="${x1}" y1="${y1}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="${c}" stroke-width="1"/><path d="M${x2.toFixed(1)} ${y2.toFixed(1)}L${(x2 - k * Math.cos(a - .35)).toFixed(1)} ${(y2 - k * Math.sin(a - .35)).toFixed(1)}L${(x2 - k * Math.cos(a + .35)).toFixed(1)} ${(y2 - k * Math.sin(a + .35)).toFixed(1)}Z" fill="${c}"/>`;
}

/* ---------- Daily Illumination ---------- */
function dailySvg(c: Ctx, body: Body, x0: number, y0: number): string {
  const W = 450, H = 315, px = x0 + 165, pw = 255, py = y0 + 40, ph = 208, N = 288;
  const sun = body === 'Sun';
  const lux: number[] = [];
  for (let i = 0; i <= N; i++) lux.push(position(body, c.site, at(c, c.start + i / 12)).lux * (sun ? .001 : 1));
  const peak = Math.max(...lux);
  const ymax = sun ? (peak > 125 ? 150 : 125) : Math.max(.1, Math.ceil(peak * 1.05 / .05) * .05);
  const X = (i: number) => px + i / N * pw, Y = (v: number) => py + ph - Math.min(v, ymax) / ymax * ph;
  let s = box(x0, y0, W, H) + T(x0 + 300, y0 + 30, `${bodyWord(body)} Daily Illumination`, { a: 'middle', s: 17, f: TIMES });
  const info: [string, string | null, boolean?][] = sun
    ? [['Location:', c.name], ['Latitude/Longitude:', `${dmText(c.site.lat, true)} ${dmText(c.site.lon, false)}`, true], ['Start Time/Date:', `${hhmm(c.start)} , ${c.d} ${MONTHS[c.m - 1].slice(0, 3)} ${c.y}`], ['Time Offset:', offStr(c)]]
    : [['Moon: ' + c.phase.name, null], ['Location:', c.name], ['Latitude/Longitude:', `${dmText(c.site.lat, true)} ${dmText(c.site.lon, false)}`, true], ['Start DTG', `${hhmm(c.start)} , ${c.d} ${MONTHS[c.m - 1].slice(0, 3)} ${c.y}`], ['Time Offset:', offStr(c)], ['Percent Illumination:', c.phase.pct + '%']];
  info.forEach(([k, v, sm], i) => {
    const yy = y0 + (sun ? 60 : 30) + i * (sun ? 50 : 42);
    s += T(x0 + 10, yy, k, { s: 9.5, f: TIMES, i: v !== null });
    if (v !== null) s += T(x0 + 10, yy + 15, v, { s: sm ? 6.5 : 10.5, f: TIMES });
  });
  CLOUDS.forEach(([, div], k) => {
    let d = `M${X(0)} ${Y(0)}`;
    lux.forEach((v, i) => { d += `L${X(i).toFixed(1)} ${Y(v / div).toFixed(1)}`; });
    s += `<path d="${d}L${X(N)} ${Y(0)}Z" fill="${CC[k]}"/>`;
  });
  /* TOS */
  const r = (h: number) => (((h - c.start) % 24) + 24) % 24;
  const a = r(c.tos[0]), b = Math.min(24, a + (c.tos[1] - c.tos[0]));
  s += `<rect x="${X(a * 12).toFixed(1)}" y="${py}" width="${Math.max(1, X(b * 12) - X(a * 12)).toFixed(1)}" height="${ph}" fill="${HLF}" fill-opacity=".45" stroke="${HLS}" stroke-width="1.5"/>`;
  if (!sun) s += `<line x1="${px}" y1="${Y(LUNAR_THRESHOLD).toFixed(1)}" x2="${px + pw}" y2="${Y(LUNAR_THRESHOLD).toFixed(1)}" stroke="#000" stroke-width=".8"/>`;
  s += `<path d="M${px} ${py + ph}H${px + pw + 12}M${px} ${py + ph}V${py - 14}" stroke="#000" fill="none"/><path d="M${px + pw + 12} ${py + ph}l-6 -3v6zM${px} ${py - 14}l-3 6h6z" fill="#000"/>`;
  const step = sun ? 25 : ymax / 10;
  for (let v = 0; v <= ymax + 1e-9; v += step) {
    const yy = Y(v);
    s += `<line x1="${px - 4}" y1="${yy.toFixed(1)}" x2="${px}" y2="${yy.toFixed(1)}" stroke="#000"/>` + T(px - 6, yy + 2.5, sun ? String(Math.round(v)) : v.toFixed(4), { a: 'end', s: 6.5 });
  }
  if (sun) for (let v = 5; v < ymax; v += 5) if (v % 25) s += `<line x1="${px - 2}" y1="${Y(v).toFixed(1)}" x2="${px}" y2="${Y(v).toFixed(1)}" stroke="#000" stroke-width=".6"/>`;
  for (let h = Math.ceil(c.start + 1e-9); h < c.start + 24; h++) {
    const xx = X((h - c.start) * 12);
    s += `<line x1="${xx.toFixed(1)}" y1="${py + ph}" x2="${xx.toFixed(1)}" y2="${py + ph + (h % 4 ? 2 : 4)}" stroke="#000" stroke-width="${h % 4 ? .6 : 1}"/>`;
    if (h % 4 === 0) s += T(xx, py + ph + 13, hhmm(h), { a: 'middle', s: 7 });
  }
  s += T(px + pw / 2, py + ph + 28, 'Time (hrs)', { a: 'middle', s: 9.5, f: TIMES, i: true });
  s += T(px - 38, py + ph / 2, sun ? 'Illuminance (lux x 1000)' : 'Illuminance (lux)', { a: 'middle', s: 9.5, f: TIMES, i: true, r: -90 });
  const ly = y0 + H - 12;
  if (!sun) s += `<line x1="${x0 + 28}" y1="${ly - 3}" x2="${x0 + 50}" y2="${ly - 3}" stroke="#000"/>` + T(x0 + 56, ly, `Lunar Threshold: ${LUNAR_THRESHOLD}`, { s: 8, f: TIMES });
  CLOUDS.forEach(([n], i) => { const xx = x0 + 180 + i * 68; s += `<rect x="${xx}" y="${ly - 8}" width="10" height="8" fill="${CC[i]}" stroke="#000" stroke-width=".4"/>` + T(xx + 12, ly, n, { s: 7.5, f: TIMES }); });
  return s;
}

/* ---------- Angles ---------- */
interface Row extends Pos { t: number; tos: boolean }
function rowsOf(c: Ctx, body: Body): Row[] {
  const tos = [c.tos[0], ...(c.tos[1] - c.tos[0] > 1 / 120 ? [c.tos[1]] : [])];
  const R: Row[] = tos.map(t => ({ t, tos: true, ...position(body, c.site, at(c, t)) }));
  for (let h = Math.ceil(c.win[0] - 1e-9); h <= c.win[1] + 1e-9; h++) if (!tos.some(t => Math.abs(t - h) < 1 / 120)) R.push({ t: h, tos: false, ...position(body, c.site, at(c, h)) });
  return R;
}

function anglesSvg(c: Ctx, body: Body, x0: number, y0: number): string {
  const sun = body === 'Sun', W = 450, H = 315, rows = rowsOf(c, body);
  const col = (r: Row) => (r.tos ? GREEN : r.rising ? BLUE : RED);
  const lx = (r: Row) => (sun ? r.lux.toFixed(3) : r.lux.toFixed(3));
  let s = box(x0, y0, W, H) + T(x0 + 215, y0 + 24, `${bodyWord(body)} Angles`, { a: 'middle', s: 9 });
  const ox = x0 + 30, oy = y0 + 155, L = 150;
  s += `<path d="M${ox} ${y0 + 20}V${oy}H${ox + 170}" stroke="#000" fill="none" stroke-width=".8"/>` + T(ox - 4, y0 + 18, '90', { a: 'middle', s: 7 }) + T(ox + 175, oy + 12, '0', { s: 7 });
  const vis = rows.filter(r => r.alt > 0).sort((a, b) => b.alt - a.alt);
  for (const r of [...vis].reverse()) { const a = r.alt * Math.PI / 180; s += arrow(ox, oy, ox + L * Math.cos(a) * .95, oy - L * Math.sin(a) * .75, col(r)); }
  const sp = Math.min(15, 128 / Math.max(1, vis.length));
  vis.forEach((r, i) => { s += T(ox + 72 + i * Math.min(6, 30 / vis.length), y0 + 42 + i * sp, `${hhmm(r.t)}/${r.alt.toFixed(1)}°/${lx(r)} LUX`, { s: 7.5, c: col(r) }); });
  const cx = x0 + 345, cy = y0 + 105;
  s += `<path d="M${cx} ${y0 + 18}V${y0 + 195}M${cx - 65} ${cy}H${cx + 65}" stroke="#000" stroke-width=".8"/>` + T(cx, y0 + 15, 'N', { a: 'middle', s: 8 }) + T(cx, y0 + 206, 'S', { a: 'middle', s: 8 });
  for (const r of vis) { const a = r.az * Math.PI / 180; s += arrow(cx, cy, cx + 55 * Math.sin(a), cy - 55 * Math.cos(a), col(r)); }
  const placed: [number, number][] = [];
  for (const r of [...vis].sort((a, b) => Math.cos(b.az * Math.PI / 180) - Math.cos(a.az * Math.PI / 180))) {
    const a = r.az * Math.PI / 180, side = Math.sin(a) < 0 ? -1 : 1;
    let ly = cy - 72 * Math.cos(a) + 3;
    while (placed.some(p => p[0] === side && Math.abs(p[1] - ly) < 9)) ly += 9;
    placed.push([side, ly]);
    s += T(cx + 72 * Math.sin(a), ly, `${hhmm(r.t)}/${r.az.toFixed(1)}°`, { a: Math.sin(a) < -.2 ? 'end' : Math.sin(a) > .2 ? 'start' : 'middle', s: 7, c: r.tos ? GREEN : '#000' });
  }
  const iy = y0 + 228;
  [`Location: ${c.name}`, `Latitude: ${dmText(c.site.lat, true)}`, `Longitude: ${dmText(c.site.lon, false)}`, `Date: ${c.d} ${MONTHS[c.m - 1]} ${c.y}`, `Time Offset: ${offStr(c)}`]
    .forEach((t, i) => { s += T(x0 + 12, iy + i * 12.5, t, { s: 6.8 }); });
  const e = c.ev, evs: [string, number | null][] = [['BMNT', e.bmnt], ['Sunrise', e.sunrise], ['Sunset', e.sunset], ['EENT', e.eent], ['Moonrise', e.moonrise], ['Moonset', e.moonset]];
  evs.sort((a, b) => (a[1] ?? -1) - (b[1] ?? -1)).forEach(([k, v], i) => { s += T(x0 + 158, iy + i * 12.5, `${k}: ${hhmm(v)}`, { s: 6.8 }); });
  const tx = x0 + 232, cols = [0, 30, 55, 82], rh = Math.min(11, 78 / Math.max(1, rows.length - 1)), fs = Math.min(6.8, rh * .72);
  ['Time', 'ALT', 'AZ', 'LUX'].forEach((h, j) => { s += T(tx + cols[j], iy - 12, h, { s: 6.8 }); });
  const nt = rows.filter(r => r.tos).length;
  s += `<rect x="${tx - 3}" y="${(iy - rh * .77).toFixed(1)}" width="112" height="${(rh * nt).toFixed(1)}" fill="#fbe3d0" stroke="#f0a050"/>`;
  rows.forEach((r, i) => [hhmm(r.t), String(Math.round(r.alt)), String(Math.round(r.az)), sun ? (r.lux / 1e4).toFixed(3) : r.lux.toFixed(3)]
    .forEach((v, j) => { s += T(tx + cols[j], iy + i * rh, v, { s: fs }); }));
  [[`Rising ${sun ? 'Sun' : 'Moon'}`, BLUE], [`Falling ${sun ? 'Sun' : 'Moon'}`, RED], ['TOS', GREEN]].forEach(([n, cl], i) => {
    s += `<rect x="${x0 + 357}" y="${iy - 8 + i * 12.5}" width="13" height="7" fill="${cl}" stroke="#000" stroke-width=".4"/>` + T(x0 + 374, iy - 1 + i * 12.5, n, { s: 6.8 });
  });
  return s;
}

/* ---------- Site summary ---------- */
const inSpan = (h: number | null, a: number, b: number): boolean => h !== null && [h - 24, h, h + 24].some(x => x >= a - 1e-9 && x <= b + 1e-9);

function summarySvg(c: Ctx, D: SlapData, x0: number, y0: number): string {
  const W = 450, H = 256, e = c.ev, [w0, w1] = c.win;
  let s = `<rect x="${x0}" y="${y0}" width="${W}" height="${H}" fill="#eef0f2"/>` + T(x0 + 10, y0 + 16, 'Solar / Lunar Site Summary Table', { s: 8, b: true });
  [`Location:   ${c.name}`, `Latitude:   ${dmText(c.site.lat, true)}`, `Longitude:   ${dmText(c.site.lon, false)}`].forEach((t, i) => { s += T(x0 + 10, y0 + 34 + i * 15, t, { s: 7.8 }); });
  s += T(x0 + 290, y0 + 34, `Start Date:   ${c.m}/${c.d}/${c.y}`, { s: 7.8 }) + T(x0 + 290, y0 + 49, `Offset from Universal Time (UTC): ${offStr(c)}`, { s: 7.8 });
  const sol: [string, string, string, number | null][] = [
    ['sr', 'Sunrise:', hhmm(e.sunrise), e.sunrise], ['ss', 'Sunset:', hhmm(e.sunset), e.sunset],
    ['bct', 'Begin Civil Twilight:', hhmm(e.bmct), e.bmct], ['ect', 'End Civil Twilight:', hhmm(e.eect), e.eect],
    ['bnt', 'Begin Nautical Twilight:', hhmm(e.bmnt), e.bmnt], ['ent', 'End Nautical Twilight:', hhmm(e.eent), e.eent],
    ['stt', 'Longitudinal Passage Time:', hhmm(e.sunTransit), e.sunTransit], ['sta', 'Longitudinal Passage Altitude:', e.sunTransitAlt === null ? '----' : e.sunTransitAlt.toFixed(1), null],
    ['dl', 'Hours of Daylight:', durHHMM(e.daylight), null],
  ];
  const lun: [string, string, string, number | null][] = [
    ['mr', 'Moonrise:', hhmm(e.moonrise), e.moonrise], ['ms', 'Moonset:', hhmm(e.moonset), e.moonset],
    ['mtt', 'Longitudinal Passage Time:', hhmm(e.moonTransit), e.moonTransit], ['mta', 'Longitudinal Passage Altitude:', e.moonTransitAlt === null ? '----' : e.moonTransitAlt.toFixed(1), null],
    ['pct', '% Illumination:', String(c.phase.pct), null],
  ];
  s += T(x0 + 10, y0 + 100, 'Solar Data :', { s: 7.8, b: true }) + T(x0 + 262, y0 + 100, 'Lunar Data :', { s: 7.8, b: true });
  const row = (xx: number, yy: number, [k, lab, v, h]: [string, string, string, number | null], w: number): string => {
    const hl = k in D.hl ? D.hl[k] : inSpan(h, w0, w1);
    return `<g class="hlrow" data-hl="${k}" data-on="${hl ? 1 : 0}"><rect x="${xx - 2}" y="${yy - 9}" width="${w}" height="12" fill="${hl ? HLF : '#eef0f2'}" stroke="${hl ? '#f0a050' : 'none'}"/>`
      + `<line x1="${xx}" y1="${yy + 3}" x2="${xx + w - 4}" y2="${yy + 3}" stroke="#c8ccd0" stroke-width=".5"/>` + T(xx, yy, lab, { s: 7.6 }) + T(xx + w - 26, yy, v, { s: 7.6 }) + '</g>';
  };
  sol.forEach((r, i) => { s += row(x0 + 10, y0 + 118 + i * 15, r, 170); });
  lun.forEach((r, i) => { s += row(x0 + 262, y0 + 118 + i * 15, r, 172); });
  return s;
}

/* ---------- Notes ---------- */
/** Generated summary lines. */
export function autoLines(c: Ctx): string[] {
  const L: string[] = [], e = c.ev, [t0, t1] = c.tos, [w0, w1] = c.win;
  const sev = ([['BMNT', e.bmnt], ['BMCT', e.bmct], ['SUNRISE', e.sunrise], ['SUNSET', e.sunset], ['EECT', e.eect], ['EENT', e.eent]] as [string, number | null][])
    .filter(([, h]) => inSpan(h, w0, w1));
  if (sev.length) L.push('-' + sev.map(([k, h]) => `${k} ${hhmm(h)}`).join(', ') + '.');
  const S5: { t: number; m: Pos; s: Pos }[] = [];
  for (let h = t0; h <= t1 + 1e-9; h += 1 / 12) S5.push({ t: h, m: position('Moon', c.site, at(c, h)), s: position('Sun', c.site, at(c, h)) });
  const up = S5.filter(x => x.m.alt > 0).length, ph = `${c.phase.pct}% ILLUM, ${c.phase.name.toUpperCase()}.`;
  if (up === S5.length) L.push(`-MOON UP THROUGH TOS. ${ph}`);
  else if (!up) L.push(`-NO MOON DURING TOS. ${ph}`);
  else {
    const ev = ([['MOONRISE', e.moonrise], ['MOONSET', e.moonset]] as [string, number | null][]).filter(([, h]) => inSpan(h, t0, t1));
    if (ev.length) L.push('-' + ev.map(([k, h]) => `${k} ${hhmm(h)}`).join(', ') + ` DURING TOS. ${ph}`);
    else {
      const k = S5.findIndex((x, i) => i > 0 && (x.m.alt > 0) !== (S5[i - 1].m.alt > 0));
      L.push(`-${S5[k].m.alt > 0 ? 'MOONRISE' : 'MOONSET'} ${hhmm(S5[k].t)} DURING TOS. ${ph}`);
    }
  }
  const pb = c.prim, alts = S5.map(x => (pb === 'Sun' ? x.s : x.m).alt);
  const lo = Math.round(Math.min(...alts)), hi = Math.round(Math.max(...alts));
  L.push(`-TOS ${hhmm(t0)}-${hhmm(t1)}: ${pb === 'Sun' ? 'SUN' : 'MOON'} ALT ${lo === hi ? lo : `${lo} TO ${hi}`}°.`);
  if (S5.every(x => x.s.alt > 0)) L.push('-DAYLIGHT THROUGH TOS.');
  else if (S5.every(x => x.s.alt < -6)) {
    const ok = CLOUDS.map(([, dv]) => S5.every(x => x.m.lux / dv >= LUNAR_THRESHOLD));
    const any = S5.some(x => x.m.lux >= LUNAR_THRESHOLD);
    if (ok.every(Boolean)) L.push(`-HIGH LIGHT (> ${LUNAR_THRESHOLD} LUX) THROUGH TOS, ALL CLOUD CONDITIONS.`);
    else if (!any) L.push(`-LOW LIGHT (< ${LUNAR_THRESHOLD} LUX) THROUGH TOS.`);
    else if (ok[0]) { const n = ok.indexOf(false); L.push(`-HIGH LIGHT THROUGH TOS ${CLOUDS[0][0].toUpperCase()}${n > 1 ? ` TO ${CLOUDS[n - 1][0].toUpperCase()}` : ''}; LOW LIGHT ${CLOUDS[n][0].toUpperCase()} AND DARKER.`); }
    else L.push(`-LIGHT LEVEL CROSSES ${LUNAR_THRESHOLD} LUX DURING TOS.`);
  } else L.push('-TWILIGHT DURING TOS.');
  return L;
}

function wrap(t: string, font: string, w: number): string[] {
  const out: string[] = [];
  for (const para of t.split('\n')) {
    let line = '';
    for (const word of para.split(/\s+/)) {
      if (!word) continue;
      const n = line ? line + ' ' + word : word;
      if (line && tw(n, font) > w) { out.push(line); line = word; } else line = n;
    }
    out.push(line);
  }
  return out;
}

function notesSvg(c: Ctx, D: SlapData, x0: number, y0: number): string {
  const F = '700 10.5px Arial', W = 440, lh = 13.5;
  let s = '', y = y0 + 18;
  const put = (t: string, gap: number) => { for (const l of wrap(t, F, W)) { s += T(x0 + 8, y, l, { s: 10.5, b: true }); y += lh; } y += gap; };
  for (const l of autoLines(c)) put(l, 6);
  if (D.notes.trim()) for (const l of D.notes.split('\n')) if (l.trim()) put(l, 6);
  y += 6;
  s += T(x0 + 226, y, 'CONCLUSIONS:', { a: 'middle', s: 11.5, b: true }) + `<line x1="${x0 + 186}" y1="${y + 2}" x2="${x0 + 266}" y2="${y + 2}" stroke="#000"/>`;
  y += 20;
  if (D.concl.trim()) for (const l of D.concl.split('\n')) if (l.trim()) put(l, 6);
  return s;
}

/** Draws the open SLAP slide over the page; hides the layer on other slides. */
export function drawSlap(): void {
  const g = document.getElementById('oslap');
  if (!g) return;
  const sl = slideNow();
  const on = !!sl && sl.type === 'slap';
  document.getElementById('pagewrap')?.classList.toggle('slap', on);
  if (!on) { g.style.display = 'none'; g.innerHTML = ''; return; }
  g.style.display = '';
  const D = slapOf(sl!), c = ctxOf(sl!);
  let s = `<rect width="1000" height="750" fill="#fff"/>` + T(500, 82, 'SLAP', { a: 'middle', s: 44, b: true }) + `<rect x="0" y="100" width="1000" height="30" fill="#000"/>`;
  if (!c) {
    s += box(36, 151, 450, 315) + box(514, 151, 450, 315) + `<rect x="36" y="481" width="450" height="256" fill="#eef0f2"/>`;
  } else {
    if (c.top === 'both') s += anglesSvg(c, 'Sun', 36, 151) + anglesSvg(c, 'Moon', 514, 151);
    else s += dailySvg(c, c.top, 36, 151) + anglesSvg(c, c.top, 514, 151);
    s += summarySvg(c, D, 36, 481) + notesSvg(c, D, 514, 481);
  }
  s += `<line x1="128" y1="473" x2="960" y2="473" stroke="#000" stroke-width="4"/><line x1="500" y1="200" x2="500" y2="720" stroke="#000" stroke-width="4"/>`;
  g.innerHTML = s;
}

/** Sidebar fields for the open SLAP slide. */
export function slapEditor(): void {
  const sl = slideNow();
  if (!sl || sl.type !== 'slap') return;
  const D = slapOf(sl), c = ctxOf(sl), base = oadOf(sl);
  const set = (id: string, v: string) => { const e = $(id) as HTMLInputElement; if (document.activeElement !== e) e.value = v; };
  set('sl-loc', D.loc); ($('sl-loc') as HTMLInputElement).placeholder = base ? base.name : '';
  set('sl-date', D.date);
  set('sl-off', D.off); ($('sl-off') as HTMLInputElement).placeholder = c ? offText(c.site.off) : '';
  set('sl-tos0', D.tos[0]); set('sl-tos1', D.tos[1]);
  set('sl-win0', D.win[0]); set('sl-win1', D.win[1]);
  ($('sl-win0') as HTMLInputElement).placeholder = c ? hhmm(c.win[0]) : '';
  ($('sl-win1') as HTMLInputElement).placeholder = c ? hhmm(c.win[1]) : '';
  set('sl-start', D.start); ($('sl-start') as HTMLInputElement).placeholder = c ? hhmm(c.start) : '';
  set('sl-body', D.body);
  set('sl-notes', D.notes); set('sl-concl', D.concl);
  $('sl-auto').textContent = c ? autoLines(c).join('\n') : '';
}

export function initSlap(): void {
  const F: [string, (D: SlapData, v: string) => void][] = [
    ['sl-loc', (D, v) => { D.loc = v; }], ['sl-date', (D, v) => { D.date = v; }], ['sl-off', (D, v) => { D.off = v; }],
    ['sl-tos0', (D, v) => { D.tos[0] = v; }], ['sl-tos1', (D, v) => { D.tos[1] = v; }],
    ['sl-win0', (D, v) => { D.win[0] = v; }], ['sl-win1', (D, v) => { D.win[1] = v; }], ['sl-start', (D, v) => { D.start = v; }],
    ['sl-body', (D, v) => { D.body = v as SlapData['body']; }], ['sl-notes', (D, v) => { D.notes = v; }], ['sl-concl', (D, v) => { D.concl = v; }],
  ];
  for (const [id, fn] of F) {
    $(id).addEventListener('input', e => {
      const sl = curSlide();
      if (sl.type !== 'slap') return;
      fn(slapOf(sl), (e.target as HTMLInputElement).value);
      save(); drawSlap(); slapEditor();
    });
  }
  $('sl-hlreset').onclick = () => { const sl = curSlide(); if (sl.type !== 'slap') return; slapOf(sl).hl = {}; save(); drawSlap(); };
  $('oslap').addEventListener('click', e => {
    const r = (e.target as Element).closest('.hlrow') as SVGGElement | null, sl = curSlide();
    if (!r || sl.type !== 'slap') return;
    slapOf(sl).hl[r.dataset.hl!] = r.dataset.on !== '1';
    save(); drawSlap();
  });
}
