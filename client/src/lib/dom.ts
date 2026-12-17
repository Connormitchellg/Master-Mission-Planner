/* Small DOM helpers shared by every view. */

export const $ = <T extends HTMLElement = HTMLElement & HTMLInputElement>(id: string): T => document.getElementById(id) as T;

export const esc = (s: unknown): string =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] as string));

let flashT: ReturnType<typeof setTimeout> | undefined;
export function flash(t: string): void {
  const m = $('msg');
  m.textContent = t;
  m.style.display = 'block';
  clearTimeout(flashT);
  flashT = setTimeout(() => { m.style.display = 'none'; }, 4000);
}

export const uid = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

/** Deep copy of plain JSON data. */
export const dc = <T>(o: T): T => (o == null ? o : JSON.parse(JSON.stringify(o)));

let measure: CanvasRenderingContext2D | null = null;
/** Rendered text width for a CSS font string. */
export function tw(t: string, font: string): number {
  if (!measure) measure = document.createElement('canvas').getContext('2d');
  measure!.font = font;
  return measure!.measureText(t).width;
}

export const pathD = (pts: number[][]): string => 'M' + pts.map(p => p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join('L');

export function show(v: string): void {
  document.querySelectorAll('.view').forEach(x => x.classList.remove('act'));
  $(v).classList.add('act');
  document.dispatchEvent(new CustomEvent('mmp:view', { detail: v }));
}

const busyKeys = new Set<string>();
/** Shows the OAD loading spinner while any keyed job is running. */
export function busy(key: string, on: boolean): void {
  if (on) busyKeys.add(key); else busyKeys.delete(key);
  document.getElementById('obusy')?.classList.toggle('on', busyKeys.size > 0);
}
