import type { Metadata, Viewport } from 'next';
import { Manrope, Nunito } from 'next/font/google';
import { cookies } from 'next/headers';

import { SiteNav } from '@/components/site-nav';
import { getCurrentUser, isSessionAuthEnabled } from '@/lib/auth';
import { THEME_COOKIE, themeFromCookie } from '@/lib/theme';

import './globals.css';

/**
 * Typeface pair for the Organic design system, both with complete Cyrillic
 * coverage (і, ї, є, ґ).
 *
 * The system's own faces are Caprasimo and Figtree, and NEITHER ships Cyrillic —
 * Ukrainian copy set in them falls back to a system font and loses the display
 * voice entirely. The design doc substitutes Nunito 800 + Manrope for that reason
 * and says so in a comment; this follows it rather than re-deciding.
 */
const manrope = Manrope({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-manrope',
  display: 'swap',
});

const nunito = Nunito({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-nunito',
  display: 'swap',
  weight: ['700', '800'],
});

export const metadata: Metadata = {
  title: {
    default: 'Меню на тиждень',
    template: '%s · Меню на тиждень',
  },
  description: 'Планувальник тижневого меню та списку покупок для двох.',
  applicationName: 'Меню на тиждень',
};

/**
 * The browser chrome follows the CHOSEN theme, not the OS.
 *
 * A `prefers-color-scheme` pair here would tint the address bar dark while the page
 * below it stayed cream — and a single hardcoded colour has the same problem in
 * reverse for anyone who turns the toggle on. The cookie is the only thing that
 * knows, so this has to be computed per request like the palette itself.
 */
export async function generateViewport(): Promise<Viewport> {
  const theme = themeFromCookie((await cookies()).get(THEME_COOKIE)?.value);

  return {
    width: 'device-width',
    initialScale: 1,
    themeColor: theme === 'dark' ? '#1f1c18' : '#f7ecd9',
  };
}

/**
 * The palette and the signed-in person are both per-request state, so the root
 * layout is dynamic. Reading them here rather than in each page is what lets
 * `<html data-theme>` be correct on the very first paint.
 */
export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [cookieStore, user] = await Promise.all([cookies(), getCurrentUser()]);
  const theme = themeFromCookie(cookieStore.get(THEME_COOKIE)?.value);

  return (
    <html
      lang="uk"
      data-theme={theme}
      className={`${manrope.variable} ${nunito.variable}`}
    >
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <SiteNav
          theme={theme}
          userName={user?.name ?? null}
          canSignOut={isSessionAuthEnabled()}
        />
        {children}
      </body>
    </html>
  );
}
