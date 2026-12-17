/* The mission's brief deck: template entries in order, starting from the standard deck. */
import { S, STD, curM, isStd, save } from '../state';
import type { DeckEntry, Scope, Slide } from '../data/types';
import type { PageCapture } from '../export/ir';
import { uid } from '../lib/dom';
import { BASE_DECK, entryPages, type Ctx, type Page } from './templates';

/** Last capture of each product slide, by slide id. */
export const CAPS = new Map<string, PageCapture>();

export function ensureDeck(): DeckEntry[] {
  if (!Array.isArray(S.deck)) { S.deck = baseDeck(); save(); }
  return S.deck as DeckEntry[];
}

export const baseDeck = (): DeckEntry[] => BASE_DECK.map(t => ({ id: uid(), t }));

export function deckCtx(caps: Map<string, PageCapture> = CAPS): Ctx {
  return {
    sc: S as unknown as Scope, slides: (S.slides || []) as Slide[], caps,
    mission: (isStd() ? STD().name : curM().name) || '', master: STD().name || '',
  };
}

export interface DeckPage { entry: DeckEntry; n: number; page: Page }

/** Every page of the deck in order. */
export function deckPages(c: Ctx = deckCtx()): DeckPage[] {
  const out: DeckPage[] = [];
  for (const e of ensureDeck()) entryPages(c, e).forEach((page, n) => out.push({ entry: e, n, page }));
  return out;
}

/** Product slides the deck shows. */
export function productSlides(): Slide[] {
  const types = new Map<string, Set<string> | 'all'>();
  for (const e of ensureDeck()) {
    if (!e.t.startsWith('p-')) continue;
    const ty = e.t.slice(2), cur = types.get(ty);
    if (!e.src || e.src === 'all') types.set(ty, 'all');
    else if (cur !== 'all') types.set(ty, new Set([...(cur || []), e.src]));
  }
  return ((S.slides || []) as Slide[]).filter(s => { const t = types.get(s.type); return t === 'all' || (t && t.has(s.id)); });
}
