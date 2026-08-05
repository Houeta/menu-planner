import { normalizeName } from '@/domain/fuzzy';
import { createDishSchema } from '@/schemas/dish';
import { createIngredientSchema } from '@/schemas/ingredient';
import { createDish, getDishByName } from '@/services/dishes';
import { createIngredient, listIngredients } from '@/services/ingredients';
import { ensureUser, findUserByName } from '@/services/users';
import { closeDb } from '../client';
import { SEED_DISHES } from './dishes';
import { SEED_INGREDIENTS } from './ingredients';

/**
 * Loads the starter catalogue. Run explicitly: `npm run db:seed`.
 *
 * Two properties matter:
 *
 * 1. **Idempotent.** Existing rows are skipped by normalised name, so re-running
 *    after adding entries to the seed files tops up rather than duplicating or
 *    failing on the unique alias index.
 * 2. **Goes through `services/`.** Nothing here writes SQL directly, so seeding
 *    exercises the same validation, the same Zod schemas and the same fuzzy
 *    resolution as the browser form and MCP. A seed script with its own insert
 *    path would be the one place duplicates could still get in.
 *
 * Ingredients are created with `confirmNew: true`: the catalogue deliberately
 * contains near-duplicates such as `помідори свіжі` and `помідори консервовані`,
 * and the seed author is the explicit confirmation SPEC §8 asks for.
 *
 * No ratings are seeded. Those are the household's actual opinions, and inventing
 * them would feed the generator's strongest input with fiction.
 */

type SeedUser = {
  readonly name: string;
  /** Own daily calorie band; the household budget is the sum of these. */
  readonly min: number | null;
  readonly max: number | null;
};

/**
 * The two people this household is for, with the targets they hold to.
 *
 * Bands rather than one shared number, because they are genuinely different: one
 * range and one point. `SEED_USERS` still overrides the names for anyone else
 * setting the app up, in which case the bands are left unset and entered in
 * /settings.
 */
const DEFAULT_USERS: readonly SeedUser[] = [
  { name: 'Богдан', min: 1800, max: 2000 },
  { name: 'Марія', min: 1200, max: 1200 },
];

function seedUsersList(): readonly SeedUser[] {
  const configured = process.env.SEED_USERS?.trim();
  if (configured === undefined || configured.length === 0) return DEFAULT_USERS;

  return configured
    .split(',')
    .map((name) => name.trim())
    .filter((name) => name.length > 0)
    .map((name) => ({ name, min: null, max: null }));
}

type Counters = { created: number; skipped: number };

async function seedUsers(): Promise<Counters> {
  const counters: Counters = { created: 0, skipped: 0 };

  for (const user of seedUsersList()) {
    if ((await findUserByName(user.name)) !== null) {
      counters.skipped += 1;
      continue;
    }
    await ensureUser(user.name, { min: user.min, max: user.max });
    counters.created += 1;
  }

  return counters;
}

async function seedIngredients(): Promise<Counters> {
  const counters: Counters = { created: 0, skipped: 0 };

  const existing = new Set(
    (await listIngredients()).map((ingredient) => normalizeName(ingredient.canonicalName)),
  );

  for (const entry of SEED_INGREDIENTS) {
    if (existing.has(normalizeName(entry.canonicalName))) {
      counters.skipped += 1;
      continue;
    }

    const input = createIngredientSchema.parse({
      canonicalName: entry.canonicalName,
      baseUnit: entry.baseUnit,
      category: entry.category,
      kcalPer100: entry.kcalPer100,
      densityGPerMl: entry.densityGPerMl ?? null,
      avgWeightG: entry.avgWeightG ?? null,
      aliases: entry.aliases ?? [],
      packSizes: entry.packSizes ?? [],
      isPantryStaple: entry.isPantryStaple ?? false,
      shelfLifeDays: entry.shelfLifeDays ?? null,
      confirmNew: true,
    });

    await createIngredient(input);
    counters.created += 1;
  }

  return counters;
}

async function seedDishes(): Promise<Counters> {
  const counters: Counters = { created: 0, skipped: 0 };

  for (const entry of SEED_DISHES) {
    if ((await getDishByName(entry.name)) !== null) {
      counters.skipped += 1;
      continue;
    }

    const input = createDishSchema.parse({
      name: entry.name,
      mealTypes: entry.mealTypes,
      baseServings: entry.baseServings,
      cookTimeMin: entry.cookTimeMin,
      prepAheadHours: entry.prepAheadHours ?? null,
      batchFriendly: entry.batchFriendly ?? false,
      recipeUrl: null,
      notes: entry.notes ?? null,
      kcalOverride: entry.kcalOverride ?? null,
      ingredients: entry.ingredients.map((line) => ({
        name: line.name,
        amount: line.amount,
        unit: line.unit,
        isOptional: line.isOptional ?? false,
        note: line.note ?? null,
      })),
    });

    await createDish(input);
    counters.created += 1;
  }

  return counters;
}

function describe(label: string, counters: Counters): string {
  return `${label}: ${counters.created} created, ${counters.skipped} already present`;
}

async function main(): Promise<void> {
  const users = await seedUsers();
  const ingredients = await seedIngredients();
  const dishes = await seedDishes();

  console.warn(describe('Users', users));
  console.warn(describe('Ingredients', ingredients));
  console.warn(describe('Dishes', dishes));
  console.warn(
    'Seed complete. Rename the placeholder users, or re-seed with ' +
      'SEED_USERS="Ім\'я,Імʼя".',
  );
}

try {
  await main();
} catch (error) {
  console.error('Seed failed:', error);
  process.exitCode = 1;
} finally {
  closeDb();
}
