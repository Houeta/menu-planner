import { cn } from '@/lib/utils';

/**
 * A dish's picture, wherever a dish is shown.
 *
 * Two decisions worth stating:
 *
 * - **A plain `<img>`, not `next/image`.** The source can be any host someone
 *   pasted a link to, and `next/image` requires every such host to be whitelisted
 *   in `next.config.ts` ahead of time — which would turn "paste a link" into
 *   "paste a link from a domain the developer already thought of".
 * - **`isDimmed` is a first-class state, not a caller's className.** A dimmed
 *   picture means something specific here: this meal is reheated leftovers, not
 *   something being cooked. Bento mode leans on it, so it belongs to the component
 *   rather than being re-derived at every call site.
 */

export type DishImageProps = {
  /** `dishes.imageUrl`: an app-served path, an https link, or `null`. */
  readonly src: string | null;
  /** Dish name. Decorative next to a visible name, so it may be empty. */
  readonly alt?: string;
  readonly size?: 'sm' | 'md' | 'lg';
  /** Reheated rather than cooked — see the note above. */
  readonly isDimmed?: boolean;
  readonly className?: string;
};

const SIZES: Readonly<Record<NonNullable<DishImageProps['size']>, string>> = {
  sm: 'size-10',
  md: 'size-20',
  lg: 'h-40 w-full',
};

export function DishImage({
  src,
  alt = '',
  size = 'sm',
  isDimmed = false,
  className,
}: DishImageProps) {
  if (src === null || src.trim() === '') return null;

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={cn(
        'shrink-0 rounded-md border border-border object-cover',
        SIZES[size],
        // Reads as "already made" without hiding what the dish is.
        isDimmed && 'opacity-50 saturate-50',
        className,
      )}
    />
  );
}
