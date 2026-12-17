/* Pictures for the parts of a slide that stay images: the base map (imagery or contours), the compass rose and raster layers. */

/** Export resolution, pixels per page pixel (page pixels are 100 per inch). */
const K = 2.5;

const desktop = (): boolean => !!(window as unknown as { planner?: unknown }).planner;

function loadImg(src: string): Promise<HTMLImageElement | null> {
  return new Promise(res => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => res(null);
    i.src = src;
  });
}

/** A map tile as a bitmap that does not taint the canvas. The desktop app fetches tiles through its own protocol. */
async function tileBitmap(src: string): Promise<ImageBitmap | null> {
  try {
    const r = await fetch(desktop() ? '/tile?u=' + encodeURIComponent(src) : src, { mode: 'cors', cache: 'force-cache' });
    if (!r.ok) return null;
    return await createImageBitmap(await r.blob());
  } catch { return null; }
}

const svgUrl = (svg: SVGSVGElement, w: number, h: number, vb?: string): string => {
  const c = svg.cloneNode(true) as SVGSVGElement;
  c.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
  c.setAttribute('width', String(w));
  c.setAttribute('height', String(h));
  if (vb) c.setAttribute('viewBox', vb);
  c.removeAttribute('style');
  c.removeAttribute('id');
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(c));
};

/** An SVG drawn at its own size times `scale`, as PNG. */
export async function elementPicture(svg: SVGSVGElement, scale: number): Promise<string | null> {
  const r = svg.getBoundingClientRect(), w = svg.width.baseVal.value || r.width, h = svg.height.baseVal.value || r.height;
  const img = await loadImg(svgUrl(svg, w * scale, h * scale));
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = Math.round(w * scale); c.height = Math.round(h * scale);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

/** A full-page SVG layer as a transparent PNG. */
export async function svgPicture(svg: SVGSVGElement, PW: number, PH: number): Promise<string | null> {
  const img = await loadImg(svgUrl(svg, PW * K, PH * K, `0 0 ${PW} ${PH}`));
  if (!img) return null;
  const c = document.createElement('canvas');
  c.width = Math.round(PW * K); c.height = Math.round(PH * K);
  c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/png');
}

/** The base map under every overlay: map tiles with the page's tone filter, or the contour drawing, turned like the page. */
export async function basePicture(PW: number, PH: number): Promise<string | null> {
  const rot = document.getElementById('orot')!, page = document.getElementById('page')!, omap = document.getElementById('omap')!;
  const cont = document.getElementById('ocont') as unknown as SVGSVGElement;
  const OW = rot.offsetWidth, OH = rot.offsetHeight;
  const ang = (() => { const m = /rotate\(([-\d.e]+)deg\)/.exec(rot.style.transform); return m ? +m[1] : 0; })();

  /* tile spots in map-container pixels, measured with the page and the map unturned */
  const tiles: { src: string; x: number; y: number; w: number; h: number }[] = [];
  const t0 = rot.style.transform, p0 = page.style.transform;
  rot.style.transform = ''; page.style.transform = '';
  try {
    const o = omap.getBoundingClientRect();
    omap.querySelectorAll<HTMLImageElement>('img.leaflet-tile').forEach(im => {
      if (!im.complete || !im.naturalWidth || !im.src) return;
      const lvl = im.closest('.leaflet-tile-container') as HTMLElement | null;
      if (lvl && getComputedStyle(lvl).display === 'none') return;
      const r = im.getBoundingClientRect();
      if (r.right < o.left || r.bottom < o.top || r.left > o.right || r.top > o.bottom) return;
      tiles.push({ src: im.src, x: r.left - o.left, y: r.top - o.top, w: r.width, h: r.height });
    });
  } finally { rot.style.transform = t0; page.style.transform = p0; }

  const contOn = getComputedStyle(cont).display !== 'none' && cont.children.length > 0;
  if (!tiles.length && !contOn) return null;

  const mc = document.createElement('canvas');
  mc.width = Math.ceil(OW * K); mc.height = Math.ceil(OH * K);
  const g = mc.getContext('2d')!;
  g.fillStyle = '#fff'; g.fillRect(0, 0, mc.width, mc.height);
  if (tiles.length) {
    const pane = omap.querySelector('.leaflet-tile-pane');
    const f = pane ? getComputedStyle(pane).filter : 'none';
    const bms = await Promise.all(tiles.map(t => tileBitmap(t.src)));
    g.save();
    if (f && f !== 'none') g.filter = f;
    tiles.forEach((t, i) => { const b = bms[i]; if (b) g.drawImage(b, t.x * K, t.y * K, t.w * K + .5, t.h * K + .5); });
    g.restore();
  }
  if (contOn) {
    const img = await loadImg(svgUrl(cont, OW * K, OH * K, `0 0 ${OW} ${OH}`));
    if (img) g.drawImage(img, 0, 0, mc.width, mc.height);
  }

  const c = document.createElement('canvas');
  c.width = Math.round(PW * K); c.height = Math.round(PH * K);
  const p = c.getContext('2d')!;
  p.fillStyle = '#fff'; p.fillRect(0, 0, c.width, c.height);
  p.translate(c.width / 2, c.height / 2);
  p.rotate(ang * Math.PI / 180);
  p.drawImage(mc, -mc.width / 2, -mc.height / 2);
  return c.toDataURL('image/jpeg', 0.9);
}
