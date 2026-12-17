/* Sun and moon positions, daily events and natural illuminance for the SLAP slide.
   Positions and events: astronomy-engine (topocentric, standard refraction).
   Illuminance: Janiczek & DeYoung, USNO Circular 171 (1987), the model JMPS output follows. */
import * as A from 'astronomy-engine';
import tzlookup from '@photostructure/tz-lookup';

export type Body = 'Sun' | 'Moon';

/** Observer: latitude, longitude, offset from UTC in minutes (local = UTC + off). */
export interface Site { lat: number; lon: number; off: number }

/** Cloud classes: name and the divisor applied to the clear-sky value. */
export const CLOUDS: [string, number][] = [['Clear to Sct', 1], ['Partly Cloudy', 2], ['Mostly Cloudy', 3], ['Dark Overcast', 10]];
/** Lunar illuminance threshold, lux. */
export const LUNAR_THRESHOLD = 0.0022;

type Seg = [number, [number, number, number, number]];
const SUN: Seg[] = [
  [20, [3.74, 3.97, -4.07, 1.47]], [5, [3.05, 13.28, -45.98, 64.33]], [-0.8, [2.88, 22.26, -207.64, 1034.30]],
  [-5, [2.88, 21.81, -258.11, -858.36]], [-12, [2.70, 12.17, -431.69, -1899.83]], [-18, [13.84, 262.72, 1447.42, 2797.93]],
];
const MOON: Seg[] = [[20, [-1.95, 4.06, -4.24, 1.56]], [5, [-2.58, 12.58, -42.58, 59.06]], [-0.8, [-2.79, 24.27, -252.95, 1321.29]]];

function poly(t: Seg[], h: number): number | null {
  for (const [lo, c] of t) if (h >= lo) { const x = h / 90; return c[0] + c[1] * x + c[2] * x * x + c[3] * x * x * x; }
  return null;
}

/** Clear-sky solar illuminance, lux, for a true altitude in degrees. */
export function sunLux(alt: number): number { const l = poly(SUN, Math.min(alt, 90)); return l === null ? 0 : 10 ** l; }

/** Clear-sky lunar illuminance, lux: altitude, phase angle (0 = full) and horizontal parallax, degrees. */
export function moonLux(alt: number, phaseAngle: number, hp = 0.951): number {
  const l = poly(MOON, Math.min(alt, 90));
  if (l === null) return 0;
  return 10 ** (l - 8.68e-3 * phaseAngle - 2.2e-9 * phaseAngle ** 4 + 2 * Math.log10(hp / 0.951));
}

const obsOf = (s: Site) => new A.Observer(s.lat, s.lon, 0);

/** UTC instant of local hour h (may exceed 24 or be negative) on a calendar date 'YYYY-MM-DD'. */
export function instant(date: string, h: number, off: number): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d) + (h * 60 - off) * 60000);
}

export interface Pos { alt: number; az: number; lux: number; rising: boolean }

/** Apparent altitude, azimuth (true), clear-sky illuminance and direction of travel. */
export function position(body: Body, site: Site, t: Date): Pos {
  const o = obsOf(site);
  const B = body === 'Sun' ? A.Body.Sun : A.Body.Moon;
  const at = (d: Date) => { const eq = A.Equator(B, d, o, true, true); return { eq, hz: A.Horizon(d, o, eq.ra, eq.dec, 'normal') }; };
  const { eq, hz } = at(t), next = at(new Date(t.getTime() + 60000)).hz;
  let lux: number;
  if (body === 'Sun') lux = sunLux(hz.altitude);
  else {
    const hp = Math.asin(6378.14 / (eq.dist * 149597870.7)) * 180 / Math.PI;
    lux = moonLux(hz.altitude, A.Illumination(A.Body.Moon, t).phase_angle, hp);
  }
  return { alt: hz.altitude, az: hz.azimuth, lux, rising: next.altitude > hz.altitude };
}

const PHASES = ['New', 'First Crescent', 'First Quarter', 'First Gibbous', 'Full', 'Last Gibbous', 'Last Quarter', 'Last Crescent'];
/** Percent illuminated and phase name at an instant. */
export function moonPhase(t: Date): { pct: number; name: string } {
  const pct = Math.round(A.Illumination(A.Body.Moon, t).phase_fraction * 100);
  return { pct, name: PHASES[Math.round(A.MoonPhase(t) / 45) % 8] };
}

/** Local hours after midnight of the date, or null. */
export type Hr = number | null;
export interface DayEvents {
  bmnt: Hr; bmct: Hr; sunrise: Hr; sunset: Hr; eect: Hr; eent: Hr;
  sunTransit: Hr; sunTransitAlt: number | null; daylight: number;
  moonrise: Hr; moonset: Hr; moonTransit: Hr; moonTransitAlt: number | null;
}

/** Events within the local calendar day. */
export function dayEvents(site: Site, date: string): DayEvents {
  const o = obsOf(site), t0 = instant(date, 0, site.off), ms = t0.getTime();
  const hr = (t: A.AstroTime | null): Hr => { if (!t) return null; const h = (t.date.getTime() - ms) / 3600e3; return h >= 0 && h < 24 ? h : null; };
  const rs = (b: A.Body, dir: 1 | -1) => hr(A.SearchRiseSet(b, o, dir, t0, 1));
  const alt = (dir: 1 | -1, a: number) => hr(A.SearchAltitude(A.Body.Sun, o, dir, t0, 1, a));
  const tr = (b: A.Body) => { const e = A.SearchHourAngle(b, o, 0, t0); const h = hr(e.time); return { h, a: h === null ? null : e.hor.altitude }; };
  const sunrise = rs(A.Body.Sun, 1), sunset = rs(A.Body.Sun, -1), st = tr(A.Body.Sun), mt = tr(A.Body.Moon);
  let daylight: number;
  if (sunrise !== null && sunset !== null) daylight = sunset > sunrise ? sunset - sunrise : 24 - (sunrise - sunset);
  else daylight = position('Sun', site, instant(date, 12, site.off)).alt > 0 ? 24 : 0;
  return {
    bmnt: alt(1, -12), bmct: alt(1, -6), sunrise, sunset, eect: alt(-1, -6), eent: alt(-1, -12),
    sunTransit: st.h, sunTransitAlt: st.a, daylight,
    moonrise: rs(A.Body.Moon, 1), moonset: rs(A.Body.Moon, -1), moonTransit: mt.h, moonTransitAlt: mt.a,
  };
}

/** HHMM of local hours, rounded to the nearest minute; '----' for none. */
export function hhmm(h: Hr): string {
  if (h === null || !isFinite(h)) return '----';
  const m = ((Math.round(h * 60) % 1440) + 1440) % 1440;
  return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0');
}

/** Duration in hours as HHMM. */
export const durHHMM = (h: number): string => { const m = Math.round(h * 60); return String(Math.floor(m / 60)).padStart(2, '0') + String(m % 60).padStart(2, '0'); };

/** Parses HHMM (or HH:MM) to hours; null if invalid. */
export function parseHHMM(s: string | undefined | null): number | null {
  const m = /^\s*(\d{1,2}):?(\d{2})\s*$/.exec(s || '');
  if (!m) return null;
  const h = +m[1], mi = +m[2];
  return h > 24 || mi > 59 || (h === 24 && mi > 0) ? null : h + mi / 60;
}

/** UTC offset text, e.g. -0700. */
export const offText = (off: number): string => (off < 0 ? '-' : '+') + hhmm(Math.abs(off) / 60);

/** Parses an offset like -0700, +9, -7:00 to minutes; null if invalid. */
export function parseOff(s: string | undefined | null): number | null {
  const m = /^\s*([+-]?)(\d{1,2})(?::?(\d{2}))?\s*$/.exec(s || '');
  if (!m) return null;
  const v = +m[2] * 60 + (m[3] ? +m[3] : 0);
  return v > 14 * 60 ? null : (m[1] === '-' ? -v : v);
}

/** Civil time-zone offset in minutes at a place and instant (time zone from lat/lon, daylight saving applied). */
export function zoneOffset(lat: number, lon: number, t: Date): number {
  const tz = tzlookup(lat, lon);
  const p = new Intl.DateTimeFormat('en-US', { timeZone: tz, timeZoneName: 'longOffset' }).formatToParts(t).find(x => x.type === 'timeZoneName');
  const m = /GMT([+-])(\d{2}):(\d{2})/.exec(p ? p.value : '');
  return m ? (m[1] === '-' ? -1 : 1) * (+m[2] * 60 + +m[3]) : 0;
}

/** Latitude or longitude as JMPS shows it: N 32 49.8000 */
export function dmText(v: number, lat: boolean): string {
  const a = Math.abs(v);
  let d = Math.floor(a), m = Math.round((a - d) * 60 * 1e4) / 1e4;
  if (m >= 60) { d += 1; m = 0; }
  return `${v >= 0 ? (lat ? 'N' : 'E') : (lat ? 'S' : 'W')} ${d} ${m.toFixed(4).padStart(7, '0')}`;
}
