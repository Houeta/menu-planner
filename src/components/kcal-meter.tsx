import { cn } from '@/lib/utils';

/**
 * The calorie band meter — this design's signature element (SPEC §7 asks for one).
 *
 * It answers the question the raw number does not: not "how many calories" but
 * "is this day in range". The track represents `[min, max]` with a little headroom
 * either side, and the marker shows where the day landed.
 *
 * Two deliberate restraints:
 *
 * - **Under the band is neutral, not an error.** Eating less than the target on one
 *   day is not a failure the application should scold anyone about, so it is
 *   coloured as information rather than as a warning.
 * - **An incomplete total is drawn as incomplete.** When a dish has unknown
 *   calories the day total is a LOWER BOUND (SPEC §3), so the marker becomes an
 *   open-ended bar rather than a confident position. Presenting a guess as a fact
 *   is exactly what the calorie handling is built to avoid.
 */

/** Fraction of the band shown as headroom on each side of the track. */
const TRACK_MARGIN = 0.25;

export type KcalMeterProps = {
  readonly total: number;
  readonly min: number;
  readonly max: number;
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
  isComplete = true,
  className,
}: KcalMeterProps) {
  const band = Math.max(1, max - min);
  const trackMin = min - band * TRACK_MARGIN;
  const trackMax = max + band * TRACK_MARGIN;
  const trackSpan = trackMax - trackMin;

  const toPercent = (value: number): number =>
    Math.min(100, Math.max(0, ((value - trackMin) / trackSpan) * 100));

  const bandStart = toPercent(min);
  const bandEnd = toPercent(max);
  const position = toPercent(total);
  const zone = zoneOf(total, min, max);

  return (
    <div
      className={cn('flex flex-col gap-1', className)}
      role="img"
      aria-label={
        `Калорії за день: ${Math.round(total)}${isComplete ? '' : ' або більше'}, ` +
        `ціль ${min}–${max}, ${ZONE_LABELS[zone]}`
      }
    >
      <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-muted">
        {/* The target band. */}
        <span
          aria-hidden="true"
          className="absolute inset-y-0 bg-secondary"
          style={{ left: `${bandStart}%`, width: `${bandEnd - bandStart}%` }}
        />

        {/* Where the day landed. An incomplete total reads from the left edge to
            the known minimum, which is honest about being a lower bound. */}
        {isComplete ? (
          <span
            aria-hidden="true"
            className={cn(
              'absolute inset-y-0 w-1 rounded-full',
              zone === 'inside' && 'bg-primary',
              zone === 'below' && 'bg-muted-foreground',
              zone === 'above' && 'bg-destructive',
            )}
            style={{ left: `calc(${position}% - 2px)` }}
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute inset-y-0 left-0 rounded-full bg-muted-foreground/50"
            style={{ width: `${position}%` }}
          />
        )}
      </div>
    </div>
  );
}
