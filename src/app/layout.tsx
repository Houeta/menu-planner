import type { Metadata, Viewport } from 'next';
import { Manrope, Nunito } from 'next/font/google';

import { SiteNav } from '@/components/site-nav';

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

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Mobile-first is the primary case, not an adaptation (SPEC §7).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f5ead8' },
    { media: '(prefers-color-scheme: dark)', color: '#1b1917' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="uk" className={`${manrope.variable} ${nunito.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
