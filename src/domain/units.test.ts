import { describe, expect, it } from 'vitest';

import {
  DEFAULT_DENSITY_G_PER_ML,
  dimensionOfBaseUnit,
  dimensionOfUnit,
  roundTo,
  toBaseUnit,
  toEnergyBasis,
  type ConversionContext,
} from './units';

/**
 * SPEC §4 calls this the cheapest place to catch "30 tbsp of oil instead of
 * 30 ml", so every row of the conversion table and every missing-data path is
 * exercised here.
 */

const onion: ConversionContext = {
  id: 1,
  canonicalName: 'цибуля ріпчаста',
  baseUnit: 'g',
  densityGPerMl: null,
  avgWeightG: 110,
};

const flour: ConversionContext = {
  id: 2,
  canonicalName: 'борошно пшеничне',
  baseUnit: 'g',
  densityGPerMl: 0.53,
  avgWeightG: null,
};

const milk: ConversionContext = {
  id: 3,
  canonicalName: 'молоко',
  baseUnit: 'ml',
  densityGPerMl: 1.03,
  avgWeightG: null,
};

const oil: ConversionContext = {
  id: 4,
  canonicalName: 'олія соняшникова',
  baseUnit: 'ml',
  densityGPerMl: 0.92,
  avgWeightG: null,
};

const egg: ConversionContext = {
  id: 5,
  canonicalName: 'яйце куряче',
  baseUnit: 'pcs',
  densityGPerMl: null,
  avgWeightG: 58,
};

/** A bunch of dill: counted in pieces, with no meaningful average weight. */
const dill: ConversionContext = {
  id: 6,
  canonicalName: 'кріп свіжий',
  baseUnit: 'pcs',
  densityGPerMl: null,
  avgWeightG: null,
};

/** Honey: stored by mass, but recipes give spoons — density is essential. */
const honey: ConversionContext = {
  id: 7,
  canonicalName: 'мед',
  baseUnit: 'g',
  densityGPerMl: 1.42,
  avgWeightG: null,
};

/** Sugar stored by mass with no density recorded — the fallback path. */
const sugar: ConversionContext = {
  id: 8,
  canonicalName: 'цукор',
  baseUnit: 'g',
  densityGPerMl: null,
  avgWeightG: null,
};

/** Sold by weight, but recipes say "one bunch" — pieces cannot be weighed. */
const parsley: ConversionContext = {
  id: 9,
  canonicalName: 'петрушка свіжа',
  baseUnit: 'g',
  densityGPerMl: null,
  avgWeightG: null,
};

describe('dimension lookup', () => {
  it('classifies every recipe unit', () => {
    expect(dimensionOfUnit('g')).toBe('mass');
    expect(dimensionOfUnit('kg')).toBe('mass');
    expect(dimensionOfUnit('pinch')).toBe('mass');
    expect(dimensionOfUnit('ml')).toBe('volume');
    expect(dimensionOfUnit('l')).toBe('volume');
    expect(dimensionOfUnit('tsp')).toBe('volume');
    expect(dimensionOfUnit('tbsp')).toBe('volume');
    expect(dimensionOfUnit('cup')).toBe('volume');
    expect(dimensionOfUnit('pcs')).toBe('count');
  });

  it('classifies every base unit', () => {
    expect(dimensionOfBaseUnit('g')).toBe('mass');
    expect(dimensionOfBaseUnit('ml')).toBe('volume');
    expect(dimensionOfBaseUnit('pcs')).toBe('count');
  });
});

describe('toBaseUnit — same dimension', () => {
  it('keeps grams as grams', () => {
    const result = toBaseUnit(250, 'g', onion);
    expect(result).toEqual({ amount: 250, unit: 'g', warnings: [] });
  });

  it('scales kilograms to grams', () => {
    expect(toBaseUnit(2, 'kg', flour).amount).toBe(2000);
  });

  it('treats a pinch as one gram', () => {
    expect(toBaseUnit(3, 'pinch', sugar).amount).toBe(3);
  });

  it('scales litres to millilitres', () => {
    expect(toBaseUnit(1.5, 'l', milk).amount).toBe(1500);
  });

  it('applies the spoon and cup table', () => {
    expect(toBaseUnit(1, 'tsp', oil).amount).toBe(5);
    expect(toBaseUnit(1, 'tbsp', oil).amount).toBe(15);
    expect(toBaseUnit(1, 'cup', milk).amount).toBe(250);
  });

  it('does not confuse spoons with millilitres', () => {
    // The bug SPEC §4 names explicitly: 30 tbsp is 450 ml, not 30 ml.
    expect(toBaseUnit(30, 'tbsp', oil).amount).toBe(450);
    expect(toBaseUnit(30, 'ml', oil).amount).toBe(30);
  });
});

describe('toBaseUnit — mass and volume', () => {
  it('uses density to convert volume into mass', () => {
    const result = toBaseUnit(1, 'cup', flour);
    expect(result.unit).toBe('g');
    expect(result.amount).toBeCloseTo(132.5, 6);
    expect(result.warnings).toEqual([]);
  });

  it('uses density to convert mass into volume', () => {
    const result = toBaseUnit(100, 'g', oil);
    expect(result.unit).toBe('ml');
    expect(result.amount).toBeCloseTo(100 / 0.92, 6);
  });

  it('converts spoons of honey by density', () => {
    const result = toBaseUnit(2, 'tbsp', honey);
    expect(result.amount).toBeCloseTo(30 * 1.42, 6);
  });

  it('assumes water density and warns when density is missing', () => {
    const result = toBaseUnit(1, 'cup', sugar);
    expect(result.unit).toBe('g');
    expect(result.amount).toBeCloseTo(250 * DEFAULT_DENSITY_G_PER_ML, 6);
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe('assumed_density');
    expect(result.warnings[0]?.ingredientId).toBe(sugar.id);
  });

  it('never throws when density is missing', () => {
    expect(() => toBaseUnit(1, 'l', sugar)).not.toThrow();
  });
});

describe('toBaseUnit — pieces', () => {
  it('converts pieces to grams via avgWeightG', () => {
    const result = toBaseUnit(2, 'pcs', onion);
    expect(result).toEqual({ amount: 220, unit: 'g', warnings: [] });
  });

  it('keeps pieces as pieces when they cannot be weighed', () => {
    // SPEC §4: such an ingredient stays in pcs all the way to the shopping list.
    const result = toBaseUnit(1, 'pcs', parsley);
    expect(result.amount).toBe(1);
    expect(result.unit).toBe('pcs');
    expect(result.warnings).toHaveLength(1);
    expect(result.warnings[0]?.code).toBe('missing_avg_weight');
  });

  it('needs no conversion when the ingredient is already counted in pieces', () => {
    // dill has no avgWeightG, but none is required: base unit is already pcs.
    expect(toBaseUnit(3, 'pcs', dill)).toEqual({ amount: 3, unit: 'pcs', warnings: [] });
  });

  it('converts grams to pieces for a piece-based ingredient', () => {
    const result = toBaseUnit(116, 'g', egg);
    expect(result).toEqual({ amount: 2, unit: 'pcs', warnings: [] });
  });

  it('falls back to the source unit when grams cannot become pieces', () => {
    const result = toBaseUnit(100, 'g', dill);
    expect(result.amount).toBe(100);
    expect(result.unit).toBe('g');
    expect(result.warnings[0]?.code).toBe('missing_avg_weight');
  });

  it('bridges volume to pieces through density and average weight', () => {
    const result = toBaseUnit(58, 'ml', egg);
    // 58 ml -> 58 g at assumed density -> 1 piece, with a density warning.
    expect(result.unit).toBe('pcs');
    expect(result.amount).toBeCloseTo(1, 6);
    expect(result.warnings.map((warning) => warning.code)).toContain('assumed_density');
  });
});

describe('toEnergyBasis', () => {
  it('returns mass for a mass-based ingredient', () => {
    expect(toEnergyBasis(250, 'g', onion)).toEqual({
      amount: 250,
      unit: 'g',
      warnings: [],
    });
  });

  it('resolves pieces to grams so energy can be computed', () => {
    const basis = toEnergyBasis(2, 'pcs', egg);
    expect(basis).not.toBeNull();
    expect(basis?.unit).toBe('g');
    expect(basis?.amount).toBeCloseTo(116, 6);
  });

  it('returns null when pieces cannot be weighed', () => {
    expect(toEnergyBasis(1, 'pcs', dill)).toBeNull();
  });

  it('keeps volume as the basis for a volume-based ingredient', () => {
    expect(toEnergyBasis(200, 'ml', milk)).toEqual({
      amount: 200,
      unit: 'ml',
      warnings: [],
    });
  });

  it('converts mass into volume for a volume-based ingredient', () => {
    const basis = toEnergyBasis(100, 'g', milk);
    expect(basis?.unit).toBe('ml');
    expect(basis?.amount).toBeCloseTo(100 / 1.03, 6);
  });

  it('converts a cup of flour to grams', () => {
    const basis = toEnergyBasis(1, 'cup', flour);
    expect(basis?.unit).toBe('g');
    expect(basis?.amount).toBeCloseTo(132.5, 6);
  });
});

describe('roundTo', () => {
  it('rounds to the requested precision', () => {
    expect(roundTo(1.006, 2)).toBe(1.01);
    expect(roundTo(1.004, 2)).toBe(1);
    expect(roundTo(132.4999, 2)).toBe(132.5);
    expect(roundTo(41.4, 0)).toBe(41);
    expect(roundTo(41.6, 0)).toBe(42);
  });

  it('inherits binary floating-point tie behaviour', () => {
    // 1.005 is stored slightly below the tie, so it rounds down. Documented
    // rather than worked around: grams and kcal do not need decimal-exact
    // half-up rounding, and pretending otherwise would hide the real semantics.
    expect(roundTo(1.005, 2)).toBe(1);
  });

  it('never returns negative zero', () => {
    expect(roundTo(-0.0001, 2)).toBe(0);
    expect(Object.is(roundTo(-0.0001, 2), -0)).toBe(false);
  });
});
