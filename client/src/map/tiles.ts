/* Base map tile sources. */
import L from 'leaflet';
import { S } from '../state';
import { $, flash } from '../lib/dom';

export const TILES: Record<string, [string, L.TileLayerOptions]> = {
  img: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: 'Imagery &copy; Esri, Maxar, Earthstar Geographics' }],
  topo: ['https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', { maxZoom: 19, maxNativeZoom: 17, subdomains: 'abc', attribution: '&copy; OpenStreetMap contributors, SRTM | OpenTopoMap (CC-BY-SA)' }],
  clarity: ['https://clarity.maptiles.arcgis.com/arcgis/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { maxZoom: 20, maxNativeZoom: 19, attribution: 'Imagery &copy; Esri World Imagery Clarity' }],
  google: ['', { maxZoom: 21, maxNativeZoom: 21, attribution: 'Imagery &copy; Google' }],
  topo2: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/{z}/{y}/{x}', { maxZoom: 19, maxNativeZoom: 18, attribution: 'Topo &copy; Esri' }],
};

let topoKey = 'topo', topoErr = 0, imgErr = 0, imgOk = 0;

export function banner(): void {
  const b = $('banner');
  b.innerHTML = '<button>&times;</button>Map imagery is blocked.<small>Internet connection required.</small>';
  (b.querySelector('button') as HTMLButtonElement).onclick = () => { b.style.display = 'none'; };
  b.style.display = 'block';
}

/* Google Map Tiles API: one session per page; tiles need key + session. */
let gSess: Promise<string> | null = null;
export const resetGoogleSession = (): void => { gSess = null; };
function googleSession(): Promise<string> {
  if (!S.gkey) return Promise.reject(new Error('no key'));
  if (gSess) return gSess;
  gSess = fetch('https://tile.googleapis.com/v1/createSession?key=' + encodeURIComponent(S.gkey), {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ mapType: 'satellite', language: 'en-US', region: 'US' }),
  })
    .then(r => r.json()).then(j => { if (!j.session) throw new Error((j.error && j.error.message) || 'no session'); return j.session as string; })
    .catch(e => { gSess = null; throw e; });
  return gSess;
}

export function mkTiles(k: string, onFail?: () => void, opts?: L.TileLayerOptions | null): L.TileLayer {
  if (k === 'topo') k = topoKey;
  const l = L.tileLayer(k === 'google' ? '' : TILES[k][0], Object.assign({}, TILES[k][1], opts || {}));
  if (k === 'google') {
    googleSession()
      .then(sess => l.setUrl(`https://tile.googleapis.com/v1/2dtiles/{z}/{x}/{y}?session=${sess}&key=${encodeURIComponent(S.gkey)}`))
      .catch(e => { flash('Google imagery failed: ' + e.message); });
    return l;
  }
  if (k === 'topo') l.on('tileerror', () => { if (++topoErr === 6) { topoKey = 'topo2'; onFail && onFail(); } });
  else {
    l.on('tileload', () => imgOk++);
    l.on('tileerror', () => { if (++imgErr === 8 && !imgOk) banner(); });
  }
  return l;
}
