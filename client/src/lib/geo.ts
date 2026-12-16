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
