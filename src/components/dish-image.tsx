import { cn } from '@/lib/utils';

/**
 * A dish's picture, wherever a dish is shown.
 *
 * Three decisions worth stating:
 *
 * - **A missing photo is drawn, not skipped.** The design specifies one placeholder
 *   used at every size, so a catalogue where half the dishes have photos still reads
 *   as a grid instead of a broken one. This component therefore never returns null.
 * - **A plain `<img>`, not `next/image`.** The source can be any host someone pasted
 *   a link to, and `next/image` requires every such host to be whitelisted in
 *   `next.config.ts` ahead of time — which would turn "paste a link" into "paste a
 *   link from a domain the developer already thought of".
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

type Size = NonNullable<DishImageProps['size']>;

/** Box and corner per size, from the design's placeholder spec (40 / 80 / full). */
const FRAME: Readonly<Record<Size, string>> = {
  sm: 'size-10 rounded-xl',
  md: 'size-20 rounded-[20px]',
  lg: 'h-40 w-full rounded-[28px]',
};

/** Icon scales with the frame so the placeholder reads the same at every size. */
const ICON: Readonly<Record<Size, number>> = { sm: 18, md: 30, lg: 44 };

/** Saturation and opacity the design uses to mark food that is already made. */
const DIMMED = '[filter:saturate(.5)_opacity(.6)]';

export function DishImage({
  src,
  alt = '',
  size = 'sm',
  isDimmed = false,
  className,
}: DishImageProps) {
  const hasPhoto = src !== null && src.trim() !== '';

  if (!hasPhoto) {
    return (
      <div
        aria-hidden="true"
        className={cn(
          'dish-placeholder shrink-0',
          FRAME[size],
          isDimmed && DIMMED,
          className,
        )}
      >
        {/* Utensils: the one placeholder mark the design uses at every size. */}
        <svg
          width={ICON[size]}
          height={ICON[size]}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.75"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
          <path d="M7 2v20" />
          <path d="M21 15V2a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
        </svg>
      </div>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src.trim()}
      alt={alt}
      loading="lazy"
      decoding="async"
      className={cn('shrink-0 object-cover', FRAME[size], isDimmed && DIMMED, className)}
    />
  );
}
