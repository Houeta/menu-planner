import { describe, expect, it } from 'vitest';

import { DEFAULT_SEARCH_TEMPLATE, MarkdownRetailer } from './markdown';
import type { ShoppingItem } from './types';

/**
 * The markdown retailer is pure formatting, so it is cheap to pin down — and worth
 * pinning down, because it is the only retailer that ships (see docs/atb-research.md)
 * and it is what gets pasted into a messenger and read in a shop.
 */

function item(overrides: Partial<ShoppingItem> & Pick<ShoppingItem, 'canonicalName'>): ShoppingItem {
  return {
    ingredientId: 1,
    amountInBaseUnit: 100,
    baseUnit: 'g',
    category: 'vegetables',
    ...overrides,
  };
}

describe('MarkdownRetailer', () => {
  it('identifies itself', () => {
    expect(new MarkdownRetailer().id).toBe('markdown');
  });

  it('groups items in store-walk order, not input order', async () => {
    const result = await new MarkdownRetailer({ searchTemplate: undefined }).buildCart([
      item({ canonicalName: 'молоко', category: 'dairy' }),
      item({ canonicalName: 'цибуля ріпчаста', category: 'vegetables' }),
      item({ canonicalName: 'сіль', category: 'spices' }),
    ]);

    const categories = result.content
      .split('\n')
      .filter((line) => line.startsWith('### '));

    // CATEGORIES puts vegetables before dairy before spices.
    expect(categories).toEqual(['### Овочі', '### Молочне', '### Спеції']);
  });

  it('renders pack counts when a pack size is known', async () => {
    const result = await new MarkdownRetailer({ searchTemplate: undefined }).buildCart([
      item({
        canonicalName: 'молоко',
        category: 'dairy',
        baseUnit: 'ml',
        amountInBaseUnit: 1200,
        packs: { count: 2, label: '900 мл' },
      }),
    ]);

    expect(result.content).toContain('- [ ] молоко — 2 × 900 мл');
  });

  it('falls back to a raw quantity without a pack size', async () => {
    const result = await new MarkdownRetailer({ searchTemplate: undefined }).buildCart([
      item({ canonicalName: 'цибуля ріпчаста', amountInBaseUnit: 250 }),
    ]);

    expect(result.content).toContain('- [ ] цибуля ріпчаста — 250 г');
  });

  it('emits tickable checkboxes, because this is read in a shop', async () => {
    const result = await new MarkdownRetailer({ searchTemplate: undefined }).buildCart([
      item({ canonicalName: 'морква' }),
    ]);

    expect(result.content).toContain('- [ ] ');
  });

  it('links each item through a search template, URL-encoding the name', async () => {
    const result = await new MarkdownRetailer().buildCart([
      item({ canonicalName: 'цибуля ріпчаста' }),
    ]);

    const encoded = encodeURIComponent('цибуля ріпчаста');
    expect(result.content).toContain(`[цибуля ріпчаста](https://www.google.com/search?q=${encoded}`);
    // Spaces must not survive into a URL.
    expect(result.content).not.toMatch(/\(https:\/\/[^)]*\s[^)]*\)/);
  });

  it('honours a custom template', async () => {
    const result = await new MarkdownRetailer({
      searchTemplate: 'https://example.test/find?term={query}',
    }).buildCart([item({ canonicalName: 'морква' })]);

    expect(result.content).toContain('https://example.test/find?term=%D0%BC%D0%BE%D1%80%D0%BA%D0%B2%D0%B0');
  });

  it('produces a plain list when links are disabled', async () => {
    const result = await new MarkdownRetailer({ searchTemplate: undefined }).buildCart([
      item({ canonicalName: 'морква' }),
    ]);

    expect(result.content).not.toContain('http');
    expect(result.content).toContain('- [ ] морква — 100 г');
  });

  it('never drops an item with an unrecognised category', async () => {
    const result = await new MarkdownRetailer({ searchTemplate: undefined }).buildCart([
      item({ canonicalName: 'щось дивне', category: 'not-a-real-category' }),
    ]);

    // Silently losing a line from a shopping list is the worst possible failure here.
    expect(result.content).toContain('### Інше');
    expect(result.content).toContain('щось дивне');
  });

  it('reports nothing as unmatched — every item is representable as text', async () => {
    const result = await new MarkdownRetailer().buildCart([item({ canonicalName: 'морква' })]);

    expect(result.kind).toBe('text');
    expect(result.unmatched).toEqual([]);
  });

  it('handles an empty list without producing an empty document', async () => {
    const result = await new MarkdownRetailer().buildCart([]);

    expect(result.kind).toBe('text');
    expect(result.content).toContain('Порожньо');
  });

  it('uses a custom heading', async () => {
    const result = await new MarkdownRetailer({ heading: 'Тиждень з 10-го' }).buildCart([
      item({ canonicalName: 'морква' }),
    ]);

    expect(result.content.startsWith('## Тиждень з 10-го')).toBe(true);
  });

  it('exposes the default template so callers can tell it apart from a real retailer', () => {
    expect(DEFAULT_SEARCH_TEMPLATE).toContain('{query}');
  });
});
