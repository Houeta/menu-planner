import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';

import { cn } from '@/lib/utils';

/**
 * "Back to where I came from", drawn as a control rather than as prose.
 *
 * It used to be a bare `← Страви` in muted text sitting directly above the page
 * title, which reads as a caption and not as something to press — and on a phone it
 * was a 14px tap target next to a 24px heading. A bordered pill with the standard
 * coarse-pointer minimum makes it both obvious and hittable.
 */

export function BackLink({
  href,
  children,
  className,
}: {
  readonly href: string;
  readonly children: React.ReactNode;
  readonly className?: string;
}) {
  return (
    <Link
      href={href}
      className={cn(
        'pill inline-flex w-fit items-center gap-2 border border-border bg-card',
        'px-3.5 py-2 text-sm font-medium text-foreground shadow-sm transition-colors',
        'hover:border-primary/40 hover:bg-secondary',
        className,
      )}
    >
      <ArrowLeft aria-hidden="true" size={16} className="shrink-0" />
      {children}
    </Link>
  );
}
