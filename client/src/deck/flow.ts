/* Air flow slide: hour columns across the top, one row per air asset (call sign, count x type (role),
   ordnance) with its time windows drawn as bars labeled by role. Tasked assets first; contingency assets
   below a blank row. The mission TOS is shaded. Every shape is native, so the exported slide stays editable.
   Shapes in page pixels (1000 x 750). No DOM. */
import type { DataRow } from '../data/types';
import type { Node, Para, Run, Stroke } from '../export/ir';
import { alignWindows, flowAxis, fmtHour, parseWindows, type FlowWindow } from '../analysis/flow';

const PT = 1 / 0.72;
const run = (text: string, size: number, o: Partial<Run> = {}): Run => ({ text, color: '000000', size: size * PT, bold: false, italic: false, font: 'Arial', ...o });
const para = (runs: Run[], align: Para['align'] = 'center'): Para => ({ runs, align });
const stroke = (color: string, width: number, dash: Stroke['dash'] = 'solid'): Stroke => ({ color, width, dash, transparency: 0 });

export const FLOW_COLORS = { actual: '00B050', notional: '0000FF', tank: '7030A0', tos: 'ED7D31', tosLine: 'FFC000' };

/** Layout, page pixels. */
const LX = 50, LW = 225, PX0 = 300, PX1 = 930, RX1 = 960, HY = 212, RY0 = 244, RYMAX = 735, RHMAX = 56, RHMIN = 40;

export interface FlowAsset {
  id: string;
  cat: 'Tasked' | 'Contingency';
  label: string[];
  bars: Array<FlowWindow & { color: string; dash: boolean }>;
}

const up = (s: string | undefined): string => String(s || '').trim().toUpperCase();

/** Alert text for an asset: "ALERT 30 at AB CENTRO". */
export function alertText(r: DataRow): string {
  const a = up(r.alert), loc = String(r.loc || '').trim();
  if (!a) return '';
  return (/^ALERT/.test(a) ? a : 'ALERT ' + a) + (loc ? ' at ' + loc.toUpperCase() : '');
}

const isTank = (s: string): boolean => /^(TANK|TANKER|AR TANKER)\b/i.test(s.trim());

/** Rows of the flow from the air assets list. anchor: TOS start, minutes. */
export function flowAssets(rows: DataRow[], anchor: number | null): FlowAsset[] {
  const firstStart = (() => { for (const r of rows) { const w = parseWindows(r.tos || '').wins[0]; if (w) return w.s; } return null; })();
  const anc = anchor ?? firstStart ?? 0;
  return rows.map(r => {
    const cat = r.cat === 'Contingency' ? 'Contingency' : 'Tasked';
    const role = up(r.role), alert = alertText(r), actual = r.status === 'Actual';
    const n = String(r.num || '').trim(), type = up(r.type);
    const l2 = [n && type ? `${n} x ${type}` : n || type, role ? `(${role})` : ''].filter(Boolean).join(' ');
    const label = [up(r.cs), l2, up(r.ord)].filter(Boolean);
    const bars = alignWindows(parseWindows(r.tos || '').wins, anc).map(w => {
      const lab = up(w.label) || (alert ? alert : role);
      const dash = !!alert && (!w.label || /^ALERT/i.test(w.label));
      const color = actual ? FLOW_COLORS.actual : isTank(lab) || (!w.label && isTank(role)) ? FLOW_COLORS.tank : FLOW_COLORS.notional;
      return { ...w, label: dash && !w.label ? alert : lab, color, dash };
    });
    return { id: r.id, cat, label, bars };
  });
}

/** The briefing flight as an air asset row: call sign, aircraft list and TOS. Role defaults to CAS.
    null when there is no flight call sign or aircraft, or when an air asset row already has the call sign. */
export function ownFlight(brief: Record<string, string>, aircraft: DataRow[], assets: DataRow[]): DataRow | null {
  const cs = String(brief.flight || '').trim();
  if (!cs && !aircraft.length) return null;
  if (cs && assets.some(a => up(a.cs) === cs.toUpperCase())) return null;
  const types = aircraft.map(a => up(a.type)).filter(Boolean);
  const type = types.sort((a, b) => types.filter(t => t === b).length - types.filter(t => t === a).length)[0] || '';
  const loads = [...new Set(aircraft.map(a => String(a.load || '').trim()).filter(Boolean))];
  const ord = loads.length === 1 && aircraft.length > 1 ? loads[0] + ' each' : loads.join(' / ');
  const role = String(brief.frole || '').trim() || 'CAS';
  const t0 = String(brief.tos0 || '').trim(), t1 = String(brief.tos1 || '').trim();
  return { id: 'own', cat: 'Tasked', cs: cs || 'FLIGHT', num: aircraft.length ? String(aircraft.length) : '', type, role, ord, status: 'Actual', tos: t0 && t1 ? `${t0}-${t1} ${role}` : '' };
}

/** Text width in page px, Arial, rough. */
const textW = (t: string, pt: number): number => t.length * pt * PT * 0.56;

function legend(): Node[] {
  const box = (y: number, t: string): Node => ({ k: 'box', x: 55, y, w: 66, h: 20, rot: 0, fill: { color: 'FFFFFF', transparency: 0 }, line: stroke('000000', 0.75), name: t, text: { paras: [para([run(t, 7)])], valign: 'middle', inset: [2, 0, 2, 0] } });
  const bar = (y: number, c: string, name: string): Node => ({ k: 'path', segs: [{ t: 'M', p: [48, y] }, { t: 'L', p: [124, y] }], line: stroke(c, 4.5), name });
  return [box(128, 'ACTUAL'), bar(154, FLOW_COLORS.actual, 'Actual'), box(170, 'NOTIONAL'), bar(196, FLOW_COLORS.notional, 'Notional'), bar(203, FLOW_COLORS.tank, 'Notional tanker')];
}

/** Flow pages. title: shapes of the slide title; tos in axis minutes. */
export function flowPages(titleNodes: Node[], assets: FlowAsset[], tos: [number, number] | null): Node[][] {
  const all = assets.flatMap(a => a.bars);
  const ax = flowAxis(all, tos);
  const tx = (m: number): number => PX0 + (Math.min(Math.max(m, ax.start), ax.end) - ax.start) / (ax.end - ax.start) * (PX1 - PX0);
  const tasked = assets.filter(a => a.cat === 'Tasked'), cont = assets.filter(a => a.cat === 'Contingency');
  /* row slots: tasked, one blank row, contingency */
  const slots: Array<FlowAsset | null> = [...tasked, ...(tasked.length && cont.length ? [null] : []), ...cont];
  if (!slots.length) slots.push(...Array.from({ length: 6 }, () => null));
  const perPage = Math.floor((RYMAX - RY0) / RHMIN);
  const pages: Node[][] = [];
  for (let p = 0; p < slots.length; p += perPage) {
    const rows = slots.slice(p, p + perPage);
    const rh = Math.min(RHMAX, (RYMAX - RY0) / Math.max(rows.length, 1)), bottom = RY0 + rh * rows.length;
    const nodes: Node[] = [...titleNodes, ...legend()];
    if (tos) {
      const x0 = tx(tos[0]), x1 = tx(tos[1]);
      if (x1 > x0) nodes.push({ k: 'box', x: x0, y: RY0, w: x1 - x0, h: bottom - RY0, rot: 0, fill: { color: FLOW_COLORS.tos, transparency: 80 }, line: stroke(FLOW_COLORS.tosLine, 1.5), name: 'TOS' });
    }
    for (let h = 0; h <= ax.hours; h++) {
      const m = ax.start + h * 60, x = tx(m);
      nodes.push({ k: 'path', segs: [{ t: 'M', p: [x, RY0 - 4] }, { t: 'L', p: [x, bottom] }], line: stroke('000000', 1.5), name: 'Hour ' + fmtHour(m) });
      nodes.push({ k: 'box', x: x - 20, y: HY, w: 40, h: 20, rot: 0, fill: { color: 'FFFFFF', transparency: 0 }, line: stroke('000000', 0.75), name: 'Hour label', text: { paras: [para([run(fmtHour(m), 7.5)])], valign: 'middle', inset: [0, 0, 0, 0] } });
      if (h < ax.hours) {
        const xh = tx(m + 30);
        nodes.push({ k: 'path', segs: [{ t: 'M', p: [xh, RY0] }, { t: 'L', p: [xh, bottom] }], line: stroke('000000', 1, 'dash'), name: 'Half hour' });
      }
    }
    nodes.push({ k: 'path', segs: [{ t: 'M', p: [LX, RY0] }, { t: 'L', p: [RX1, RY0] }], line: stroke('000000', 1), name: 'Row line' });
    rows.forEach((a, i) => {
      const y = RY0 + i * rh;
      nodes.push({ k: 'path', segs: [{ t: 'M', p: [LX, y + rh] }, { t: 'L', p: [RX1, y + rh] }], line: stroke('000000', 1), name: 'Row line' });
      if (!a) return;
      const fs = a.label.length > 2 || rh < 46 ? 7.5 : 8.5;
      nodes.push({ k: 'box', x: LX, y, w: LW, h: rh, rot: 0, name: a.label[0] || 'Asset', text: { paras: a.label.map(t => para([run(t, t === a.label[0] ? fs + 0.5 : fs, { bold: true })])), valign: 'middle', inset: [0, 0, 0, 0], wrap: true } });
      const by = y + rh * 0.64;
      for (const b of a.bars) {
        const x0 = tx(b.s), x1 = tx(b.e);
        if (x1 - x0 < 1) continue;
        nodes.push({ k: 'path', segs: [{ t: 'M', p: [x0, by] }, { t: 'L', p: [x1, by] }], line: stroke(b.color, 5, b.dash ? 'dash' : 'solid'), name: (a.label[0] || 'Asset') + ' ' + fmtHour(b.s) + '-' + fmtHour(b.e) });
        if (b.label) {
          const w = textW(b.label, 7) + 10, cx = Math.min(Math.max((x0 + x1) / 2, PX0 + w / 2), RX1 - w / 2);
          nodes.push({ k: 'box', x: cx - w / 2, y: by - 19, w, h: 12, rot: 0, fill: { color: 'FFFFFF', transparency: 0 }, line: stroke('000000', 0.75), name: 'Role', text: { paras: [para([run(b.label, 7)])], valign: 'middle', inset: [0, 0, 0, 0] } });
        }
      }
    });
    pages.push(nodes);
  }
  return pages;
}
