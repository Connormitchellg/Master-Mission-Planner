/* Off-map callouts: where a ray from the page center leaves the page. */

/**
 * Point where the ray from the page center (w/2, h/2) toward (x, y) crosses the page edge.
 * Null when (x, y) is on the page.
 */
export function edgeExit(x: number, y: number, w: number, h: number): [number, number] | null {
  if (x >= 0 && x <= w && y >= 0 && y <= h) return null;
  const cx = w / 2, cy = h / 2, dx = x - cx, dy = y - cy;
  const tx = dx ? (dx > 0 ? w - cx : -cx) / dx : Infinity;
  const ty = dy ? (dy > 0 ? h - cy : -cy) / dy : Infinity;
  const t = Math.min(tx, ty);
  return [cx + dx * t, cy + dy * t];
}
