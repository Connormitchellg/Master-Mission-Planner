import { describe, expect, it } from 'vitest';
import { parseWindows, parseWindow, fmtWindow, flowAxis, alignWindows, tosOf } from '../client/src/analysis/flow';
import { flowAssets, flowPages, alertText, ownFlight, FLOW_COLORS } from '../client/src/deck/flow';
import { entryPages, type Ctx } from '../client/src/deck/templates';
import { LISTS, setCell, getCell } from '../client/src/data/brief';
import type { Scope } from '../client/src/data/types';

describe('flow windows', () => {
  it('parses windows and labels, past midnight too', () => {
    expect(parseWindow('2100-2200 CAS')).toEqual({ s: 1260, e: 1320, label: 'CAS' });
    expect(parseWindow('2330 - 0030 TAC(A)')).toEqual({ s: 1410, e: 1470, label: 'TAC(A)' });
    expect(parseWindow('1800Z-2300Z')!.label).toBe('');
    expect(parseWindow('CAS')).toBeNull();
    expect(parseWindow('2500-2600')).toBeNull();
    const p = parseWindows('1900-2030 TAC(A)\n2030-2100 BULL\n\nfoo');
    expect(p.wins).toHaveLength(2); expect(p.bad).toEqual(['foo']);
    expect(fmtWindow(parseWindow('900-1000 cas')!)).toBe('0900-1000 cas');
  });
  it('puts early morning times on the next day and builds a whole-hour axis', () => {
    const w = alignWindows(parseWindows('2200-2300\n0030-0100').wins, 1260);
    expect(w[1].s).toBe(1440 + 30);
    const ax = flowAxis(w, tosOf('2100', '2200'));
    expect(ax.start).toBe(1260); expect(ax.end).toBe(1500); expect(ax.hours).toBe(4);
    expect(flowAxis([], null).hours).toBe(8);
  });
  it('normalizes windows typed on the Data page and refuses bad lines', () => {
    const r: any = { id: 'a' }, c = LISTS.assets.cols.find(x => x.id === 'tos')!;
    expect(setCell(LISTS.assets, r, c, '2100 - 2200 cas\n2200-2300', null).ok).toBe(true);
    expect(r.tos).toBe('2100-2200 cas\n2200-2300');
    expect(setCell(LISTS.assets, r, c, 'whenever', null).ok).toBe(false);
    expect(getCell(LISTS.assets, { id: 'b' } as any, LISTS.assets.cols.find(x => x.id === 'cat')!)).toBe('Tasked');
  });
});

const REF = [
  { id: 'v', cs: 'VIPER 21', num: '2', type: 'H-1', role: 'CAS', ord: 'ORD TBD IN PLANNING', status: 'Actual', tos: '2100-2200 CAS' },
  { id: 's', cs: 'SCARFACE 74', num: '1', type: 'H-1', role: 'TAC(A)', ord: 'APKWS', tos: '1900-2030 TAC(A)\n2030-2100 BULL\n2100-2230 TAC(A)' },
  { id: 'b', cs: 'BOAR 55', num: '2', type: 'A-10', role: 'CAS', tos: '2100-2145 CAS\n2145-2230 TANK\n2230-2300 AR' },
  { id: 'r', cat: 'Contingency', cs: 'RAIDER 55', num: '1', type: 'KC-130', role: 'TANK', tos: '2115-2245' },
  { id: 'h', cat: 'Contingency', cs: 'HAWG 41', num: '2', type: 'A-10', role: 'CAS', alert: '30', loc: 'AB Centro', tos: '1800-2330' },
];

describe('flow slide', () => {
  it('styles bars by status, tanker role and alert', () => {
    const a = flowAssets(REF as any, 1260);
    expect(a[0].label).toEqual(['VIPER 21', '2 x H-1 (CAS)', 'ORD TBD IN PLANNING']);
    expect(a[0].bars[0].color).toBe(FLOW_COLORS.actual);
    expect(a[1].bars.map(b => b.label)).toEqual(['TAC(A)', 'BULL', 'TAC(A)']);
    expect(a[2].bars[1].color).toBe(FLOW_COLORS.tank);
    expect(a[3].bars[0]).toMatchObject({ label: 'TANK', color: FLOW_COLORS.tank });
    expect(a[4].bars[0]).toMatchObject({ dash: true, label: 'ALERT 30 at AB CENTRO' });
    expect(alertText({ id: 'x', alert: 'Alert 15' } as any)).toBe('ALERT 15');
  });
  it('lays tasked rows, a blank row, then contingency rows, with the TOS shaded', () => {
    const pg = flowPages([], flowAssets(REF as any, 1260), tosOf('2100', '2200'));
    expect(pg).toHaveLength(1);
    const boxes = pg[0].filter((n: any) => n.k === 'box' && n.text) as any[];
    const y = (t: string) => boxes.find(b => b.name === t).y;
    expect(y('VIPER 21')).toBeLessThan(y('BOAR 55'));
    const gap = y('RAIDER 55') - y('BOAR 55'), rh = y('BOAR 55') - y('SCARFACE 74');
    expect(gap).toBeCloseTo(2 * rh);
    expect(pg[0].some((n: any) => n.name === 'TOS')).toBe(true);
    const hours = boxes.filter(b => b.name === 'Hour label').map(b => b.text.paras[0].runs[0].text);
    expect(hours[0]).toBe('1800'); expect(hours[hours.length - 1]).toBe('0000');
  });
  it('fills the deck air flow slide from the air assets and the TOS', () => {
    const sc = { id: 'm', points: [], lines: [], rows: { assets: REF }, brief: { tos0: '2100', tos1: '2200', date: '2024-04-04' }, comm: [], stack: [] } as unknown as Scope;
    const c: Ctx = { sc, mission: 'M', master: 'R', slides: [], caps: new Map() };
    const s = JSON.stringify(entryPages(c, { id: 'x', t: 'airflow' }));
    expect(s).toContain('AIR FLOWS – 4 APR 2024'); expect(s).toContain('HAWG 41'); expect(s).toContain('ALERT 30 at AB CENTRO');
    const ef = JSON.stringify(entryPages({ ...c, sc: { ...sc, rows: { assets: REF, efst: [{ id: 'e', name: 'SAM', task: 'Destroy', ord: 'JAGM / HF' }] } } as any }, { id: 'x', t: 'efst' }));
    expect(ef).toContain('EFST 1 – SAM'); expect(ef).toContain('JAGM / HF'); expect(ef).toContain('SCARFACE 74'); expect(ef).not.toContain('RAIDER 55');
  });
  it('carries many assets onto more pages', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: 'a' + i, cs: 'CS ' + i, tos: '2000-2100' }));
    expect(flowPages([], flowAssets(many as any, null), null).length).toBeGreaterThan(1);
  });
});

describe('briefing flight on the flow', () => {
  it('builds its row from the call sign, aircraft and TOS', () => {
    const ac = [{ id: '1', type: 'AH-1Z', load: '4x JAGM' }, { id: '2', type: 'AH-1Z', load: '4x JAGM' }];
    const r = ownFlight({ flight: 'Viper 21', tos0: '2100', tos1: '2200' }, ac, []);
    expect(r).toMatchObject({ cs: 'Viper 21', num: '2', type: 'AH-1Z', role: 'CAS', ord: '4x JAGM each', status: 'Actual', tos: '2100-2200 CAS' });
    expect(ownFlight({ flight: 'VIPER 21' }, ac, [{ id: 'a', cs: 'viper 21' }])).toBeNull();
    expect(ownFlight({}, [], [])).toBeNull();
    const sc = { id: 'm', points: [], lines: [], rows: { aircraft: ac, assets: REF.slice(1) }, brief: { flight: 'VIPER 21', frole: 'CAS', tos0: '2100', tos1: '2200' } } as unknown as Scope;
    const pg = entryPages({ sc, mission: 'M', master: 'R', slides: [], caps: new Map() }, { id: 'x', t: 'airflow' });
    const s = JSON.stringify(pg);
    expect(s).toContain('2 x AH-1Z (CAS)'); expect(s).toContain(FLOW_COLORS.actual);
  });
});
