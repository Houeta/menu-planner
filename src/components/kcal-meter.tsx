import { cn } from '@/lib/utils';

/**
 * The calorie bar — this design's signature element.
 *
 * It answers the question the raw number does not: not "how many calories" but "is
 * this day in range, and how did it get there". The track is the day's allowance; the
 * fill is what the day holds, split into food being cooked and food being reheated,
 * because those are different kinds of work in a kitchen.
 *
 * Three restraints carried over, all of which the design supports:
 *
 * - **Under the band is neutral, not an error.** Eating less than the target on one
 *   day is not a failure the application should scold anyone about, so it is coloured
 *   as information rather than as a warning.
 * - **Over the band is marked.** The fill saturates at the full track and turns
 *   destructive, so a day that overshoots cannot look identical to one that fits.
 * - **An incomplete total is drawn as incomplete.** When a dish has unknown calories
 *   the day total is a LOWER BOUND (SPEC §3), so the fill fades rather than ending in
 *   a confident stop. Presenting a guess as a fact is exactly what the calorie
 *   handling is built to avoid.
 */

export type KcalMeterProps = {
  readonly total: number;
  readonly min: number;
  readonly max: number;
  /**
   * How much of `total` comes from reheated leftovers. Drawn as the second segment —
   * one cooking session feeding two meals is the saving worth seeing.
   */
  readonly leftoverKcal?: number;
  /** False when some dish in the day has unknown calories. */
  readonly isComplete?: boolean;
  readonly className?: string;
};

type Zone = 'below' | 'inside' | 'above';

function zoneOf(total: number, min: number, max: number): Zone {
  if (total < min) return 'below';
  if (total > max) return 'above';
  return 'inside';
}

const ZONE_LABELS: Readonly<Record<Zone, string>> = {
  below: 'менше цілі',
  inside: 'у межах',
  above: 'більше цілі',
};

export function KcalMeter({
  total,
  min,
  max,
  leftoverKcal = 0,
  isComplete = true,
  className,
}: KcalMeterProps) {
  const allowance = Math.max(1, max);
  const asPercent = (value: number): number =>
    Math.min(100, Math.max(0, (value / allowance) * 100));

  const zone = zoneOf(total, min, max);
  const leftover = Math.min(Math.max(0, leftoverKcal), total);
  const cooked = Math.max(0, total - leftover);

  // Both segments are measured against the same allowance, so the widths add up to
  // the whole fill without either being derived from the other's remainder.
  const cookedWidth = asPercent(cooked);
  const leftoverWidth = Math.min(asPercent(leftover), 100 - cookedWidth);

  return (
    <div
      className={cn('flex flex-col gap-1', className)}
      role="img"
      aria-label={
        `Калорії за день: ${Math.round(total)}${isComplete ? '' : ' або більше'}, ` +
        `ціль ${Math.round(min)}–${Math.round(max)}, ${ZONE_LABELS[zone]}` +
        (leftover > 0 ? `, з них ${Math.round(leftover)} із залишків` : '')
      }
    >
      <div className="relative flex h-2.5 w-full overflow-hidden rounded-full bg-sand-300">
        <span
          aria-hidden="true"
          className={cn(
            'h-full',
            zone === 'above' ? 'bg-destructive' : 'bg-primary',
            // Fades when the total is only a lower bound.
            !isComplete && 'opacity-70',
          )}
          style={{ width: `${cookedWidth}%` }}
        />
        {leftoverWidth > 0 && (
          <span
            aria-hidden="true"
            className={cn('h-full bg-leftover', !isComplete && 'opacity-70')}
            style={{ width: `${leftoverWidth}%` }}
          />
        )}

        {/* Where the target band starts, so "in range" is readable, not inferred. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 w-px bg-foreground/25"
          style={{ left: `${asPercent(min)}%` }}
        />
      </div>
    </div>
  );
}
