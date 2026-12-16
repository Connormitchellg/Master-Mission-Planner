/* Restricted airspace from the FAA special use airspace service (US only). */
import L from 'leaflet';
import { S, save } from '../state';
import { $, esc, flash, pathD } from '../lib/dom';
import { fc, PW, PH, P, LL, ROT } from './page';

const SUA_URL = 'https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/Special_Use_Airspace/FeatureServer/0/query';
const SUA_COL: Record<string, string> = { R: '#ff2a2a', P: '#ff2a2a', MOA: '#ff8c00', W: '#2f8bff', A: '#c040ff', NSA: '#00b3b3', D: '#ff2a2a' };
const SUA_NAME: Record<string, string> = { R: 'Restricted', P: 'Prohibited', MOA: 'MOA', W: 'Warning', A: 'Alert', NSA: 'National security' };
const suaCol = (t: string) => SUA_COL[t] || '#ffd400';

function altTxt(v: string, u: string, d: string): string {
  if (d === 'SFC' || (v === '0' && u === 'FT')) return 'SFC';
  if (d === 'UNLTD') return 'UNL';
  return u === 'FL' ? 'FL' + v : (+v).toLocaleString() + "'";
}

type SuaFeature = { properties: Record<string, string>; geometry: { type: string; coordinates: any } };

function suaFetch(bbox: number[], simplify: number): Promise<SuaFeature[]> {
  const q = new URLSearchParams({
    where: "TYPE_CODE IN ('R','P')", geometry: bbox.join(','), geometryType: 'esriGeometryEnvelope', inSR: '4326', spatialRel: 'esriSpatialRelIntersects',
    outFields: 'NAME,TYPE_CODE,UPPER_VAL,UPPER_UOM,UPPER_DESC,LOWER_VAL,LOWER_UOM,LOWER_DESC', returnGeometry: 'true', outSR: '4326', geometryPrecision: '5',
    maxAllowableOffset: String(simplify), resultRecordCount: '1000', f: 'geojson',
  });
  return fetch(SUA_URL + '?' + q).then(r => r.json()).then(j => (j.features || []).filter((f: SuaFeature) => f.geometry));
}

/* ---- planning map ---- */
export function initViewerAirspace(map: L.Map): void {
  let suaLayer: L.GeoJSON | null = null, suaT: ReturnType<typeof setTimeout> | undefined, suaSeq = 0;
  const suaView = () => {
    clearTimeout(suaT);
    if (!$('sua').checked) { if (suaLayer) { map.removeLayer(suaLayer); suaLayer = null; } $('legend').style.display = 'none'; return; }
    if (map.getZoom() < 6) { flash('Zoom in for airspace.'); return; }
    suaT = setTimeout(() => {
      const b = map.getBounds(), seq = ++suaSeq, dpp = (b.getEast() - b.getWest()) / map.getSize().x;
      suaFetch([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], dpp).then(fs => {
        if (seq !== suaSeq || !$('sua').checked) return;
        if (suaLayer) map.removeLayer(suaLayer);
        const types = new Set<string>();
        suaLayer = L.geoJSON({ type: 'FeatureCollection', features: fs } as any, {
          style: (f: any) => ({ color: suaCol(f.properties.TYPE_CODE), weight: 2, fillOpacity: .06, dashArray: f.properties.TYPE_CODE === 'MOA' ? '8 5' : undefined }),
          onEachFeature: (f: any, l) => {
            const p = f.properties;
            types.add(p.TYPE_CODE);
            l.bindPopup(`<b>${esc(p.NAME)}</b><br>${esc(SUA_NAME[p.TYPE_CODE] || p.TYPE_CODE)}<br>${altTxt(p.LOWER_VAL, p.LOWER_UOM, p.LOWER_DESC)} to ${altTxt(p.UPPER_VAL, p.UPPER_UOM, p.UPPER_DESC)}`);
            if (map.getZoom() >= 8) l.bindTooltip(esc(p.NAME), { permanent: true, direction: 'center', className: 'sua-lbl' });
          },
        }).addTo(map);
        $('legend').innerHTML = '<b>Restricted areas</b>' + [...types].map(t => `<div><i style="background:${suaCol(t)}"></i>${esc(SUA_NAME[t] || t)}</div>`).join('') + (fs.length ? '' : '<div>None in view</div>');
        $('legend').style.display = 'block';
      }).catch(() => flash('Airspace data unavailable.'));
    }, 350);
  };
  $('sua').checked = !!S.sua;
  $('sua').onchange = () => { S.sua = $('sua').checked; save(); suaView(); };
  map.on('moveend', suaView);
  if (S.sua) suaView();
}

/* ---- OAD: boundaries + name labels ---- */
let oSua: SuaFeature[] = [], oSuaKey = '';
function loadOSua(): void {
  const key = fc!.join(',') + S.frame.scale + '/' + PW + 'x' + PH + '/' + ROT.toFixed(3);
  if (key === oSuaKey) return;
  oSuaKey = key; oSua = [];
  const cs = [LL(0, 0), LL(PW, 0), LL(0, PH), LL(PW, PH)], la = cs.map(c => c[0]), lo = cs.map(c => c[1]);
  suaFetch([Math.min(...lo), Math.min(...la), Math.max(...lo), Math.max(...la)], 0.0001).then(fs => { oSua = fs; drawOSua(); }).catch(() => { oSuaKey = ''; });
}

export function drawOSua(): void {
  const g = $('osua');
  if (!S.vis.airspace || !fc) { g.innerHTML = ''; return; }
  loadOSua();
  let h = '';
  const lab: { n: string; x: number; y: number; col: string }[] = [];
  for (const f of oSua) {
    const p = f.properties, col = suaCol(p.TYPE_CODE), polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    for (const poly of polys) for (const ring of poly) {
      const pts = ring.map(([lo, la]: number[]) => P(la, lo));
      h += `<path d="${pathD(pts)}Z" fill="none" stroke="${col}" stroke-width="2.2" ${p.TYPE_CODE === 'MOA' ? 'stroke-dasharray="9 5"' : ''}/>`;
      /* label at the first boundary point that falls inside the page */
      const ins = pts.find((q: number[]) => q[0] > 40 && q[0] < PW - 120 && q[1] > 40 && q[1] < PH - 40);
      if (ins && !lab.some(l => l.n === p.NAME)) lab.push({ n: p.NAME, x: ins[0], y: ins[1], col });
    }
  }
  for (const l of lab) {
    const w = l.n.length * 6.6 + 10;
    h += `<rect x="${l.x + 4}" y="${l.y - 8}" width="${w}" height="15" fill="#fff" stroke="${l.col}" stroke-width="1.5"/><text x="${l.x + 9}" y="${l.y + 3.5}" font-family="Arial" font-weight="700" font-size="10.5">${esc(l.n)}</text>`;
  }
  g.innerHTML = h;
}
