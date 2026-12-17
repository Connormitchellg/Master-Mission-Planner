import { describe, expect, it } from 'vitest';
import { dayEvents, hhmm, durHHMM, instant, position, moonPhase, parseHHMM, parseOff, offText, zoneOffset, dmText, sunLux, moonLux } from '../client/src/analysis/astro';

/* Reference values are JMPS SLAP outputs. */
const EL_CENTRO = { lat: 32 + 49.8 / 60, lon: -(115 + 40.2 / 60), off: -480 };
const SAN_CLEMENTE = { lat: 32 + 50.424 / 60, lon: -(118 + 25.164 / 60), off: -420 };
const MT_BARROW = { lat: 33 + 9.624 / 60, lon: -(114 + 58.283 / 60), off: -420 };

const ev = (s: typeof EL_CENTRO, d: string) => { const e = dayEvents(s, d); return Object.fromEntries(Object.entries(e).map(([k, v]) => [k, k.endsWith('Alt') || k === 'daylight' ? v : hhmm(v as number | null)])); };

describe('daily events match JMPS to the minute', () => {
  it('El Centro, 29 Dec 2022', () => {
    const e = ev(EL_CENTRO, '2022-12-29');
    expect([e.bmnt, e.sunrise, e.sunset, e.eent, e.moonrise, e.moonset]).toEqual(['0546', '0644', '1645', '1743', '1136', '----']);
  });
  it('San Clemente, 28 Oct 2022', () => {
    const e = ev(SAN_CLEMENTE, '2022-10-28');
    expect([e.bmnt, e.sunrise, e.moonrise, e.sunset, e.eent, e.moonset]).toEqual(['0614', '0708', '1048', '1806', '1901', '2041']);
  });
  it('Mt Barrow, 4 Apr 2024 (site summary table)', () => {
    const e = ev(MT_BARROW, '2024-04-04');
    expect([e.sunrise, e.sunset, e.bmct, e.eect, e.bmnt, e.eent, e.sunTransit, e.moonrise, e.moonset, e.moonTransit])
      .toEqual(['0623', '1903', '0558', '1928', '0528', '1957', '1243', '0402', '1436', '0915']);
    expect((e.sunTransitAlt as number).toFixed(1)).toBe('63.0');
    expect(durHHMM(e.daylight as number)).toBe('1240');
  });
});

describe('positions and illuminance', () => {
  it('sun angles and lux, El Centro', () => {
    const p = position('Sun', EL_CENTRO, instant('2022-12-29', 12, EL_CENTRO.off));
    expect(p.alt).toBeCloseTo(33.9, 0);
    expect(Math.abs(p.az - 183.9)).toBeLessThan(0.5);
    expect(Math.abs(p.lux / 54950.237 - 1)).toBeLessThan(0.05);
    expect(p.rising).toBe(false);
    const q = position('Sun', EL_CENTRO, instant('2022-12-29', 16, EL_CENTRO.off));
    expect(Math.abs(q.lux / 7810.199 - 1)).toBeLessThan(0.06);
    expect(position('Sun', EL_CENTRO, instant('2022-12-29', 10, EL_CENTRO.off)).rising).toBe(true);
  });
  it('moon angles and lux, San Clemente', () => {
    const p = position('Moon', SAN_CLEMENTE, instant('2022-10-28', 16.75, SAN_CLEMENTE.off));
    expect(p.alt.toFixed(1)).toBe('28.3');
    expect(p.az.toFixed(1)).toBe('194.6');
    expect(p.lux.toFixed(3)).toBe('0.001');
  });
  it('moon below the horizon has no illuminance', () => {
    const p = position('Moon', MT_BARROW, instant('2024-04-04', 21, MT_BARROW.off));
    expect(Math.round(p.alt)).toBe(-71);
    expect(p.lux).toBe(0);
  });
  it('model end points', () => {
    expect(sunLux(90)).toBeGreaterThan(125000);
    expect(sunLux(-20)).toBe(0);
    expect(moonLux(90, 0)).toBeGreaterThan(0.25);
    expect(moonLux(-1, 0)).toBe(0);
  });
  it('phase names', () => {
    expect(moonPhase(instant('2024-04-04', 17, -420)).name).toBe('Last Crescent');
    expect(moonPhase(instant('2022-03-21', 18, -420)).name).toBe('Last Gibbous');
    expect(moonPhase(instant('2022-06-21', 1, -420)).name).toBe('Last Quarter');
  });
});

describe('edge cases and formats', () => {
  it('polar day has no sunrise, sunset or twilight', () => {
    const e = dayEvents({ lat: 78.2, lon: 15.6, off: 120 }, '2027-06-21');
    expect([e.sunrise, e.sunset, e.eent]).toEqual([null, null, null]);
    expect(e.daylight).toBe(24);
  });
  it('polar night has no daylight', () => {
    expect(dayEvents({ lat: 78.2, lon: 15.6, off: 60 }, '2027-12-21').daylight).toBe(0);
  });
  it('parses times and offsets', () => {
    expect(parseHHMM('2030')).toBeCloseTo(20.5);
    expect(parseHHMM('7:15')).toBeCloseTo(7.25);
    expect(parseHHMM('2560')).toBeNull();
    expect(parseOff('-0700')).toBe(-420);
    expect(parseOff('+9')).toBe(540);
    expect(parseOff('x')).toBeNull();
    expect(offText(-420)).toBe('-0700');
    expect(offText(570)).toBe('+0930');
    expect(hhmm(23.999)).toBe('0000');
    expect(hhmm(25.5)).toBe('0130');
  });
  it('time zone with daylight saving', () => {
    expect(zoneOffset(32.8, -115.6, new Date(Date.UTC(2026, 0, 15)))).toBe(-480);
    expect(zoneOffset(32.8, -115.6, new Date(Date.UTC(2026, 6, 15)))).toBe(-420);
    expect(zoneOffset(26.5, 127.9, new Date(Date.UTC(2026, 6, 15)))).toBe(540);
  });
  it('JMPS lat/long text', () => {
    expect(dmText(33.1604, true)).toBe('N 33 09.6240');
    expect(dmText(-114.971383, false)).toBe('W 114 58.2830');
  });
});
