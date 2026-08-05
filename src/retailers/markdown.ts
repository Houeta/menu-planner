import { CATEGORIES, type Category } from '@/domain/types';
import { BASE_UNIT_LABELS, CATEGORY_LABELS, formatAmount } from '@/lib/labels';
import type { CartResult, Retailer, ShoppingItem } from './types';

/**
 * The v1 retailer (SPEC §11): the list, grouped by shop section, with an optional
 * tap-through search link per item.
 *
 * SPEC calls this "90% of the practical benefit, and it will never break" — and the
 * reason it will never break is that it has no external dependency. There is nothing
 * to rate-limit, no session to expire, no markup to re-scrape. Compare
 * `docs/atb-research.md`, which is why nothing more ambitious ships.
 */

/**
 * Search-link template. `{query}` is replaced with the URL-encoded item name.
 *
 * Left configurable rather than hardcoded to a supermarket on purpose: ATB serves 403
 * to non-browser clients, so its search URL format could not be verified, and shipping
 * an unverified deeplink would produce links that quietly 404 in a shop. The default is
 * a plain web search, which is verifiable and stable. Supply a retailer's own template
 * once you have confirmed it in a browser.
 */
export const DEFAULT_SEARCH_TEMPLATE = 'https://www.google.com/search?q={query}';

export type MarkdownRetailerOptions = {
  /** `undefined` disables links entirely and produces a plain list. */
  readonly searchTemplate?: string | undefined;
  readonly heading?: string;
};

function quantity(item: ShoppingItem): string {
  if (item.packs !== undefined) {
    return `${item.packs.count} × ${item.packs.label}`;
  }

  const unit = BASE_UNIT_LABELS[item.baseUnit as keyof typeof BASE_UNIT_LABELS];
  return `${formatAmount(item.amountInBaseUnit)} ${unit ?? item.baseUnit}`;
}

function searchLink(name: string, template: string): string {
  return template.replace('{query}', encodeURIComponent(name));
}

function categoryLabel(category: string): string {
  return CATEGORY_LABELS[category as Category] ?? category;
}

export class MarkdownRetailer implements Retailer {
  readonly id = 'markdown';

  private readonly searchTemplate: string | undefined;
  private readonly heading: string;

  constructor(options: MarkdownRetailerOptions = {}) {
    this.searchTemplate =
      'searchTemplate' in options ? options.searchTemplate : DEFAULT_SEARCH_TEMPLATE;
    this.heading = options.heading ?? 'Список покупок';
  }

  buildCart(items: readonly ShoppingItem[]): Promise<CartResult> {
    if (items.length === 0) {
      return Promise.resolve({
        kind: 'text',
        content: `${this.heading}\n\nПорожньо — купувати нічого не потрібно.`,
        unmatched: [],
      });
    }

    const lines: string[] = [`## ${this.heading}`];

    // Store-walk order, so the printed list matches the route through the shop.
    for (const category of CATEGORIES) {
      const inCategory = items.filter((item) => item.category === category);
      if (inCategory.length === 0) continue;

      lines.push('', `### ${categoryLabel(category)}`);

      for (const item of inCategory) {
        const name =
          this.searchTemplate === undefined
            ? item.canonicalName
            : `[${item.canonicalName}](${searchLink(item.canonicalName, this.searchTemplate)})`;

        lines.push(`- [ ] ${name} — ${quantity(item)}`);
      }
    }

    // Anything with an unrecognised category still has to appear.
    const known = new Set<string>(CATEGORIES);
    const uncategorised = items.filter((item) => !known.has(item.category));
    if (uncategorised.length > 0) {
      lines.push('', '### Інше');
      for (const item of uncategorised) {
        lines.push(`- [ ] ${item.canonicalName} — ${quantity(item)}`);
      }
    }

    return Promise.resolve({
      kind: 'text',
      content: lines.join('\n'),
      // A markdown list cannot fail to match anything; every item is representable.
      unmatched: [],
    });
  }
}
