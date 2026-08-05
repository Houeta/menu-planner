import { MarkdownRetailer } from './markdown';
import type { Retailer } from './types';

export { MarkdownRetailer, DEFAULT_SEARCH_TEMPLATE } from './markdown';
export { toShoppingItems } from './types';
export type { CartResult, Retailer, ShoppingItem } from './types';

/**
 * Retailer registry.
 *
 * One entry today. It exists so that adding an integration is a registration rather
 * than a change to every caller — and, per `docs/atb-research.md`, so the decision not
 * to build an ATB integration can be revisited without touching anything else.
 */
const RETAILERS: readonly Retailer[] = [new MarkdownRetailer()];

export const DEFAULT_RETAILER_ID = 'markdown';

export function listRetailers(): readonly Retailer[] {
  return RETAILERS;
}

export function getRetailer(id: string = DEFAULT_RETAILER_ID): Retailer | null {
  return RETAILERS.find((retailer) => retailer.id === id) ?? null;
}
