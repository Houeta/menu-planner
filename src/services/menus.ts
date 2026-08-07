import { and, eq, inArray, lt, sql } from 'drizzle-orm';

import { getDb } from '@/db/client';
import { DISH_WITH, hydrateDish } from '@/db/hydrate';
import { menuApprovals, menuSlots, menus } from '@/db/schema';
import { startOfWeek, type IsoDate } from '@/domain/dates';
import { generateMenu } from '@/domain/generator';
import { consumedServings } from '@/domain/generator/leftovers';
import { computeDishKcal } from '@/domain/kcal';
import { pickSlotReplacement } from '@/domain/generator/replace';
import { slotKey, type GenerateResult, type PlannedSlot } from '@/domain/generator/types';
import { scoreSlotCandidates, type SlotCandidate } from '@/domain/manual';
import type {
  DishWithIngredients,
  GenerateParams,
  MealType,
  Menu,
  MenuDetail,
  MenuSlotWithDish,
} from '@/domain/types';
import { timestamp } from '@/lib/clock';
import { getEnv } from '@/lib/env';
import { generateParamsSchema } from '@/schemas/menu';
import { listDishesForGenerator } from './dishes';
import { InvalidInputError, dishNotFound } from './errors';
// Mutual import with ./menu-templates: a template is built out of a menu, and an
// approved menu becomes one. Both calls happen at request time, never at import.
import { recordApprovedWeek } from './menu-templates';
import { listRatings } from './ratings';

/**
 * Menu planning.
 *
 * The generator itself is pure; this module is the I/O around it — loading the
 * catalogue and history, persisting a result, and applying single-slot edits.
 */

export type MenuWithTotals = MenuDetail & {
  /** Calories eaten per day, accounting for leftovers. */
  readonly kcalByDate: ReadonlyMap<IsoDate, number>;
};

// --- Reads -----------------------------------------------------------------

function toPlannedSlots(slots: readonly MenuSlotWithDish[]): readonly PlannedSlot[] {
  const keyById = new Map(slots.map((slot) => [slot.id, slotKey(slot.date, slot.mealType)]));

  return slots.map((slot) => ({
    date: slot.date,
    mealType: slot.mealType,
    dishId: slot.dishId,
    servings: slot.servings,
    coveredBySlotKey:
      slot.coveredBySlotId === null ? null : keyById.get(slot.coveredBySlotId) ?? null,
    isLocked: slot.isLocked,
  }));
}

function computeKcalByDate(
  slots: readonly MenuSlotWithDish[],
): ReadonlyMap<IsoDate, number> {
  const planned = toPlannedSlots(slots);
  const perServing = new Map<number, number | null>();
  for (const slot of slots) {
    if (slot.dish === null) continue;
    perServing.set(slot.dish.id, computeDishKcal(slot.dish).perServing);
  }

  const totals = new Map<IsoDate, number>();
  for (const [index, slot] of slots.entries()) {
    const energy = slot.dishId === null ? 0 : perServing.get(slot.dishId) ?? 0;
    const eaten = consumedServings(planned[index]!, planned);
    totals.set(slot.date, (totals.get(slot.date) ?? 0) + energy * eaten);
  }
  return totals;
}

async function loadMenu(
  where: ReturnType<typeof eq>,
): Promise<MenuWithTotals | null> {
  const db = await getDb();
  const row = await db.query.menus.findFirst({
    where,
    with: { slots: { with: { dish: { with: DISH_WITH } } } },
  });
  if (row === undefined) return null;

  const slots: readonly MenuSlotWithDish[] = row.slots
    .map((slot) => ({
      id: slot.id,
      menuId: slot.menuId,
      date: slot.date,
      mealType: slot.mealType,
      dishId: slot.dishId,
      servings: slot.servings,
      coveredBySlotId: slot.coveredBySlotId,
      isLocked: slot.isLocked,
      dish: slot.dish === null ? null : hydrateDish(slot.dish),
    }))
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);

  const menu: Menu = {
    id: row.id,
    weekStart: row.weekStart,
    status: row.status,
    params: row.params,
    createdAt: row.createdAt,
  };

  return { ...menu, slots, kcalByDate: computeKcalByDate(slots) };
}

export async function getMenuById(id: number): Promise<MenuWithTotals | null> {
  return loadMenu(eq(menus.id, id));
}

export async function getMenuByWeek(weekStart: IsoDate): Promise<MenuWithTotals | null> {
  return loadMenu(eq(menus.weekStart, weekStart));
}

/** The menu covering `today`, if one has been planned. */
export async function getCurrentMenu(today: IsoDate): Promise<MenuWithTotals | null> {
  return getMenuByWeek(startOfWeek(today));
}

export async function listMenus(): Promise<readonly Menu[]> {
  const db = await getDb();
  const rows = await db.select().from(menus).orderBy(menus.weekStart);
  return rows;
}

/**
 * Last date each dish was cooked before `weekStart`.
 *
 * Feeds the repeat-spacing constraint, so a dish eaten last Thursday is not
 * planned again on Monday. Only cooked slots count — a leftovers slot is the same
 * cooking session.
 */
async function loadLastUsed(weekStart: IsoDate): Promise<ReadonlyMap<number, IsoDate>> {
  const db = await getDb();
  const rows = await db
    .select({ dishId: menuSlots.dishId, lastDate: sql<string>`max(${menuSlots.date})` })
    .from(menuSlots)
    .where(and(lt(menuSlots.date, weekStart), sql`${menuSlots.coveredBySlotId} is null`))
    .groupBy(menuSlots.dishId);

  const result = new Map<number, IsoDate>();
  for (const row of rows) {
    if (row.dishId === null || row.lastDate === null) continue;
    result.set(row.dishId, row.lastDate);
  }
  return result;
}

// --- Generation ------------------------------------------------------------

export type GenerationContext = {
  readonly dishes: readonly DishWithIngredients[];
  readonly ratings: readonly { readonly dishId: number; readonly score: number }[];
  readonly lastUsedByDishId: ReadonlyMap<number, IsoDate>;
};

async function loadGenerationContext(weekStart: IsoDate): Promise<GenerationContext> {
  const [dishes, ratings, lastUsedByDishId] = await Promise.all([
    listDishesForGenerator(),
    listRatings(),
    loadLastUsed(weekStart),
  ]);
  return { dishes, ratings, lastUsedByDishId };
}

/**
 * Produces a draft WITHOUT saving it, so the preview on `/menu/new` costs nothing
 * and regenerating does not litter the database with abandoned menus.
 */
export async function previewMenu(
  rawParams: unknown,
  seed: number,
): Promise<{ readonly params: GenerateParams; readonly result: GenerateResult }> {
  const params = generateParamsSchema.parse(rawParams);
  const context = await loadGenerationContext(params.weekStart);

  const existing = await getMenuByWeek(params.weekStart);
  const lockedSlots =
    existing === null
      ? []
      : toPlannedSlots(existing.slots).filter((slot) => slot.isLocked);

  return {
    params,
    result: generateMenu({ ...context, params, lockedSlots, seed }),
  };
}

/**
 * Persists a generated week.
 *
 * Slots are inserted first and `covered_by_slot_id` resolved in a second pass:
 * the generator addresses slots by `date|mealType` because row ids do not exist
 * until insert.
 */
export async function saveMenu(
  params: GenerateParams,
  // Only the slots are persisted, so this accepts anything carrying them: a
  // generated `GenerateResult`, or a week someone assembled by hand.
  result: { readonly slots: readonly PlannedSlot[] },
): Promise<MenuWithTotals> {
  const db = await getDb();

  const menuId = await db.transaction(async (tx) => {
    // One menu per week (unique index); regenerating replaces it.
    await tx.delete(menus).where(eq(menus.weekStart, params.weekStart));

    const [menuRow] = await tx
      .insert(menus)
      .values({
        weekStart: params.weekStart,
        status: 'draft',
        params,
        createdAt: timestamp(),
      })
      .returning({ id: menus.id });

    if (menuRow === undefined) throw new Error('Insert returned no menu id');

    const inserted = await tx
      .insert(menuSlots)
      .values(
        result.slots.map((slot) => ({
          menuId: menuRow.id,
          date: slot.date,
          mealType: slot.mealType,
          dishId: slot.dishId,
          servings: slot.servings,
          isLocked: slot.isLocked,
        })),
      )
      .returning({
        id: menuSlots.id,
        date: menuSlots.date,
        mealType: menuSlots.mealType,
      });

    const idByKey = new Map(
      inserted.map((row) => [slotKey(row.date, row.mealType), row.id]),
    );

    for (const slot of result.slots) {
      if (slot.coveredBySlotKey === null) continue;

      const sourceId = idByKey.get(slot.coveredBySlotKey);
      const ownId = idByKey.get(slotKey(slot.date, slot.mealType));
      if (sourceId === undefined || ownId === undefined) continue;

      await tx
        .update(menuSlots)
        .set({ coveredBySlotId: sourceId })
        .where(eq(menuSlots.id, ownId));
    }

    return menuRow.id;
  });

  const saved = await getMenuById(menuId);
  if (saved === null) throw new Error('Menu vanished immediately after saving');
  return saved;
}

// --- Manual assembly (SPEC §7, item 1) -------------------------------------

/**
 * Scored candidates for one slot of a week being assembled by hand.
 *
 * The whole partial week is the context, so choosing a dish immediately changes
 * what is recommended for every other slot — that is the point of showing the
 * score: it steers towards a week that shares ingredients.
 */
export async function listSlotCandidates(
  rawParams: unknown,
  slots: readonly PlannedSlot[],
  date: IsoDate,
  mealType: MealType,
): Promise<readonly SlotCandidate[]> {
  const params = generateParamsSchema.parse(rawParams);
  const context = await loadGenerationContext(params.weekStart);

  return scoreSlotCandidates({
    dishes: context.dishes,
    slots,
    ratings: context.ratings,
    lastUsedByDishId: context.lastUsedByDishId,
    date,
    mealType,
    weekdayMaxCookMin: params.weekdayMaxCookMin,
    minDaysBetweenRepeats: params.minDaysBetweenRepeats,
    weights: params.weights,
  });
}

/**
 * Persists a week the person assembled themselves.
 *
 * Deliberately does NOT re-run the generator or the leftovers pass: these are the
 * choices someone made on purpose, and "improving" them on save would be the app
 * overruling its user. Bento covering, when used, is already expressed in the slots.
 *
 * Every slot is stored locked, so a later regeneration of the same week cannot
 * quietly replace a hand-picked dish.
 */
export async function saveManualMenu(
  rawParams: unknown,
  slots: readonly PlannedSlot[],
): Promise<MenuWithTotals> {
  const params = generateParamsSchema.parse(rawParams);
  const dishIds = new Set((await listDishesForGenerator()).map((dish) => dish.id));

  for (const slot of slots) {
    if (slot.dishId !== null && !dishIds.has(slot.dishId)) {
      throw dishNotFound(slot.dishId);
    }
  }

  return saveMenu(params, {
    slots: slots.map((slot) => ({ ...slot, isLocked: true })),
  });
}

export async function generateAndSaveMenu(
  rawParams: unknown,
  seed: number,
): Promise<MenuWithTotals> {
  const { params, result } = await previewMenu(rawParams, seed);
  return saveMenu(params, result);
}

// --- Single-slot edits -----------------------------------------------------

async function requireMenu(menuId: number): Promise<MenuWithTotals> {
  const menu = await getMenuById(menuId);
  if (menu === null) throw new InvalidInputError(`Меню #${menuId} не знайдено`);
  return menu;
}

function requireSlot(
  menu: MenuWithTotals,
  date: IsoDate,
  mealType: MealType,
): MenuSlotWithDish {
  const slot = menu.slots.find(
    (candidate) => candidate.date === date && candidate.mealType === mealType,
  );
  if (slot === undefined) {
    throw new InvalidInputError(`У меню немає слоту ${date} / ${mealType}`);
  }
  return slot;
}

/**
 * Replaces one slot, leaving the rest of the week alone (SPEC §7).
 *
 * `dishId === null` means "another option": the scorer runs for this slot with
 * every other slot as fixed context.
 */
export async function replaceSlot(
  menuId: number,
  date: IsoDate,
  mealType: MealType,
  dishId: number | null,
  seed: number,
): Promise<MenuWithTotals> {
  const menu = await requireMenu(menuId);
  const slot = requireSlot(menu, date, mealType);

  if (slot.isLocked) {
    throw new InvalidInputError('Слот зафіксовано. Спочатку зніміть фіксацію.');
  }

  let nextDishId = dishId;

  if (nextDishId === null) {
    const context = await loadGenerationContext(menu.weekStart);
    nextDishId = pickSlotReplacement({
      ...context,
      params: menu.params,
      slots: toPlannedSlots(menu.slots),
      date,
      mealType,
      seed,
    });

    if (nextDishId === null) {
      throw new InvalidInputError(
        'Немає жодної страви, яка підходить під обмеження цього слоту.',
      );
    }
  } else {
    const exists = (await listDishesForGenerator()).some(
      (dish) => dish.id === nextDishId,
    );
    if (!exists) throw dishNotFound(nextDishId);
  }

  const db = await getDb();
  await db.transaction(async (tx) => {
    // Anything eating this slot's leftovers is no longer valid.
    await tx
      .update(menuSlots)
      .set({ coveredBySlotId: null })
      .where(eq(menuSlots.coveredBySlotId, slot.id));

    await tx
      .update(menuSlots)
      .set({
        dishId: nextDishId,
        coveredBySlotId: null,
        servings: menu.params.servingsPerMeal,
      })
      .where(eq(menuSlots.id, slot.id));
  });

  return requireMenu(menuId);
}

export async function setSlotLocked(
  menuId: number,
  date: IsoDate,
  mealType: MealType,
  isLocked: boolean,
): Promise<MenuWithTotals> {
  const menu = await requireMenu(menuId);
  const slot = requireSlot(menu, date, mealType);

  const db = await getDb();
  await db.update(menuSlots).set({ isLocked }).where(eq(menuSlots.id, slot.id));

  return requireMenu(menuId);
}

// --- Approval flow (SPEC §9) ----------------------------------------------

export type ApprovalState = {
  readonly menu: MenuWithTotals;
  /** User ids that have confirmed. */
  readonly approvedBy: readonly number[];
  readonly required: number;
  readonly isApproved: boolean;
};

export async function listMenuApprovals(menuId: number): Promise<readonly number[]> {
  const db = await getDb();
  const rows = await db
    .select()
    .from(menuApprovals)
    .where(eq(menuApprovals.menuId, menuId));

  return rows.map((row) => row.userId);
}

function requiredApprovals(): number {
  return getEnv().REQUIRED_APPROVALS;
}

/**
 * Records one person's confirmation and promotes the menu when enough have arrived.
 *
 * Idempotent: an inline keyboard stays on screen, so pressing the button twice is the
 * normal case rather than an error.
 */
export async function approveMenu(menuId: number, userId: number): Promise<ApprovalState> {
  await requireMenu(menuId);
  const db = await getDb();

  await db.insert(menuApprovals).values({ menuId, userId }).onConflictDoNothing();

  const approvedBy = await listMenuApprovals(menuId);
  const required = requiredApprovals();
  const isApproved = approvedBy.length >= required;

  if (isApproved) {
    // Guarded so this only ever moves draft -> approved; an archived menu is left be.
    const promotion = await db
      .update(menus)
      .set({ status: 'approved' })
      .where(and(eq(menus.id, menuId), eq(menus.status, 'draft')));

    // A week both people agreed on is worth keeping, so `/menus` can offer it back
    // months later. Keyed on the promotion having actually happened rather than on
    // `isApproved`, so a second press of a still-open inline keyboard files nothing.
    // Failing to keep the copy must never fail the approval: the confirmation is what
    // the person asked for, the bookkeeping is ours.
    if (promotion.rowsAffected > 0) {
      await recordApprovedWeek(menuId).catch((error: unknown) => {
        console.error('Failed to record approved week in history:', error);
      });
    }
  }

  return { menu: await requireMenu(menuId), approvedBy, required, isApproved };
}

/** Withdraws a confirmation, returning the menu to draft if it had been approved. */
export async function revokeApproval(menuId: number, userId: number): Promise<ApprovalState> {
  await requireMenu(menuId);
  const db = await getDb();

  await db
    .delete(menuApprovals)
    .where(and(eq(menuApprovals.menuId, menuId), eq(menuApprovals.userId, userId)));

  const approvedBy = await listMenuApprovals(menuId);
  const required = requiredApprovals();

  if (approvedBy.length < required) {
    await db
      .update(menus)
      .set({ status: 'draft' })
      .where(and(eq(menus.id, menuId), eq(menus.status, 'approved')));
  }

  return {
    menu: await requireMenu(menuId),
    approvedBy,
    required,
    isApproved: approvedBy.length >= required,
  };
}

export async function getApprovalState(menuId: number): Promise<ApprovalState> {
  const approvedBy = await listMenuApprovals(menuId);
  const required = requiredApprovals();

  return {
    menu: await requireMenu(menuId),
    approvedBy,
    required,
    isApproved: approvedBy.length >= required,
  };
}

/** Clears every leftovers link in a menu; used when the plan is edited heavily. */
export async function clearLeftovers(menuId: number): Promise<MenuWithTotals> {
  const menu = await requireMenu(menuId);
  const db = await getDb();

  const ids = menu.slots.map((slot) => slot.id);
  if (ids.length > 0) {
    await db
      .update(menuSlots)
      .set({ coveredBySlotId: null })
      .where(inArray(menuSlots.id, ids));
  }

  return requireMenu(menuId);
}
