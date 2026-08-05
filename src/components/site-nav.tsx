import Link from 'next/link';

import { cn } from '@/lib/utils';

/**
 * Primary navigation.
 *
 * Rendered as a bottom bar on phones and a top bar from `sm` up: the shopping
 * list and the daily reminder are both opened one-handed on a phone (SPEC §7), and
 * a thumb does not reach the top of the screen.
 */

const LINKS = [
  { href: '/', label: 'Тиждень' },
  { href: '/dishes', label: 'Страви' },
  // Shortened from "Інгредієнти" so four items fit a 375px viewport.
  { href: '/ingredients', label: 'Продукти' },
  { href: '/settings', label: 'Ще' },
] as const;

export function SiteNav({ className }: { readonly className?: string }) {
  return (
    <nav
      aria-label="Основна навігація"
      className={cn(
        'fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 backdrop-blur',
        'sm:static sm:border-b sm:border-t-0 sm:backdrop-blur-none',
        className,
      )}
    >
      <ul className="mx-auto flex w-full max-w-3xl items-stretch justify-around sm:justify-start sm:gap-1 sm:px-4">
        {LINKS.map((link) => (
          <li key={link.href} className="flex-1 sm:flex-none">
            <Link
              href={link.href}
              className={cn(
                // Four items have to fit 375px, so the label shrinks on mobile.
                'flex h-14 items-center justify-center px-2 text-xs font-medium',
                'text-muted-foreground transition-colors hover:text-foreground',
                'sm:h-12 sm:px-4 sm:text-sm',
              )}
            >
              {link.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
