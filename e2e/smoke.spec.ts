import { expect, test } from '@playwright/test';

/**
 * The one end-to-end flow SPEC §12 asks for: add a dish → generate a menu → open
 * the shopping list.
 *
 * Correctness lives in the domain unit tests. This exists to prove the layers are
 * actually wired together — that a Server Action reaches the service, that the
 * service reaches the database, and that the result comes back rendered. It runs
 * on a mobile viewport because that is the primary design target (SPEC §7).
 */

const DISH_NAME = 'E2E смоук страва';

test.describe.configure({ mode: 'serial' });

test('add a dish with autocomplete and live calories', async ({ page }) => {
  await page.goto('/dishes/new');

  await page.getByLabel('Назва страви').fill(DISH_NAME);

  // Autocomplete: type a canonical name from the seed catalogue and pick it.
  const ingredientInput = page.getByLabel('Назва інгредієнта').first();
  await ingredientInput.fill('морква');

  const suggestion = page.getByRole('button', { name: /морква/ }).first();
  await expect(suggestion).toBeVisible();
  await suggestion.click();

  await page.getByLabel('Кількість').first().fill('200');

  // Live calorie preview is computed in the browser by domain/kcal.ts, so it must
  // appear without any navigation.
  await expect(page.getByText(/На порцію:/)).toContainText('ккал');

  await page.getByRole('button', { name: 'Зберегти страву' }).click();

  // Lands on the dish card.
  await expect(page.getByRole('heading', { level: 1, name: DISH_NAME })).toBeVisible();
  await expect(page.getByText('морква')).toBeVisible();
});

test('the new dish is findable in the catalogue', async ({ page }) => {
  await page.goto('/dishes');
  await page.getByLabel('Пошук страв').fill('смоук');
  await page.getByRole('button', { name: 'Знайти' }).click();

  await expect(page.getByRole('link', { name: new RegExp(DISH_NAME) })).toBeVisible();
});

test('generate a menu, save it, and open the shopping list', async ({ page }) => {
  await page.goto('/menu/new');

  await page.getByRole('button', { name: 'Скласти меню' }).click();

  // Preview appears without saving anything.
  await expect(page.getByRole('heading', { name: /Прев/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/різних інгредієнтів/)).toBeVisible();

  await page.getByRole('button', { name: 'Зберегти' }).click();

  // Back on the week grid, with the plan rendered.
  await expect(page.getByRole('heading', { level: 1, name: 'Меню на тиждень' })).toBeVisible();
  // Level 2 and exact: the day heading also carries a "сьогодні" badge.
  await expect(
    page.getByRole('heading', { level: 2, name: 'Сьогодні', exact: true }),
  ).toBeVisible();

  await page.getByRole('link', { name: 'Список покупок' }).click();

  await expect(page.getByRole('heading', { level: 1, name: 'Список покупок' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Купити' })).toBeVisible();
  await expect(page.getByText(/Куплено \d+ з \d+/)).toBeVisible();
});

test('ticking an item persists across a reload', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('link', { name: 'Список покупок' }).click();

  const firstCheckbox = page.getByRole('checkbox').first();
  await firstCheckbox.check();
  await expect(firstCheckbox).toBeChecked();

  // The tick is stored in shopping_checks so both people see the same progress.
  await page.reload();
  await expect(page.getByRole('checkbox').first()).toBeChecked();
});

test('replacing one slot leaves the rest of the week alone', async ({ page }) => {
  await page.goto('/');

  const slotNames = await page.locator('article ul li a[href^="/dishes/"]').allInnerTexts();
  expect(slotNames.length).toBeGreaterThan(0);

  await page.getByRole('button', { name: 'Інший варіант' }).first().click();
  await expect(page.getByRole('heading', { level: 1, name: 'Меню на тиждень' })).toBeVisible();

  const afterNames = await page.locator('article ul li a[href^="/dishes/"]').allInnerTexts();

  // Same number of planned slots; at most a couple changed, not the whole week.
  expect(afterNames.length).toBe(slotNames.length);
  const changed = afterNames.filter((name, index) => name !== slotNames[index]).length;
  expect(changed).toBeLessThan(slotNames.length);
});
