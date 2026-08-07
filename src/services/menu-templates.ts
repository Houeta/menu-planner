import { and, desc, eq, inArray, ne } from 'drizzle-orm';
import { z } from 'zod';

import { getDb } from '@/db/client';
import {
  menuTemplateSlots,
  menuTemplates,
  type MenuTemplateRow,
  type MenuTemplateSlotRow,
} from '@/db/schema';
import {
  WEEK_LENGTH,
  addDays,
  diffInDays,
  startOfWeek,
  type IsoDate,
} from '@/domain/dates';
import { slotKey, type PlannedSlot } from '@/domain/generator/types';
import {
  MEAL_TYPES,
  type MealType,
  type MenuDetail,
  type MenuTemplate,
  type MenuTemplateKind,
  type MenuTemplateSlot,
  type MenuTemplateWithSlots,
} from '@/domain/types';
import { appTimeZone, dateInZone, timestamp } from '@/lib/clock';
import { formatWeekTitle } from '@/lib/labels';
import { generateParamsSchema } from '@/schemas/menu';
import {
  applyMenuTemplateSchema,
  menuTemplateIdSchema,
  renameMenuTemplateSchema,
  saveMenuAsTemplateSchema,
} from '@/schemas/menu-template';
import { InvalidInputError } from './errors';
import { getMenuById, saveMenu, type MenuWithTotals } from './menus';

/**
 * Saved menus: keeping a week so it can be lived through again.
 *
 * Two things share one implementation. A week somebody named and kept on purpose
 * ('saved'), and the copy the app takes of every week that gets approved
 * ('history'). They differ only in where they are listed and in whether they are
 * ever pruned — applying one is the same operation, so it is one code path rather
 * than two that drift.
 *
 * A template stores OFFSETS from Monday, never dates. That is the entire point: it
 * is a shape to drop onto some future week. So the only real logic here is the two
 * conversions — dates to offsets on save, offsets back to dates on apply — and both
 * have to carry the leftovers links across intact. Lose them and a reused week
 * cooks the same pot twice and buys for it twice.
 *
 * This module and `./menus` import each other: a template is built out of a menu and
 * applied by saving one, while `approveMenu` files the week it has just approved.
 * Both directions are ordinary function calls made at request time, so the cycle
 * never touches module initialisation.
 */

/** How many automatic 'history' entries are kept. Older ones are dropped. */
export const MAX_HISTORY_ENTRIES = 12;

/** Dish names a card shows before it falls back to "та ще N". */
const PREVIEW_DISH_LIMIT = 4;

/**
 * Validates and fails the way every other service does.
 *
 * A raw Zod throw would reach a Server Action as an opaque crash page; each schema
 * here carries its own Ukrainian message, so the first issue IS the sentence to show
 * the person.
 */
function parseInput<S extends z.ZodType>(schema: S, value: unknown): z.output<S> {
  const result = schema.safeParse(value);
  if (result.success) return result.data;

  const issue = result.error.issues[0];
  throw new InvalidInputError(issue?.message ?? 'Некоректні дані');
}

function templateNotFound(id: number): InvalidInputError {
  return new InvalidInputError(`Збережене меню #${id} не знайдено`);
}

/** How a template slot refers to another slot of the same template. */
function templateSlotKey(dayOffset: number, mealType: MealType): string {
  return `${dayOffset}|${mealType}`;
}

// --- Reads -----------------------------------------------------------------

export type MenuTemplateSlotView = MenuTemplateSlot & {
  /** `null` for an empty slot, and for one whose dish has since been deleted. */
  readonly dishName: string | null;
};

export type MenuTemplateDetail = MenuTemplate & {
  readonly slots: readonly MenuTemplateSlotView[];
};

export type MenuTemplateSummary = MenuTemplate & {
  /** Calendar date of `createdAt` in the app's timezone, ready to be formatted. */
  readonly savedOn: IsoDate;
  /** Meals the week holds. Empty slots are not counted. */
  readonly mealCount: number;
  /** Of those, the ones eaten as leftovers: cooked once, eaten again. */
  readonly leftoverCount: number;
  /** First few distinct dish names in week order, so the card says something. */
  readonly preview: readonly string[];
  readonly distinctDishCount: number;
};

/** The `with` clause every template read shares. */
const TEMPLATE_WITH = {
  slots: { with: { dish: { columns: { name: true } } } },
} as const;

type TemplateQueryResult = MenuTemplateRow & {
  readonly slots: readonly (MenuTemplateSlotRow & {
    readonly dish: { readonly name: string } | null;
  })[];
};

function mealOrder(mealType: MealType): number {
  return MEAL_TYPES.indexOf(mealType);
}

function hydrateTemplate(row: TemplateQueryResult): MenuTemplateDetail {
  const template: MenuTemplate = row;

  return {
    ...template,
    // Copied before sorting: `sort` is in place, and the query result is not ours.
    slots: [...row.slots]
      .sort(
        (left, right) =>
          left.dayOffset - right.dayOffset ||
          mealOrder(left.mealType) - mealOrder(right.mealType),
      )
      .map((slot) => ({
        dayOffset: slot.dayOffset,
        mealType: slot.mealType,
        dishId: slot.dishId,
        servings: slot.servings,
        coveredByKey: slot.coveredByKey,
        dishName: slot.dish?.name ?? null,
      })),
  };
}

/**
 * Reduces a template to what a list card needs.
 *
 * Done here rather than on the page so the whole list costs ONE relational query:
 * fetching each template's dish names separately is a dozen round trips to render a
 * screen that shows four names per card.
 *
 * `savedOn` is derived in the app's timezone rather than in UTC. A week saved at
 * 01:00 in Kyiv would otherwise be listed under the previous day — precisely the
 * kind of date nobody can reconcile with their own memory.
 */
function summarize(template: MenuTemplateDetail): MenuTemplateSummary {
  const cooked = template.slots.filter((slot) => slot.dishId !== null);
  const names = [
    ...new Set(
      template.slots.flatMap((slot) =>
        slot.coveredByKey === null && slot.dishName !== null ? [slot.dishName] : [],
      ),
    ),
  ];

  return {
    id: template.id,
    name: template.name,
    kind: template.kind,
    sourceWeekStart: template.sourceWeekStart,
    params: template.params,
    createdAt: template.createdAt,
    savedOn: dateInZone(new Date(template.createdAt), appTimeZone()),
    mealCount: cooked.length,
    leftoverCount: cooked.filter((slot) => slot.coveredByKey !== null).length,
    preview: names.slice(0, PREVIEW_DISH_LIMIT),
    distinctDishCount: names.length,
  };
}

export async function listMenuTemplates(): Promise<readonly MenuTemplateSummary[]> {
  const db = await getDb();
  const rows = await db.query.menuTemplates.findMany({
    with: TEMPLATE_WITH,
    orderBy: [desc(menuTemplates.createdAt), desc(menuTemplates.id)],
  });

  return rows.map(hydrateTemplate).map(summarize);
}

export async function getMenuTemplate(id: number): Promise<MenuTemplateDetail | null> {
  const db = await getDb();
  const row = await db.query.menuTemplates.findFirst({
    where: eq(menuTemplates.id, id),
    with: TEMPLATE_WITH,
  });

  return row === undefined ? null : hydrateTemplate(row);
}

async function requireTemplate(id: number): Promise<MenuTemplateDetail> {
  const template = await getMenuTemplate(id);
  if (template === null) throw templateNotFound(id);
  return template;
}

// --- Saving a week ---------------------------------------------------------

/**
 * Dates become offsets from the week's Monday; leftovers links become keys.
 *
 * Slots landing outside the seven days are dropped rather than clamped:
 * `(template_id, day_offset, meal_type)` is unique, so an eighth day would either
 * collide with Monday or record a position no week has. A leftovers link pointing at
 * a dropped slot degrades to "cook it", which is the safe direction — the cost is
 * buying ingredients that were not strictly needed, not a meal with no food.
 */
function toTemplateSlots(menu: MenuDetail): readonly MenuTemplateSlot[] {
  const withinWeek = menu.slots.filter((slot) => {
    const offset = diffInDays(menu.weekStart, slot.date);
    return offset >= 0 && offset < WEEK_LENGTH;
  });

  const keyById = new Map(
    withinWeek.map((slot) => [
      slot.id,
      templateSlotKey(diffInDays(menu.weekStart, slot.date), slot.mealType),
    ]),
  );

  return withinWeek.map((slot) => ({
    dayOffset: diffInDays(menu.weekStart, slot.date),
    mealType: slot.mealType,
    dishId: slot.dishId,
    servings: slot.servings,
    coveredByKey:
      slot.coveredBySlotId === null ? null : keyById.get(slot.coveredBySlotId) ?? null,
  }));
}

async function insertTemplate(
  menu: MenuDetail,
  name: string,
  kind: MenuTemplateKind,
): Promise<MenuTemplate> {
  const slots = toTemplateSlots(menu);
  if (slots.length === 0) {
    throw new InvalidInputError('У цьому меню немає жодного слоту — зберігати нічого');
  }

  const db = await getDb();

  return db.transaction(async (tx) => {
    const [row] = await tx
      .insert(menuTemplates)
      .values({
        name,
        kind,
        sourceWeekStart: menu.weekStart,
        // Stored verbatim, so a week applied months later is rebuilt against the
        // same calorie band and the same weights the original was planned with.
        params: menu.params,
        createdAt: timestamp(),
      })
      .returning();

    if (row === undefined) throw new Error('Insert returned no menu template');

    await tx
      .insert(menuTemplateSlots)
      .values(slots.map((slot) => ({ templateId: row.id, ...slot })));

    return row;
  });
}

/** Keeps a week under a name the person chose. */
export async function saveMenuAsTemplate(
  menuId: number,
  name: string,
  kind: MenuTemplateKind = 'saved',
): Promise<MenuTemplate> {
  const input = parseInput(saveMenuAsTemplateSchema, { menuId, name, kind });

  const menu = await getMenuById(input.menuId);
  if (menu === null) throw new InvalidInputError(`Меню #${input.menuId} не знайдено`);

  return insertTemplate(menu, input.name, input.kind);
}

/**
 * Files a week the moment it is approved.
 *
 * Called by `approveMenu` on the draft → approved transition only, so pressing a
 * still-open inline keyboard a second time records nothing. Any earlier copy of the
 * SAME week is replaced rather than added to: a week that was regenerated and
 * approved again would otherwise leave behind a snapshot of the plan that was thrown
 * away, filed under the dates of the plan that replaced it.
 *
 * The new copy is written BEFORE the old one is removed, so a failure halfway leaves
 * the previous snapshot intact rather than nothing at all.
 */
export async function recordApprovedWeek(menuId: number): Promise<MenuTemplate | null> {
  const menu = await getMenuById(menuId);
  if (menu === null) return null;

  const template = await insertTemplate(menu, formatWeekTitle(menu.weekStart), 'history');

  const db = await getDb();
  await db
    .delete(menuTemplates)
    .where(
      and(
        eq(menuTemplates.kind, 'history'),
        eq(menuTemplates.sourceWeekStart, menu.weekStart),
        ne(menuTemplates.id, template.id),
      ),
    );

  await pruneHistory();
  return template;
}

/**
 * Caps the automatic history.
 *
 * Only 'history' entries are touched. A week somebody named and saved is theirs
 * until they delete it; the copies the app takes on its own must not grow without
 * limit, and three months back is as far as "we liked that one" ever reaches.
 */
export async function pruneHistory(): Promise<number> {
  const db = await getDb();
  const rows = await db
    .select({ id: menuTemplates.id })
    .from(menuTemplates)
    .where(eq(menuTemplates.kind, 'history'))
    .orderBy(desc(menuTemplates.createdAt), desc(menuTemplates.id));

  const stale = rows.slice(MAX_HISTORY_ENTRIES).map((row) => row.id);
  if (stale.length === 0) return 0;

  // Their slots go with them: `menu_template_slots.template_id` is ON DELETE CASCADE.
  await db.delete(menuTemplates).where(inArray(menuTemplates.id, stale));
  return stale.length;
}

// --- Applying a week -------------------------------------------------------

/**
 * Offsets become real dates again, and keys become the generator's slot keys.
 *
 * Everything is locked. Somebody chose this plan deliberately — twice, in fact: once
 * when they saved it and once when they applied it — so a later regeneration of the
 * week must not quietly replace any of it. Same rule `saveManualMenu` applies to a
 * week assembled by hand.
 */
function toPlannedSlots(
  template: MenuTemplateWithSlots,
  weekStart: IsoDate,
): readonly PlannedSlot[] {
  const slotKeyByTemplateKey = new Map(
    template.slots.map((slot) => [
      templateSlotKey(slot.dayOffset, slot.mealType),
      slotKey(addDays(weekStart, slot.dayOffset), slot.mealType),
    ]),
  );

  return template.slots.map((slot) => ({
    date: addDays(weekStart, slot.dayOffset),
    mealType: slot.mealType,
    dishId: slot.dishId,
    servings: slot.servings,
    coveredBySlotKey:
      slot.coveredByKey === null
        ? null
        : slotKeyByTemplateKey.get(slot.coveredByKey) ?? null,
    isLocked: true,
  }));
}

/**
 * Drops a saved week onto a real one.
 *
 * The target week is REPLACED, because `saveMenu` deletes by `week_start` — the UI
 * has to say so before the button is pressed. Slots whose dish has since been
 * deleted from the catalogue apply as empty meals: the week is still mostly what it
 * was, with one hole to fill, which beats refusing to restore it at all.
 */
export async function applyTemplateToWeek(
  templateId: number,
  weekStart: string,
): Promise<MenuWithTotals> {
  const input = parseInput(applyMenuTemplateSchema, { templateId, weekStart });
  const template = await requireTemplate(input.templateId);

  if (template.slots.length === 0) {
    throw new InvalidInputError('У цьому збереженому меню немає жодного слоту');
  }

  // Snapped to Monday: `menus.week_start` is the key `startOfWeek()` looks a week up
  // by, so a Wednesday here would save a week nothing could ever open again.
  const targetWeek = startOfWeek(input.weekStart);
  const params = parseInput(generateParamsSchema, {
    ...template.params,
    weekStart: targetWeek,
  });

  return saveMenu(params, { slots: toPlannedSlots(template, targetWeek) });
}

// --- Housekeeping ----------------------------------------------------------

export async function renameMenuTemplate(
  id: number,
  name: string,
): Promise<MenuTemplate> {
  const input = parseInput(renameMenuTemplateSchema, { id, name });

  const db = await getDb();
  const [row] = await db
    .update(menuTemplates)
    .set({ name: input.name })
    .where(eq(menuTemplates.id, input.id))
    .returning();

  if (row === undefined) throw templateNotFound(input.id);
  return row;
}

export async function deleteMenuTemplate(id: number): Promise<void> {
  const input = parseInput(menuTemplateIdSchema, { id });

  const db = await getDb();
  const [row] = await db
    .delete(menuTemplates)
    .where(eq(menuTemplates.id, input.id))
    .returning({ id: menuTemplates.id });

  if (row === undefined) throw templateNotFound(input.id);
}
