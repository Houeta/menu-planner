import type { Metadata, Viewport } from 'next';
import { Manrope, Unbounded } from 'next/font/google';

import { SiteNav } from '@/components/site-nav';

import './globals.css';

/**
 * Typeface pair chosen for complete Cyrillic coverage (і, ї, є, ґ) per the
 * SPEC §7 brief: Unbounded for display, Manrope for body text.
 */
const manrope = Manrope({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-manrope',
  display: 'swap',
});

const unbounded = Unbounded({
  subsets: ['latin', 'cyrillic'],
  variable: '--font-unbounded',
  display: 'swap',
  weight: ['500', '700'],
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
    { media: '(prefers-color-scheme: light)', color: '#f7fbf6' },
    { media: '(prefers-color-scheme: dark)', color: '#101c17' },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="uk" className={`${manrope.variable} ${unbounded.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        <SiteNav />
        {children}
      </body>
    </html>
  );
}
