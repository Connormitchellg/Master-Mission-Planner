/* UTM / MGRS conversion on the WGS 84 ellipsoid. */

export type LatLon = [number, number];

export const D2R = Math.PI / 180;
export const R2D = 180 / Math.PI;
const A = 6378137;
const F = 1 / 298.257223563;
const K0 = 0.9996;
const E2 = F * (2 - F);
const EP2 = E2 / (1 - E2);

export interface Utm { E: number; N: number; zone: number; south: boolean }
export interface Mgrs { gzd: string; sq: string; e: string; n: string }

export const zoneOf = (lon: number): number => Math.floor((((lon + 180) % 360 + 360) % 360) / 6) + 1;

export function ll2utm(lat: number, lon: number, zone?: number): Utm {
  zone = zone || zoneOf(lon);
  const l0 = ((zone - 1) * 6 - 180 + 3) * D2R, p = lat * D2R, l = lon * D2R, s = Math.sin(p), c = Math.cos(p), t = Math.tan(p);
  const N = A / Math.sqrt(1 - E2 * s * s), T = t * t, C = EP2 * c * c, Aa = c * (l - l0);
  const M = A * ((1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256) * p - (3 * E2 / 8 + 3 * E2 * E2 / 32 + 45 * E2 ** 3 / 1024) * Math.sin(2 * p)
    + (15 * E2 * E2 / 256 + 45 * E2 ** 3 / 1024) * Math.sin(4 * p) - (35 * E2 ** 3 / 3072) * Math.sin(6 * p));
  const E = K0 * N * (Aa + (1 - T + C) * Aa ** 3 / 6 + (5 - 18 * T + T * T + 72 * C - 58 * EP2) * Aa ** 5 / 120) + 500000;
  let Nn = K0 * (M + N * t * (Aa * Aa / 2 + (5 - T + 9 * C + 4 * C * C) * Aa ** 4 / 24 + (61 - 58 * T + T * T + 600 * C - 330 * EP2) * Aa ** 6 / 720));
  if (lat < 0) Nn += 1e7;
  return { E, N: Nn, zone, south: lat < 0 };
}

export function utm2ll(E: number, N: number, zone: number, south: boolean): LatLon {
  const x = E - 500000, y = south ? N - 1e7 : N, M = y / K0, mu = M / (A * (1 - E2 / 4 - 3 * E2 * E2 / 64 - 5 * E2 ** 3 / 256));
  const e1 = (1 - Math.sqrt(1 - E2)) / (1 + Math.sqrt(1 - E2));
  const p1 = mu + (3 * e1 / 2 - 27 * e1 ** 3 / 32) * Math.sin(2 * mu) + (21 * e1 * e1 / 16 - 55 * e1 ** 4 / 32) * Math.sin(4 * mu)
    + (151 * e1 ** 3 / 96) * Math.sin(6 * mu) + (1097 * e1 ** 4 / 512) * Math.sin(8 * mu);
  const s = Math.sin(p1), c = Math.cos(p1), t = Math.tan(p1), N1 = A / Math.sqrt(1 - E2 * s * s), T1 = t * t, C1 = EP2 * c * c;
  const R1 = A * (1 - E2) / Math.pow(1 - E2 * s * s, 1.5), D = x / (N1 * K0);
  const lat = p1 - (N1 * t / R1) * (D * D / 2 - (5 + 3 * T1 + 10 * C1 - 4 * C1 * C1 - 9 * EP2) * D ** 4 / 24
    + (61 + 90 * T1 + 298 * C1 + 45 * T1 * T1 - 252 * EP2 - 3 * C1 * C1) * D ** 6 / 720);
  const lon = ((zone - 1) * 6 - 180 + 3) * D2R + (D - (1 + 2 * T1 + C1) * D ** 3 / 6 + (5 - 2 * C1 + 28 * T1 - 3 * C1 * C1 + 8 * EP2 + 24 * T1 * T1) * D ** 5 / 120) / c;
  return [lat * R2D, lon * R2D];
}

const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
const COLS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
const ROWS = 'ABCDEFGHJKLMNPQRSTUV';
const band = (lat: number): string => BANDS[Math.max(0, Math.min(19, Math.floor((lat + 80) / 8)))];

function sq100(E: number, N: number, zone: number): string {
  const c = COLS[(zone - 1) % 3][Math.floor(E / 1e5) - 1] || '?';
  const r = ROWS[(Math.floor(N / 1e5) + (zone % 2 === 0 ? 5 : 0)) % 20];
  return c + r;
}

/** MGRS parts; digits is the total numeric digits (4, 6, 8 or 10). */
export function mgrs(lat: number, lon: number, digits: number): Mgrs {
  const u = ll2utm(lat, lon), h = digits / 2, d = 10 ** (5 - h);
  const e = String(Math.floor((u.E % 1e5) / d)).padStart(h, '0'), n = String(Math.floor((u.N % 1e5) / d)).padStart(h, '0');
  return { gzd: u.zone + band(lat), sq: sq100(u.E, u.N, u.zone), e, n };
}

export const mgrsStr = (lat: number, lon: number, dg: number): string => {
  const m = mgrs(lat, lon, dg);
  return `${m.gzd} ${m.sq} ${m.e} ${m.n}`;
};

/** Full MGRS ("11SPS8900070000") or "lat, lon". Returns the center of the MGRS cell. */
export function parseLoc(s: string): LatLon | null {
  s = s.trim().toUpperCase();
  const ll = s.match(/^(-?\d+(?:\.\d+)?)\s*[, ]\s*(-?\d+(?:\.\d+)?)$/);
  if (ll) { const a = +ll[1], b = +ll[2]; if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return [a, b]; }
  const m = s.replace(/\s+/g, '').match(/^(\d{1,2})([C-HJ-NP-X])([A-HJ-NP-Z])([A-HJ-NP-V])(\d*)$/);
  if (!m || m[5].length % 2) return null;
  const zone = +m[1], bi = BANDS.indexOf(m[2]), h = m[5].length / 2;
  const ci = COLS[(zone - 1) % 3].indexOf(m[3]);
  if (ci < 0) return null;
  const ri = (ROWS.indexOf(m[4]) - (zone % 2 === 0 ? 5 : 0) + 20) % 20;
  const e = h ? +m[5].slice(0, h) * 10 ** (5 - h) : 0, n = h ? +m[5].slice(h) * 10 ** (5 - h) : 0, half = h ? 10 ** (5 - h) / 2 : 0;
  const E = (ci + 1) * 1e5 + e + half, blat = -80 + 8 * bi, south = blat < 0;
  const minN = ll2utm(blat, (zone - 1) * 6 - 180 + 3, zone).N;
  let N = ri * 1e5 + n + half;
  while (N < minN - 1e5) N += 2e6;
  return utm2ll(E, N, zone, south);
}

/** A grid without zone/band uses the reference point's zone ("PS 8919 7090" or "8919 7090"). */
export function parseLocNear(s: string, ref: LatLon): LatLon | null {
  const r = parseLoc(s);
  if (r) return r;
  const g = mgrs(ref[0], ref[1], 2), t = s.trim().toUpperCase().replace(/\s+/g, '');
  if (/^[A-HJ-NP-Z][A-HJ-NP-V]\d+$/.test(t)) return parseLoc(g.gzd + t);
  if (/^\d+$/.test(t)) return parseLoc(g.gzd + g.sq + t);
  return null;
}

/** "PS 8919 7090" style grid (square + digits) at 8 digits. */
export const gridOf = (lat: number, lon: number): string => {
  const m = mgrs(lat, lon, 8);
  return `${m.sq} ${m.e} ${m.n}`;
};
