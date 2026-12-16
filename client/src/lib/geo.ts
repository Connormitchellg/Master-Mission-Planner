/* Geodesy and web-mercator helpers. */
import { D2R, R2D, type LatLon } from './mgrs';

/** Page pixels per inch: a 10 x 7.5 in page is 1000 x 750 px. */
export const PXIN = 100;
export const FT = 0.3048;
export const M2FT = 3.28084;

/** True bearing a -> b, degrees. */
export function brg(a: LatLon, b: LatLon): number {
  const f1 = a[0] * D2R, f2 = b[0] * D2R, dl = (b[1] - a[1]) * D2R;
  return (Math.atan2(Math.sin(dl) * Math.cos(f2), Math.cos(f1) * Math.sin(f2) - Math.sin(f1) * Math.cos(f2) * Math.cos(dl)) * R2D + 360) % 360;
}

/** Great-circle distance in nautical miles. */
export function distNM(a: LatLon, b: LatLon): number {
  const f1 = a[0] * D2R, f2 = b[0] * D2R, df = f2 - f1, dl = (b[1] - a[1]) * D2R;
  const h = Math.sin(df / 2) ** 2 + Math.cos(f1) * Math.cos(f2) * Math.sin(dl / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.sqrt(h)) / 1852;
}

export const mppAt = (lat: number, z: number): number => 156543.03392 * Math.cos(lat * D2R) / 2 ** z;
export const zoomFor = (lat: number, mpp: number): number => Math.log2(156543.03392 * Math.cos(lat * D2R) / mpp);
/** Ground meters per page pixel at a chart scale. */
export const pageMpp = (scale: number): number => scale * 0.0254 / PXIN;

export const mercX = (lon: number, n: number): number => (lon + 180) / 360 * n;
export const mercY = (lat: number, n: number): number => {
  const s = Math.sin(lat * D2R);
  return (0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI)) * n;
};

/** Three-digit heading, 000-359. */
export const pad3 = (n: number): string => String(Math.round(((n % 360) + 360) % 360) % 360).padStart(3, '0');

/** Standard slide page, inches. */
export const SLIDE_W = 10, SLIDE_H = 7.5;
/** Frame ground size limits, meters per side. */
export const FRAME_MIN_M = 500, FRAME_MAX_M = 60000;

/** Page size (in) and chart scale for a ground frame gw x gh meters: the largest page of the same shape that fits the slide. */
export function fitSlide(gw: number, gh: number): { w: number; h: number; scale: number } {
  const a = gw / gh, wide = a >= SLIDE_W / SLIDE_H;
  const w = wide ? SLIDE_W : Math.round(SLIDE_H * a * 100) / 100, h = wide ? Math.round(SLIDE_W / a * 100) / 100 : SLIDE_H;
  return { w, h, scale: gw / (w * 0.0254) };
}
/** Smallest slide-shaped (4:3) ground area that covers gw x gh meters. */
export function coverSlide(gw: number, gh: number): [number, number] {
  const w = Math.max(gw, gh * SLIDE_W / SLIDE_H);
  return [w, w * SLIDE_H / SLIDE_W];
}
/** Ground size (m) of a frame. */
export const frameGround = (f: { scale: number; w: number; h: number }): [number, number] => [f.w * 0.0254 * f.scale, f.h * 0.0254 * f.scale];
/** Chart scale label, e.g. 1:50k. */
export const scaleText = (scale: number): string => `1:${+(scale / 1000).toFixed(scale < 20000 ? 1 : 0)}k`;
