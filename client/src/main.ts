import 'leaflet/dist/leaflet.css';
import './styles.css';
import { initState, DB, S, PTS } from './state';
import { loadDoc, isOffline } from './data/api';
import { $ } from './lib/dom';
import { initViewer, drawViewerGrid } from './map/viewer';
import { initPage } from './oad/page';
import { initBlocks } from './oad/blocks';
import { initEditors } from './oad/editors';
import { initOverlayEditor, fetchElev } from './oad/overlayEditor';
import { initVisible } from './oad/visible';
import { initElevation, fpResult } from './slides/elevation';
import { initCoverage, vsResult, VSC, vsEditor } from './slides/coverage';
import { initThreatLib } from './slides/threatLib';
import { initSlides, renderMBar, renderStart, setScope, openScope } from './slides/slides';
import { initTransfer } from './io/transfer';
import { initHM, hmEditor } from './oad/hamap';
import { initSlap } from './slides/slap';
import { initData, openData } from './datapage/datapage';
import { initDeck } from './deck/view';
import { initNav } from './nav';
import * as page from './oad/page';
import { demLoad, demAt } from './terrain/dem';
import { ipHdg } from './oad/overlays';
import { mgrsStr } from './lib/mgrs';

async function start(): Promise<void> {
  initState(await loadDoc());
  if (isOffline() && !__STANDALONE__) {
    const b = $('banner');
    b.innerHTML = '<button>&times;</button>Planner server not running.<small>Changes are stored in this browser only.</small>';
    (b.querySelector('button') as HTMLButtonElement).onclick = () => { b.style.display = 'none'; };
    b.style.display = 'block';
  }
  initViewer();
  initPage();
  initEditors();
  initBlocks();
  initOverlayEditor();
  initVisible();
  initSlides();
  initElevation();
  initCoverage();
  initThreatLib(() => { vsEditor(); hmEditor(); });
  initHM();
  initSlap();
  initTransfer();
  initData();
  initDeck();
  initNav();
  renderMBar();
  renderStart();
  for (const p of PTS()) if (p.elev == null || p.elev === '…') fetchElev(p);
  drawViewerGrid();
  /* test hook */
  (window as any).__oad = {
    vsResult, demLoad, openData, demAt, fpResult, setScope, openScope, ipHdg, mgrsStr, VSC,
    P: page.P, LL: page.LL, showOAD: page.showOAD,
    get PW() { return page.PW; }, get PH() { return page.PH; }, get PS() { return page.PS; }, get omap() { return page.omap; },
    get S() { return S; }, get DB() { return DB; },
  };
}

void start();
