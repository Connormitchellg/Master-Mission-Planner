/* Air flow timing: asset time windows ("2100-2200 CAS", one per line) and the hour axis they are drawn on.
   Times are minutes after midnight of the brief day; a window that ends before it starts runs past midnight,
   and times well before the first event of the day belong to the next day. Pure. */

export interface FlowWindow {
  /** Minutes on the axis day, may exceed 1440. */
  s: number;
  e: number;
  label: string;
}

const RX = /^\s*(\d{3,4})\s*[Zz]?\s*[-–—to]+\s*(\d{3,4})\s*[Zz]?\s*(.*)$/;

const mins = (t: string): number | null => {
  const v = t.padStart(4, '0'), h = +v.slice(0, 2), m = +v.slice(2);
  return h > 24 || m > 59 || (h === 24 && m) ? null : h * 60 + m;
};

/** Parses one window line. null when the line is not a window. */
export function parseWindow(line: string): FlowWindow | null {
  const m = RX.exec(line);
  if (!m) return null;
  const s = mins(m[1]), e0 = mins(m[2]);
  if (s === null || e0 === null) return null;
  const e = e0 <= s ? e0 + 1440 : e0;
  return { s, e, label: m[3].trim() };
}

export interface ParsedWindows { wins: FlowWindow[]; bad: string[] }

/** Every window in a text, one per line. Blank lines are skipped; lines that do not parse are returned in bad. */
export function parseWindows(text: string): ParsedWindows {
  const out: ParsedWindows = { wins: [], bad: [] };
  for (const l of String(text || '').split(/[\n;]+/)) {
    if (!l.trim()) continue;
    const w = parseWindow(l);
    if (w) out.wins.push(w); else out.bad.push(l.trim());
  }
  return out;
}

const hhmm = (m: number): string => { const v = ((m % 1440) + 1440) % 1440; return String(Math.floor(v / 60)).padStart(2, '0') + String(v % 60).padStart(2, '0'); };

/** Window text in standard form. */
export const fmtWindow = (w: FlowWindow): string => `${hhmm(w.s)}-${hhmm(w.e)}${w.label ? ' ' + w.label : ''}`;
export const fmtHour = (m: number): string => hhmm(m);

/** Parses "HHMM" (TOS fields). */
export function parseTime(t: string): number | null {
  const m = /^\s*(\d{3,4})\s*[Zz]?\s*$/.exec(String(t || ''));
  return m ? mins(m[1]) : null;
}

/** Moves windows onto one day: anything starting more than 6 h before the anchor is the next day. */
export function alignWindows(wins: FlowWindow[], anchor: number): FlowWindow[] {
  return wins.map(w => (w.s < anchor - 360 ? { ...w, s: w.s + 1440, e: w.e + 1440 } : w));
}

export interface Axis { start: number; end: number; hours: number }

/** Whole-hour axis covering every window and the TOS. At least 4 h, at most 24 h. */
export function flowAxis(wins: FlowWindow[], tos: [number, number] | null): Axis {
  const s = [...wins.map(w => w.s), ...(tos ? [tos[0]] : [])], e = [...wins.map(w => w.e), ...(tos ? [tos[1]] : [])];
  let start = s.length ? Math.floor(Math.min(...s) / 60) * 60 : 16 * 60;
  let end = e.length ? Math.ceil(Math.max(...e) / 60) * 60 : start + 8 * 60;
  if (end - start < 240) { const pad = 240 - (end - start); start -= Math.floor(pad / 120) * 60; end = start + 240; }
  if (end - start > 1440) end = start + 1440;
  return { start, end, hours: (end - start) / 60 };
}

/** The mission TOS as an aligned pair, or null. */
export function tosOf(t0: string, t1: string): [number, number] | null {
  const a = parseTime(t0), b = parseTime(t1);
  if (a === null || b === null) return null;
  return [a, b <= a ? b + 1440 : b];
}
