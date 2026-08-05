import {
  isPersonWithinOwnBand,
  splitDayKcal,
  type KcalBand,
  type PersonKcalBand,
} from '@/domain/kcal-targets';
import { cn } from '@/lib/utils';
import { KcalMeter } from './kcal-meter';

/**
 * A day's calories, stated so that nobody has to guess whose calories they are.
 *
 * The number itself is unavoidably a household total — the food comes out of one
 * pot — and a bare "3080 ккал" next to a "1200" target reads as a catastrophe
 * instead of a normal day. So the total always carries who it is for, and the line
 * under it divides it back into each person's share against their own target.
 *
 * The split is proportional (see `domain/kcal-targets.ts`), which is why the shares
 * are prefixed with "~": they are how the day divides, not a measured portion.
 */

export type KcalDayReadoutProps = {
  /** Calories of everything eaten that day, across everyone. */
  readonly total: number;
  /** The household band: the sum of everyone's own bands. */
  readonly band: KcalBand;
  /** False when a dish that day has unknown calories, making `total` a lower bound. */
  readonly isComplete?: boolean;
  /** Part of `total` that is reheated rather than cooked; drawn as its own segment. */
  readonly leftoverKcal?: number;
  readonly people: readonly PersonKcalBand[];
  readonly className?: string;
};

/**
 * "на двох", not "на 2 осіб" — a count of people is read aloud in Ukrainian, and
 * the generic form is clumsy for the only counts that actually occur here.
 */
function forWhomLabel(count: number): string {
  if (count <= 1) return '';
  if (count === 2) return ' на двох';
  if (count === 3) return ' на трьох';
  return ` на ${count} осіб`;
}

export function KcalDayReadout({
  total,
  band,
  isComplete = true,
  leftoverKcal = 0,
  people,
  className,
}: KcalDayReadoutProps) {
  const shares = splitDayKcal(total, people);
  // Only worth splitting when the targets differ; identical ones say nothing new.
  const hasDistinctTargets =
    people.some((person) => person.min !== null || person.max !== null) &&
    new Set(people.map((person) => `${person.min}|${person.max}`)).size > 1;

  return (
    <div className={cn('flex flex-col gap-1', className)}>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs tabular-nums text-muted-foreground">
          {isComplete ? '' : '≥ '}
          {Math.round(total)} ккал{forWhomLabel(people.length)}
        </span>
        {/* No opacity modifier: `/70` measured 2.94:1 against the card, below AA.
            De-emphasis here comes from size and position, not from fading text. */}
        <span className="text-xs tabular-nums text-muted-foreground">
          ціль {Math.round(band.min)}–{Math.round(band.max)}
        </span>
      </div>

      <KcalMeter
        total={total}
        min={band.min}
        max={band.max}
        leftoverKcal={leftoverKcal}
        isComplete={isComplete}
      />

      {hasDistinctTargets && (
        <p className="text-xs tabular-nums text-muted-foreground">
          {shares.map((share, index) => {
            const person = people[index]!;
            const fits = isPersonWithinOwnBand(share.kcal, person);

            return (
              <span key={share.id}>
                {index > 0 && <span aria-hidden="true"> · </span>}
                <span className={cn(!fits && 'text-foreground')}>
                  {share.name} ~{Math.round(share.kcal)}
                  {!fits && <span className="ml-0.5">⚠</span>}
                </span>
              </span>
            );
          })}
        </p>
      )}
    </div>
  );
}
