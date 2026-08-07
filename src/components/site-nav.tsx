'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { signOutAction } from '@/app/login/actions';
import { ThemeToggle } from '@/components/theme-toggle';
import type { Theme } from '@/lib/theme';
import { cn } from '@/lib/utils';

/**
 * Primary navigation.
 *
 * The design draws one bar: brand on the left, the section links after it, the
 * current page in accent. That is what renders from `sm` up.
 *
 * On a phone the LINKS stay a bottom bar, which the design does not show and which
 * is kept deliberately: the shopping list and the daily reminder are both opened
 * one-handed in a shop or a kitchen (SPEC §7), and a thumb does not reach the top
 * of a phone screen. The top strip survives on mobile anyway, because who is signed
 * in and the theme toggle both have to be reachable and neither belongs in a
 * five-slot thumb bar.
 *
 * A client component only because the active link needs the current path; the
 * design marks it with `aria-current`, which is worth having for its own sake.
 */

const LINKS = [
  { href: '/', label: 'Тиждень', short: 'Тиждень' },
  { href: '/dishes', label: 'Страви', short: 'Страви' },
  { href: '/ingredients', label: 'Продукти', short: 'Продукти' },
  { href: '/menus', label: 'Збережені меню', short: 'Збережені' },
  // Five items have to fit a 375px viewport, so the phone label is shorter.
  { href: '/settings', label: 'Налаштування', short: 'Ще' },
] as const;

function isActive(pathname: string, href: string): boolean {
  // Every other route would otherwise match "/" as a prefix.
  return href === '/' ? pathname === '/' : pathname.startsWith(href);
}

export function SiteNav({
  theme,
  userName,
  canSignOut,
  className,
}: {
  readonly theme: Theme;
  /** `null` when nobody is signed in, or when the deployment has no session mode. */
  readonly userName: string | null;
  /**
   * Whether signing out is a thing that can happen.
   *
   * False under `dev` and `proxy`, where identity comes from an env variable or a
   * header: pressing the button there deletes an unused cookie, redirects to /login,
   * and /login sends the person straight back — a control that visibly does nothing.
   * The identity pill still shows, because knowing who the app thinks you are is
   * useful in every mode.
   */
  readonly canSignOut: boolean;
  readonly className?: string;
}) {
  const pathname = usePathname();

  // The login screen is its own world: no links to follow, nobody to sign out.
  if (pathname === '/login') return null;

  return (
    <>
      <div className={cn('border-b border-border bg-card/60', className)}>
        <div className="mx-auto flex w-full max-w-[1100px] items-center gap-4 px-4 py-3 sm:gap-6 sm:px-6 sm:py-4 lg:px-10">
          <span className="mr-auto font-display text-base sm:text-lg">
            Меню на тиждень
          </span>

          <ul className="hidden items-center gap-6 sm:flex">
            {LINKS.map((link) => (
              <li key={link.href}>
                <NavLink href={link.href} isActive={isActive(pathname, link.href)}>
                  {link.label}
                </NavLink>
              </li>
            ))}
          </ul>

          <div className="flex items-center gap-2">
            <ThemeToggle theme={theme} />

            {userName !== null && (
              <form action={signOutAction} className="flex items-center gap-2">
                <span
                  className="pill max-w-24 truncate bg-accent px-3 py-1 text-xs text-accent-foreground sm:max-w-none"
                  title={`Ви увійшли як ${userName}`}
                >
                  {userName}
                </span>
                {canSignOut && (
                  <button
                    type="submit"
                    className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground"
                  >
                    Вийти
                  </button>
                )}
              </form>
            )}
          </div>
        </div>
      </div>

      <nav
        aria-label="Основна навігація"
        className="fixed inset-x-0 bottom-0 z-20 border-t border-border bg-card/95 backdrop-blur sm:hidden"
      >
        <ul className="flex items-stretch justify-around">
          {LINKS.map((link) => (
            <li key={link.href} className="flex-1">
              <NavLink
                href={link.href}
                isActive={isActive(pathname, link.href)}
                className="h-14 justify-center px-1 text-[11px]"
              >
                {link.short}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}

function NavLink({
  href,
  isActive: active,
  className,
  children,
}: {
  readonly href: string;
  readonly isActive: boolean;
  readonly className?: string;
  readonly children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={cn(
        'flex items-center text-sm font-medium transition-colors',
        active ? 'text-primary' : 'text-muted-foreground hover:text-foreground',
        className,
      )}
    >
      {children}
    </Link>
  );
}
