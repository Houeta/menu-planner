'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { cn } from '@/lib/utils';

/**
 * Primary navigation.
 *
 * The design draws one bar: brand on the left, four links after it, the current
 * page in accent. That is what renders from `sm` up.
 *
 * On a phone it stays a BOTTOM bar, which the design does not show and which is
 * kept deliberately: the shopping list and the daily reminder are both opened
 * one-handed in a shop or a kitchen (SPEC §7), and a thumb does not reach the top of
 * a phone screen. The brand is dropped there — four tap targets need the width more
 * than a title does.
 *
 * A client component only because the active link needs the current path; the design
 * marks it with `aria-current`, which is worth having for its own sake.
 */

const LINKS = [
  { href: '/', label: 'Тиждень', short: 'Тиждень' },
  { href: '/dishes', label: 'Страви', short: 'Страви' },
  { href: '/ingredients', label: 'Продукти', short: 'Продукти' },
  // Four items have to fit a 375px viewport, so the phone label is shorter.
  { href: '/settings', label: 'Налаштування', short: 'Ще' },
] as const;

function isActive(pathname: string, href: string): boolean {
  // Every other route would otherwise match "/" as a prefix.
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

export function SiteNav({ className }: { readonly className?: string }) {
  const pathname = usePathname();

  return (
    <nav
      aria-label="Основна навігація"
      className={cn(
        'fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 backdrop-blur',
        'sm:static sm:border-0 sm:backdrop-blur-none',
        className,
      )}
    >
      <div className="mx-auto flex w-full max-w-[1100px] items-center sm:gap-6 sm:px-6 sm:py-4 lg:px-10">
        <span className="hidden font-display text-lg sm:mr-auto sm:block">
          Меню на тиждень
        </span>

        <ul className="flex flex-1 items-stretch justify-around sm:flex-none sm:gap-6">
          {LINKS.map((link) => {
            const active = isActive(pathname, link.href);

            return (
              <li key={link.href} className="flex-1 sm:flex-none">
                <Link
                  href={link.href}
                  aria-current={active ? 'page' : undefined}
                  className={cn(
                    'flex h-14 items-center justify-center px-2 text-xs font-medium transition-colors',
                    'sm:h-auto sm:px-0 sm:text-sm',
                    active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
                  )}
                >
                  <span className="sm:hidden">{link.short}</span>
                  <span className="hidden sm:inline">{link.label}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}
