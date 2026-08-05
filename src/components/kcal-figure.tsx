import type { DishKcal } from '@/domain/kcal';
import { formatKcal } from '@/lib/labels';
import { cn } from '@/lib/utils';

/**
 * Renders a calorie figure with its uncertainty visible.
 *
 * Three states must be distinguishable at a glance, because SPEC §0 forbids
 * presenting these numbers as exact:
 *
 * - computed and complete → the figure
 * - computed but some ingredient has no known energy → the figure marked as a
 *   lower bound, with the offending ingredients named on hover
 * - nothing computable → "невідомо", never `0`
 */
export function KcalFigure({
  kcal,
  className,
  showSource = false,
}: {
  readonly kcal: DishKcal;
  readonly className?: string;
  readonly showSource?: boolean;
}) {
  if (kcal.perServing === null) {
    return (
      <span className={cn('text-muted-foreground', className)} title="Немає даних про калорійність">
        невідомо
      </span>
    );
  }

  const unknownNames = kcal.unknown.map((entry) => entry.canonicalName).join(', ');

  return (
    <span className={cn('inline-flex items-baseline gap-1', className)}>
      {!kcal.isComplete && (
        <span aria-hidden="true" title={`Невідома калорійність: ${unknownNames}`}>
          ≥
        </span>
      )}
      <span>{formatKcal(kcal.perServing)}</span>
      {!kcal.isComplete && (
        <span className="sr-only">
          , щонайменше — невідома калорійність: {unknownNames}
        </span>
      )}
      {showSource && kcal.source === 'override' && (
        <span className="text-xs text-muted-foreground">(вказано вручну)</span>
      )}
    </span>
  );
}
