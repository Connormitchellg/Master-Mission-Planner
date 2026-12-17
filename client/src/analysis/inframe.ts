/* What falls inside the OAD page, and which items an OAD shows. Page pixels, origin top left. */

/** Box of size bw x bh centered on (x, y) touches the page. A point has no size. */
export function inPage(x: number, y: number, w: number, h: number, bw = 0, bh = 0): boolean {
  return x + bw / 2 >= 0 && x - bw / 2 <= w && y + bh / 2 >= 0 && y - bh / 2 <= h;
}

/** Any part of a polyline is on the page. */
export function pathInPage(px: number[][], w: number, h: number): boolean {
  if (px.length === 1) return inPage(px[0][0], px[0][1], w, h);
  for (let i = 1; i < px.length; i++) {
    /* clip the segment to the page (Liang-Barsky) */
    const [ax, ay] = px[i - 1], dx = px[i][0] - ax, dy = px[i][1] - ay;
    let t0 = 0, t1 = 1, hit = true;
    for (const [p, q] of [[-dx, ax], [dx, w - ax], [-dy, ay], [dy, h - ay]]) {
      if (p === 0) { if (q < 0) hit = false; }
      else if (p < 0) t0 = Math.max(t0, q / p);
      else t1 = Math.min(t1, q / p);
    }
    if (hit && t0 <= t1) return true;
  }
  return false;
}

/** An item set by hand keeps that setting; any other item shows when it is in the frame. */
export const itemShown = (show: Record<string, boolean> | undefined, id: string, inFrame: boolean): boolean => show?.[id] ?? inFrame;
