/**
 * Unit conversion (SPEC §4).
 *
 * Conversion always runs in one direction: the unit a human typed on a recipe
 * line → the ingredient's `baseUnit`. Values are never converted back for
 * display; the UI shows what the user entered. This module is the cheapest place
 * to catch the classic "30 tbsp of oil instead of 30 ml" bug, so it is fully
 * covered by tests.
 *
 * Missing reference data never throws. It produces a structured warning and the
 * most defensible fallback, because a hard failure here would block saving an
 * otherwise fine dish.
 */

import type { BaseUnit, Ingredient, Unit } from './types';

/** Physical quantity a unit measures. */
export type Dimension = 'mass' | 'volume' | 'count';

/** Assumed density when `densityGPerMl` is missing (SPEC §4: warn, do not fail). */
export const DEFAULT_DENSITY_G_PER_ML = 1.0;

/** Canonical unit each dimension reduces to. */
const CANONICAL_UNIT: Readonly<Record<Dimension, BaseUnit>> = {
  mass: 'g',
  volume: 'ml',
  count: 'pcs',
};

const BASE_UNIT_DIMENSION: Readonly<Record<BaseUnit, Dimension>> = {
  g: 'mass',
  ml: 'volume',
  pcs: 'count',
};

/**
 * The conversion table from SPEC §4, hard-coded on purpose: these are culinary
 * conventions, not configuration.
 */
const UNIT_TABLE: Readonly<Record<Unit, { readonly dimension: Dimension; readonly factor: number }>> = {
  g: { dimension: 'mass', factor: 1 },
  kg: { dimension: 'mass', factor: 1000 },
  ml: { dimension: 'volume', factor: 1 },
  l: { dimension: 'volume', factor: 1000 },
  tsp: { dimension: 'volume', factor: 5 },
  tbsp: { dimension: 'volume', factor: 15 },
  cup: { dimension: 'volume', factor: 250 },
  pinch: { dimension: 'mass', factor: 1 },
  pcs: { dimension: 'count', factor: 1 },
};

export function dimensionOfUnit(unit: Unit): Dimension {
  return UNIT_TABLE[unit].dimension;
}

export function dimensionOfBaseUnit(baseUnit: BaseUnit): Dimension {
  return BASE_UNIT_DIMENSION[baseUnit];
}

/** Only the ingredient fields conversion needs — keeps callers and tests light. */
export type ConversionContext = Pick<
  Ingredient,
  'id' | 'canonicalName' | 'baseUnit' | 'densityGPerMl' | 'avgWeightG'
>;

export type ConversionWarningCode =
  /** Density was required but unknown; DEFAULT_DENSITY_G_PER_ML was assumed. */
  | 'assumed_density'
  /** `avgWeightG` was required but unknown; the amount could not be converted. */
  | 'missing_avg_weight';

export type ConversionWarning = {
  readonly code: ConversionWarningCode;
  readonly ingredientId: number;
  readonly ingredientName: string;
  /** English, developer-facing. UI copy is built from `code`, not from this. */
  readonly message: string;
};

export type Conversion = {
  readonly amount: number;
  /**
   * Unit `amount` is expressed in. Normally the ingredient's `baseUnit`; it
   * differs only when a warning explains why conversion could not complete —
   * e.g. `pcs` with no `avgWeightG` stays `pcs` all the way into the shopping
   * list (SPEC §4).
   */
  readonly unit: BaseUnit;
  readonly warnings: readonly ConversionWarning[];
};

/** Amount expressed on the basis `kcalPer100` is defined against. */
export type EnergyBasis = {
  readonly amount: number;
  /** 'g' or 'ml' — `kcalPer100` means "per 100 of this". */
  readonly unit: 'g' | 'ml';
  readonly warnings: readonly ConversionWarning[];
};

const NO_WARNINGS: readonly ConversionWarning[] = [];

function warn(
  code: ConversionWarningCode,
  ctx: ConversionContext,
  message: string,
): ConversionWarning {
  return { code, ingredientId: ctx.id, ingredientName: ctx.canonicalName, message };
}

type DimensionConversion =
  | { readonly ok: true; readonly value: number; readonly warnings: readonly ConversionWarning[] }
  | { readonly ok: false; readonly warnings: readonly ConversionWarning[] };

/** Resolves density, falling back to water with a warning attached. */
function resolveDensity(ctx: ConversionContext): {
  readonly value: number;
  readonly warnings: readonly ConversionWarning[];
} {
  if (ctx.densityGPerMl !== null && ctx.densityGPerMl > 0) {
    return { value: ctx.densityGPerMl, warnings: NO_WARNINGS };
  }
  return {
    value: DEFAULT_DENSITY_G_PER_ML,
    warnings: [
      warn(
        'assumed_density',
        ctx,
        `densityGPerMl is not set; assuming ${DEFAULT_DENSITY_G_PER_ML} g/ml`,
      ),
    ],
  };
}

/**
 * Converts a value between physical dimensions. `count` is bridged through
 * mass, since a piece is defined by its average weight.
 */
function convertDimension(
  value: number,
  from: Dimension,
  to: Dimension,
  ctx: ConversionContext,
): DimensionConversion {
  if (from === to) return { ok: true, value, warnings: NO_WARNINGS };

  const avgWeightG = ctx.avgWeightG !== null && ctx.avgWeightG > 0 ? ctx.avgWeightG : null;
  const missingAvgWeight: readonly ConversionWarning[] = [
    warn('missing_avg_weight', ctx, 'avgWeightG is not set; cannot convert pieces by weight'),
  ];

  if (from === 'count') {
    if (avgWeightG === null) return { ok: false, warnings: missingAvgWeight };
    const grams = value * avgWeightG;
    if (to === 'mass') return { ok: true, value: grams, warnings: NO_WARNINGS };
    const density = resolveDensity(ctx);
    return { ok: true, value: grams / density.value, warnings: density.warnings };
  }

  if (to === 'count') {
    if (avgWeightG === null) return { ok: false, warnings: missingAvgWeight };
    if (from === 'mass') return { ok: true, value: value / avgWeightG, warnings: NO_WARNINGS };
    const density = resolveDensity(ctx);
    return { ok: true, value: (value * density.value) / avgWeightG, warnings: density.warnings };
  }

  const density = resolveDensity(ctx);
  // mass <-> volume
  const converted = from === 'volume' ? value * density.value : value / density.value;
  return { ok: true, value: converted, warnings: density.warnings };
}

/**
 * Converts a recipe amount into the ingredient's base unit.
 *
 * When conversion is impossible the amount is returned in the source
 * dimension's canonical unit together with a warning, so the value still
 * reaches the shopping list instead of silently becoming zero.
 */
export function toBaseUnit(amount: number, unit: Unit, ctx: ConversionContext): Conversion {
  const spec = UNIT_TABLE[unit];
  const canonicalAmount = amount * spec.factor;
  const target = BASE_UNIT_DIMENSION[ctx.baseUnit];

  const result = convertDimension(canonicalAmount, spec.dimension, target, ctx);
  if (!result.ok) {
    return {
      amount: canonicalAmount,
      unit: CANONICAL_UNIT[spec.dimension],
      warnings: result.warnings,
    };
  }
  return { amount: result.value, unit: ctx.baseUnit, warnings: result.warnings };
}

/**
 * Converts a recipe amount onto the basis `kcalPer100` is defined against.
 *
 * `kcalPer100` is "per 100 g or 100 ml matching baseUnit", so a `pcs`-based
 * ingredient (eggs) must be resolved to grams before its energy can be
 * computed. Returns `null` when that is impossible — the caller must then
 * report the ingredient as unknown rather than assume zero (SPEC §3).
 */
export function toEnergyBasis(
  amount: number,
  unit: Unit,
  ctx: ConversionContext,
): EnergyBasis | null {
  const spec = UNIT_TABLE[unit];
  const canonicalAmount = amount * spec.factor;
  // `pcs` is a counting unit and carries no energy basis of its own; grams do.
  const target: Dimension = ctx.baseUnit === 'ml' ? 'volume' : 'mass';

  const result = convertDimension(canonicalAmount, spec.dimension, target, ctx);
  if (!result.ok) return null;

  return {
    amount: result.value,
    unit: target === 'volume' ? 'ml' : 'g',
    warnings: result.warnings,
  };
}

/** Rounds to `decimals` places, avoiding `-0` and float dust in totals. */
export function roundTo(value: number, decimals = 2): number {
  const factor = 10 ** decimals;
  const rounded = Math.round(value * factor) / factor;
  return rounded === 0 ? 0 : rounded;
}
