'use client';

import { Moon, Sun } from 'lucide-react';
import { useState } from 'react';

import { THEME_COOKIE, THEME_MAX_AGE_SECONDS, type Theme } from '@/lib/theme';
import { cn } from '@/lib/utils';

/**
 * Cream or dark, remembered.
 *
 * The attribute on `<html>` is set directly instead of going through a Server
 * Action and a refresh: the palette is pure CSS keyed on `data-theme`, so flipping
 * the attribute repaints instantly, while a round-trip would show the old colours
 * for as long as the request takes. The cookie is written alongside it purely so
 * the SERVER renders the right palette next time and there is no flash on reload.
 */

export function ThemeToggle({
  theme,
  className,
}: {
  readonly theme: Theme;
  readonly className?: string;
}) {
  const [current, setCurrent] = useState<Theme>(theme);
  const next: Theme = current === 'dark' ? 'light' : 'dark';

  function apply(): void {
    document.documentElement.dataset.theme = next;
    document.cookie = `${THEME_COOKIE}=${next}; path=/; max-age=${THEME_MAX_AGE_SECONDS}; samesite=lax`;
    setCurrent(next);
  }

  return (
    <button
      type="button"
      onClick={apply}
      aria-label={next === 'dark' ? 'Увімкнути темну тему' : 'Увімкнути світлу тему'}
      title={next === 'dark' ? 'Темна тема' : 'Світла тема'}
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-full border border-border',
        'text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground',
        className,
      )}
    >
      {current === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
    </button>
  );
}
