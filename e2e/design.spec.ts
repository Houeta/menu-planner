import { expect, test, type Page } from '@playwright/test';

/**
 * The M3 acceptance criteria, measured in a real browser (SPEC §13).
 *
 * Contrast is computed here rather than audited by hand because a static audit
 * goes stale the moment a token changes — and the two defects this milestone fixed
 * (dark-mode leftovers at 1.32:1, `--input` at 1.27:1) were both invisible in
 * review. The browser resolves `oklch` tokens through a canvas, so these numbers
 * are what a person actually sees.
 */

const MOBILE = { width: 375, height: 667 };

const ROUTES = ['/', '/dishes', '/dishes/new', '/ingredients', '/menu/new'] as const;

/** Makes sure a saved menu exists, so `/` renders the grid and not the empty state. */
async function ensureMenu(page: Page): Promise<void> {
  await page.goto('/');
  if (await page.getByRole('heading', { name: 'Сьогодні' }).isVisible()) return;

  await page.goto('/menu/new');
  await page.getByRole('button', { name: 'Скласти меню' }).click();
  await expect(page.getByRole('heading', { name: /Прев/ })).toBeVisible({
    timeout: 30_000,
  });
  await page.getByRole('button', { name: 'Зберегти' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Меню на тиждень' })).toBeVisible();
}

/**
 * Contrast audit run inside the page.
 *
 * Only elements with their own visible text are considered; decorative and
 * screen-reader-only nodes are skipped, since WCAG 1.4.3 applies to text a sighted
 * person reads.
 */
type ContrastAudit = {
  readonly failures: readonly string[];
  /** Guards against a vacuous pass: a broken selector would report zero failures. */
  readonly examined: number;
};

async function auditContrast(page: Page): Promise<ContrastAudit> {
  return page.evaluate(() => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (context === null) return { failures: ['no canvas context'], examined: 0 };

    type Rgb = [number, number, number];

    /**
     * Paints `value` over an opaque base and reads the resulting pixel.
     *
     * Two problems are solved by letting the browser do this rather than parsing
     * strings. Chromium reports wide-gamut colours as `lab(…)` / `oklab(…)`, which
     * no hand-written parser should have to handle. And Tailwind opacity modifiers
     * like `bg-primary/5` are genuinely translucent — treating them as opaque
     * produced nonsense ratios such as 1.05:1 for perfectly legible text.
     */
    const over = (base: Rgb, value: string): Rgb => {
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = `rgb(${base[0]}, ${base[1]}, ${base[2]})`;
      context.fillRect(0, 0, 1, 1);
      context.fillStyle = value;
      context.fillRect(0, 0, 1, 1);
      const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
      return [r ?? 0, g ?? 0, b ?? 0];
    };

    const WHITE: Rgb = [255, 255, 255];
    const BLACK: Rgb = [0, 0, 0];

    const isOpaque = (value: string): boolean => {
      const a = over(BLACK, value);
      const b = over(WHITE, value);
      return a.every((channel, index) => Math.abs(channel - (b[index] ?? 0)) <= 1);
    };

    /**
     * The colour actually behind an element, compositing every translucent layer
     * down to the first opaque ancestor.
     */
    const effectiveBackground = (element: Element): Rgb => {
      const layers: string[] = [];
      let current: Element | null = element;

      while (current !== null) {
        const value = getComputedStyle(current).backgroundColor;
        layers.push(value);
        if (isOpaque(value)) break;
        current = current.parentElement;
      }

      // Bottom-up, so the nearest layer is painted last.
      let result: Rgb = WHITE;
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        result = over(result, layers[index] ?? 'transparent');
      }
      return result;
    };

    const luminance = ([r, g, b]: Rgb): number => {
      const channel = (raw: number): number => {
        const c = raw / 255;
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
      };
      return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
    };

    const failures: string[] = [];
    let examined = 0;

    for (const element of Array.from(document.body.querySelectorAll('*'))) {
      if (element.closest('[aria-hidden="true"]') !== null) continue;

      const ownText = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? '')
        .join('')
        .trim();
      if (ownText.length === 0) continue;

      const style = getComputedStyle(element);
      if (style.visibility === 'hidden' || style.display === 'none') continue;
      if (Number(style.opacity) < 0.99) continue;

      const box = element.getBoundingClientRect();
      if (box.width < 2 || box.height < 2) continue;
      // Screen-reader-only text is clipped to a 1px box; already excluded above.

      const background = effectiveBackground(element);
      // Text colour can itself be translucent (`text-muted-foreground/70`), so it
      // is composited over its own background rather than read in isolation.
      const foreground = over(background, style.color);

      examined += 1;

      const a = luminance(foreground);
      const b = luminance(background);
      const ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

      // WCAG 1.4.3: 3:1 for large text (>=24px, or >=18.66px bold), else 4.5:1.
      const size = parseFloat(style.fontSize);
      const weight = Number(style.fontWeight) || 400;
      const isLarge = size >= 24 || (size >= 18.66 && weight >= 700);
      const required = isLarge ? 3 : 4.5;

      if (ratio < required) {
        failures.push(
          `${element.tagName.toLowerCase()} "${ownText.slice(0, 40)}" ` +
            `${ratio.toFixed(2)}:1 (need ${required}:1) ` +
            `fg=rgb(${foreground.join(',')}) bg=rgb(${background.join(',')})`,
        );
      }
    }

    return { failures, examined };
  });
}

test.describe.configure({ mode: 'serial' });

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await ensureMenu(page);
  await page.close();
});

test.describe('375px viewport', () => {
  test.use({ viewport: MOBILE });

  for (const route of ROUTES) {
    test(`no horizontal scroll on ${route}`, async ({ page }) => {
      await page.goto(route);

      const overflow = await page.evaluate(() => ({
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
        // Whichever element is actually wider than the viewport, for a useful message.
        culprits: Array.from(document.body.querySelectorAll('*'))
          .filter((el) => el.getBoundingClientRect().right > window.innerWidth + 1)
          .slice(0, 3)
          .map((el) => `${el.tagName.toLowerCase()}.${el.className}`.slice(0, 80)),
      }));

      expect(
        overflow.scrollWidth,
        `overflowing elements: ${overflow.culprits.join(' | ')}`,
      ).toBeLessThanOrEqual(overflow.clientWidth);
    });
  }

  test('the shopping list fits with the fixed nav and sticky header', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('link', { name: 'Список покупок' }).click();

    const overflow = await page.evaluate(() => ({
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
    }));
    expect(overflow.scrollWidth).toBeLessThanOrEqual(overflow.clientWidth);

    /*
     * The fixed bottom nav must not permanently obscure the end of the list.
     *
     * Asserted structurally rather than by scrolling: the page has to reserve at
     * least the nav's height as bottom padding, and that is a property of the
     * layout, not of where the viewport happens to sit. Measuring after a scroll
     * would depend on which element actually scrolls, which is exactly the kind of
     * detail that makes a test flaky without testing anything more.
     */
    const { navHeight, reservedBottom } = await page.evaluate(() => {
      const nav = document.querySelector('nav');
      const main = document.querySelector('main');
      return {
        navHeight: nav === null ? 0 : nav.getBoundingClientRect().height,
        reservedBottom:
          main === null ? 0 : parseFloat(getComputedStyle(main).paddingBottom),
      };
    });

    expect(navHeight).toBeGreaterThan(0);
    expect(
      reservedBottom,
      `main reserves ${reservedBottom}px but the fixed nav is ${navHeight}px tall`,
    ).toBeGreaterThanOrEqual(navHeight);
  });
});

test.describe('keyboard focus', () => {
  test.use({ viewport: MOBILE });

  test('the focused element has a visible indicator', async ({ page }) => {
    await page.goto('/dishes');
    await page.keyboard.press('Tab');

    const indicator = await page.evaluate(() => {
      const active = document.activeElement;
      if (active === null || active === document.body) return null;

      const style = getComputedStyle(active);
      return {
        tag: active.tagName.toLowerCase(),
        outlineWidth: parseFloat(style.outlineWidth),
        outlineStyle: style.outlineStyle,
        boxShadow: style.boxShadow,
      };
    });

    expect(indicator, 'nothing received focus on Tab').not.toBeNull();
    // Either a real outline or a ring shadow counts; "none" does not.
    const hasOutline =
      indicator !== null && indicator.outlineStyle !== 'none' && indicator.outlineWidth >= 1;
    const hasRing = indicator !== null && indicator.boxShadow !== 'none';

    expect(hasOutline || hasRing, `focus style: ${JSON.stringify(indicator)}`).toBe(true);
  });
});

test.describe('prefers-reduced-motion', () => {
  test.use({ viewport: MOBILE });

  test('transitions and animations are effectively disabled', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/dishes');

    const durations = await page.evaluate(() =>
      Array.from(document.body.querySelectorAll('*'))
        .map((el) => {
          const style = getComputedStyle(el);
          return {
            transition: parseFloat(style.transitionDuration) || 0,
            animation: parseFloat(style.animationDuration) || 0,
          };
        })
        .filter((entry) => entry.transition > 0.05 || entry.animation > 0.05),
    );

    expect(durations, 'elements still animating under reduced motion').toEqual([]);
  });
});

test.describe('tap targets', () => {
  test.use({ viewport: MOBILE, hasTouch: true, isMobile: true });

  test('primary controls are at least 44px tall', async ({ page }) => {
    await page.goto('/');

    const small = await page.evaluate(() => {
      const results: string[] = [];
      for (const el of Array.from(
        document.querySelectorAll('nav a, main > header a, main > header button'),
      )) {
        const box = el.getBoundingClientRect();
        if (box.height > 0 && box.height < 44) {
          results.push(`${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim()}" ${box.height}px`);
        }
      }
      return results;
    });

    expect(small).toEqual([]);
  });
});

/**
 * Selects the palette the way the application now does.
 *
 * `page.emulateMedia({ colorScheme })` used to be the switch and no longer is: the
 * palette comes from the `mp_theme` cookie, read on the SERVER and stamped onto
 * `<html data-theme>`, so the OS preference has no say. Emulating the media query
 * here would leave every "dark" run below silently auditing the light theme and
 * passing for the wrong reason — the exact failure mode that once let dark-mode
 * leftovers text ship at 1.32:1.
 *
 * The cookie must be set BEFORE navigating, because the attribute is server-rendered.
 */
async function useTheme(
  page: Page,
  baseURL: string | undefined,
  theme: 'light' | 'dark',
): Promise<void> {
  await page
    .context()
    .addCookies([
      { name: 'mp_theme', value: theme, url: baseURL ?? 'http://127.0.0.1:3100' },
    ]);
}

test.describe('contrast', () => {
  test.use({ viewport: MOBILE });

  test('the theme cookie, not the OS, chooses the palette', async ({ page, baseURL }) => {
    const backgroundNow = async (): Promise<string> => {
      await page.goto('/');
      return page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    };

    await useTheme(page, baseURL, 'light');
    const light = await backgroundNow();

    await useTheme(page, baseURL, 'dark');
    const dark = await backgroundNow();

    // The dark palette has to actually render, or every dark audit below is vacuous.
    expect(dark).not.toBe(light);

    // And the OS must not be able to override the choice: cream stays cream on a
    // phone set to dark, which is the whole point of making dark an explicit opt-in.
    await useTheme(page, baseURL, 'light');
    await page.emulateMedia({ colorScheme: 'dark' });
    expect(await backgroundNow()).toBe(light);
    await page.emulateMedia({ colorScheme: null });
  });

  for (const theme of ['light', 'dark'] as const) {
    test(`text meets WCAG AA on the week grid — ${theme}`, async ({ page, baseURL }) => {
      await useTheme(page, baseURL, theme);
      await page.goto('/');

      const audit = await auditContrast(page);
      expect(audit.examined).toBeGreaterThan(20);
      expect(audit.failures).toEqual([]);
    });

    /**
     * The week matrix is `lg`-only, so the 375px project above never renders it.
     * Without this the app's most colour-dense layout — seven columns of olive
     * leftover cells and dashed empty ones — would ship unmeasured.
     */
    test(`text meets WCAG AA on the week matrix at 1280 — ${theme}`, async ({
      page,
      baseURL,
    }) => {
      await useTheme(page, baseURL, theme);
      await page.setViewportSize({ width: 1280, height: 1000 });
      await page.goto('/');
      // Substring: the section is now titled with its date range, "Тиждень 3–9 серпня".
      await expect(page.getByRole('region', { name: /Тиждень/ })).toBeVisible();

      const audit = await auditContrast(page);
      expect(audit.examined).toBeGreaterThan(20);
      expect(audit.failures).toEqual([]);
    });

    test(`text meets WCAG AA on the shopping list — ${theme}`, async ({ page, baseURL }) => {
      await useTheme(page, baseURL, theme);
      await page.goto('/');
      await page.getByRole('link', { name: 'Список покупок' }).click();
      await expect(
        page.getByRole('heading', { level: 1, name: 'Список покупок' }),
      ).toBeVisible();

      const audit = await auditContrast(page);
      expect(audit.examined).toBeGreaterThan(20);
      expect(audit.failures).toEqual([]);
    });
  }
});
