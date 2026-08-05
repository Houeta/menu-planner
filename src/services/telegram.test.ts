import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/libsql/migrator';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { closeDb, getDb } from '@/db/client';
import {
  dishIngredients,
  dishes,
  ingredientAliases,
  ingredients,
  menuApprovals,
  menuSlots,
  menus,
  packSizes,
  ratings,
  shoppingChecks,
  users,
} from '@/db/schema';
import { weekDates } from '@/domain/dates';
import { MEAL_TYPES, type GenerateParams } from '@/domain/types';
import type { GenerateResult } from '@/domain/generator/types';
import { resetEnvCache } from '@/lib/env';
import { InvalidInputError } from './errors';
import {
  approveMenu,
  getApprovalState,
  listMenuApprovals,
  revokeApproval,
  saveMenu,
} from './menus';
import {
  bindChatByCode,
  ensureUser,
  findUserByChatId,
  issueLinkCode,
  listBoundUsers,
  unbindChat,
} from './users';

/**
 * The M5 mechanics that live in services: chat binding and approval transitions.
 *
 * SPEC §12 excludes Telegram handlers, and these are not handlers — they are the state
 * machine the handlers drive. Binding decides whose identity a chat carries, and
 * approval decides when a week becomes real, so both are worth pinning down.
 *
 * A real file, not `:memory:` — `@libsql/client` opens a separate connection for
 * `transaction()`, and an in-memory database belongs to one connection (see
 * DECISIONS.md).
 */

const TEST_DB_PATH = join(process.cwd(), 'data', `test-telegram-${process.pid}.db`);
const WEEK_START = '2026-08-10';

function removeTestDatabase(): void {
  for (const suffix of ['', '-journal', '-wal', '-shm']) {
    rmSync(`${TEST_DB_PATH}${suffix}`, { force: true });
  }
}

beforeAll(async () => {
  removeTestDatabase();
  process.env.DATABASE_URL = `file:${TEST_DB_PATH}`;
  resetEnvCache();
  closeDb();

  const db = await getDb();
  await migrate(db, { migrationsFolder: 'src/db/migrations' });
});

afterAll(() => {
  closeDb();
  removeTestDatabase();
  delete process.env.REQUIRED_APPROVALS;
  resetEnvCache();
});

beforeEach(async () => {
  const db = await getDb();
  for (const table of [
    ratings,
    menuApprovals,
    shoppingChecks,
    menuSlots,
    menus,
    dishIngredients,
    dishes,
    ingredientAliases,
    packSizes,
    ingredients,
    users,
  ]) {
    await db.delete(table);
  }
});

afterEach(() => {
  delete process.env.REQUIRED_APPROVALS;
  resetEnvCache();
});

function params(): GenerateParams {
  return {
    weekStart: WEEK_START,
    slots: MEAL_TYPES.map((mealType) => ({ mealType, enabled: true })),
    dailyKcalMin: 1500,
    dailyKcalMax: 2800,
    servingsPerMeal: 2,
    minDaysBetweenRepeats: 7,
    weekdayMaxCookMin: 40,
    allowLeftovers: true,
  };
}

/**
 * An empty week, saved directly.
 *
 * Approval is about menu state, not about dish selection, so the slots carry no dish —
 * that keeps these tests independent of the generator.
 */
function emptyWeek(): GenerateResult {
  return {
    weekStart: WEEK_START,
    slots: weekDates(WEEK_START).flatMap((date) =>
      MEAL_TYPES.map((mealType) => ({
        date,
        mealType,
        dishId: null,
        servings: 2,
        coveredBySlotKey: null,
        isLocked: false,
      })),
    ),
    unfilled: [],
    stats: {
      filledSlots: 0,
      coveredSlots: 0,
      distinctIngredients: 0,
      overlapRatio: 0,
      kcalByDate: new Map(),
      skippedUncomputableDishes: [],
    },
  };
}

// --- Chat binding ----------------------------------------------------------

describe('issueLinkCode', () => {
  it('returns a code with an expiry in the future', async () => {
    const user = await ensureUser('Тест А');
    const { code, expiresAt } = await issueLinkCode(user.id);

    // Five characters, and none of 0/O/1/I: the code is read off a screen and typed
    // into a chat by hand, so the alphabet excludes the pairs that get misread.
    expect(code).toMatch(/^[A-Z2-9]{5}$/);
    expect(code).not.toMatch(/[01OI]/);
    expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
  });

  it('avoids characters that are easy to misread', async () => {
    const user = await ensureUser('Тест А');

    // The code is read off a screen and typed into a chat by hand.
    for (let attempt = 0; attempt < 20; attempt += 1) {
      const { code } = await issueLinkCode(user.id);
      expect(code).not.toMatch(/[01OI]/);
    }
  });

  it('replaces a previous code', async () => {
    const user = await ensureUser('Тест А');
    const first = await issueLinkCode(user.id);
    const second = await issueLinkCode(user.id);

    expect(second.code).not.toBe(first.code);
    await expect(bindChatByCode(first.code, 'chat-a')).rejects.toThrow(InvalidInputError);
  });
});

describe('bindChatByCode', () => {
  it('accepts the code as a person actually types it', async () => {
    // Read off one screen and typed into another: lowercase from a phone keyboard,
    // a stray dash, spaces from a copy-paste. None of these change which code was
    // meant, and rejecting them looks like the code itself was wrong — which is
    // indistinguishable, to the person holding the phone, from the app being broken.
    const user = await ensureUser('Тест неохайний');
    const { code } = await issueLinkCode(user.id);
    const asTyped = ` ${code.slice(0, 2).toLowerCase()}-${code.slice(2)} `;

    const bound = await bindChatByCode(asTyped, 'chat-messy');
    expect(bound.id).toBe(user.id);
    expect(bound.telegramChatId).toBe('chat-messy');
  });

  it('attaches the chat and clears the code', async () => {
    const user = await ensureUser('Тест А');
    const { code } = await issueLinkCode(user.id);

    const bound = await bindChatByCode(code, 'chat-a');
    expect(bound.telegramChatId).toBe('chat-a');
    expect((await findUserByChatId('chat-a'))?.id).toBe(user.id);

    /*
     * Read the row directly: the service returns the domain `User`, which
     * deliberately has no link-code fields, so the code cannot leak through its
     * return type. Clearing it is database state, and that is what is asserted.
     */
    const db = await getDb();
    const [row] = await db.select().from(users).where(eq(users.id, user.id));
    expect(row?.telegramLinkCode).toBeNull();
    expect(row?.telegramLinkCodeExpiresAt).toBeNull();
  });

  it('accepts a lowercase code with surrounding whitespace', async () => {
    const user = await ensureUser('Тест А');
    const { code } = await issueLinkCode(user.id);

    const bound = await bindChatByCode(`  ${code.toLowerCase()} `, 'chat-a');
    expect(bound.id).toBe(user.id);
  });

  it('is single-use', async () => {
    const user = await ensureUser('Тест А');
    const { code } = await issueLinkCode(user.id);

    await bindChatByCode(code, 'chat-a');
    await expect(bindChatByCode(code, 'chat-b')).rejects.toThrow(InvalidInputError);
  });

  it('refuses an expired code', async () => {
    const user = await ensureUser('Тест А');
    const { code } = await issueLinkCode(user.id);

    // Backdate the expiry rather than waiting fifteen minutes.
    const db = await getDb();
    await db
      .update(users)
      .set({ telegramLinkCodeExpiresAt: new Date(Date.now() - 1000).toISOString() })
      .where(eq(users.id, user.id));

    await expect(bindChatByCode(code, 'chat-a')).rejects.toThrow(/протермінований/);
  });

  it('refuses an unknown or empty code', async () => {
    await expect(bindChatByCode('ZZZZZZZZ', 'chat-a')).rejects.toThrow(InvalidInputError);
    await expect(bindChatByCode('   ', 'chat-a')).rejects.toThrow(InvalidInputError);
  });

  it('moves a chat that was bound to somebody else', async () => {
    const first = await ensureUser('Тест А');
    const second = await ensureUser('Тест Б');

    await bindChatByCode((await issueLinkCode(first.id)).code, 'shared-chat');
    await bindChatByCode((await issueLinkCode(second.id)).code, 'shared-chat');

    // A phone changing hands must not leave two users pointing at one chat.
    expect((await findUserByChatId('shared-chat'))?.id).toBe(second.id);
    expect((await listBoundUsers()).map((user) => user.id)).toEqual([second.id]);
  });
});

describe('listBoundUsers', () => {
  it('returns only users reachable over Telegram', async () => {
    const bound = await ensureUser('Тест А');
    await ensureUser('Тест Б');

    await bindChatByCode((await issueLinkCode(bound.id)).code, 'chat-a');

    expect((await listBoundUsers()).map((user) => user.name)).toEqual(['Тест А']);
  });
});

describe('unbindChat', () => {
  it('makes the user unreachable again', async () => {
    const user = await ensureUser('Тест А');
    await bindChatByCode((await issueLinkCode(user.id)).code, 'chat-a');

    await unbindChat(user.id);

    expect(await findUserByChatId('chat-a')).toBeNull();
    expect(await listBoundUsers()).toEqual([]);
  });
});

// --- Approval flow ---------------------------------------------------------

describe('approveMenu', () => {
  it('needs both people by default and only then flips to approved', async () => {
    const first = await ensureUser('Тест А');
    const second = await ensureUser('Тест Б');
    const menu = await saveMenu(params(), emptyWeek());

    const afterFirst = await approveMenu(menu.id, first.id);
    expect(afterFirst.required).toBe(2);
    expect(afterFirst.isApproved).toBe(false);
    expect(afterFirst.menu.status).toBe('draft');

    const afterSecond = await approveMenu(menu.id, second.id);
    expect(afterSecond.isApproved).toBe(true);
    expect(afterSecond.menu.status).toBe('approved');
    expect([...afterSecond.approvedBy].sort()).toEqual([first.id, second.id].sort());
  });

  it('is idempotent for the same person', async () => {
    const user = await ensureUser('Тест А');
    const menu = await saveMenu(params(), emptyWeek());

    await approveMenu(menu.id, user.id);
    const again = await approveMenu(menu.id, user.id);

    // An inline keyboard stays on screen, so a second press is normal.
    expect(again.approvedBy).toEqual([user.id]);
    expect(again.menu.status).toBe('draft');
  });

  it('honours REQUIRED_APPROVALS=1', async () => {
    process.env.REQUIRED_APPROVALS = '1';
    resetEnvCache();

    const user = await ensureUser('Тест А');
    const menu = await saveMenu(params(), emptyWeek());

    const state = await approveMenu(menu.id, user.id);
    expect(state.required).toBe(1);
    expect(state.isApproved).toBe(true);
    expect(state.menu.status).toBe('approved');
  });
});

describe('revokeApproval', () => {
  it('returns an approved menu to draft', async () => {
    const first = await ensureUser('Тест А');
    const second = await ensureUser('Тест Б');
    const menu = await saveMenu(params(), emptyWeek());

    await approveMenu(menu.id, first.id);
    await approveMenu(menu.id, second.id);
    expect((await getApprovalState(menu.id)).menu.status).toBe('approved');

    const state = await revokeApproval(menu.id, second.id);
    expect(state.isApproved).toBe(false);
    expect(state.menu.status).toBe('draft');
    expect(state.approvedBy).toEqual([first.id]);
  });

  it('is harmless when there was no approval', async () => {
    const user = await ensureUser('Тест А');
    const menu = await saveMenu(params(), emptyWeek());

    const state = await revokeApproval(menu.id, user.id);
    expect(state.approvedBy).toEqual([]);
    expect(state.menu.status).toBe('draft');
  });
});

describe('listMenuApprovals', () => {
  it('is empty for a fresh menu', async () => {
    const menu = await saveMenu(params(), emptyWeek());
    expect(await listMenuApprovals(menu.id)).toEqual([]);
  });

  it('drops approvals when the menu is regenerated', async () => {
    const user = await ensureUser('Тест А');
    const menu = await saveMenu(params(), emptyWeek());
    await approveMenu(menu.id, user.id);

    // Saving the same week replaces the menu row; the cascade must clear approvals,
    // or a regenerated week would arrive pre-approved.
    const replaced = await saveMenu(params(), emptyWeek());
    expect(await listMenuApprovals(replaced.id)).toEqual([]);
  });
});
