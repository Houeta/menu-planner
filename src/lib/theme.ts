/**
 * Which palette the app renders in.
 *
 * The OS preference used to decide this, and that was wrong for this product: the
 * design is a cream one, and a phone left on system-dark rendered an app that had
 * never been designed. So cream is simply the default now, and the dark palette is
 * something someone opts into.
 *
 * The choice is a cookie rather than `localStorage` because the server has to know
 * it: `<html data-theme>` is stamped during render, and reading the preference on
 * the client would mean one frame of the wrong palette on every navigation.
 *
 * This module stays free of `next/headers` on purpose — the toggle is a client
 * component and imports the cookie name from here, so a server-only import would
 * drag the whole Server Components runtime into the browser bundle. Reading the
 * cookie is the root layout's job (`src/app/layout.tsx`), which is server-side by
 * definition.
 */

export const THEME_COOKIE = 'mp_theme';
export const THEMES = ['light', 'dark'] as const;

export type Theme = (typeof THEMES)[number];

export const DEFAULT_THEME: Theme = 'light';

/** A year: the preference is set once and should outlive every session. */
export const THEME_MAX_AGE_SECONDS = 60 * 60 * 24 * 365;

export function isTheme(value: unknown): value is Theme {
  return typeof value === 'string' && (THEMES as readonly string[]).includes(value);
}

/** Narrows a raw cookie value to a theme, falling back to cream. */
export function themeFromCookie(value: string | undefined): Theme {
  return isTheme(value) ? value : DEFAULT_THEME;
}
