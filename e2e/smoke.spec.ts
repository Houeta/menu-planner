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

/**
 * Typing is the search now — there is no button to press.
 *
 * The submit button still exists for the no-JavaScript path, but it is `sr-only`,
 * so clicking it is not something a sighted person does and not something this test
 * should assert. What matters is that the query reaches the URL, because the results
 * are still rendered on the server from it.
 */
test('the new dish is findable in the catalogue', async ({ page }) => {
  await page.goto('/dishes');
  await page.getByLabel('Пошук страв').fill('смоук');

  await expect(page).toHaveURL(/[?&]q=/);
  await expect(page.getByRole('link', { name: new RegExp(DISH_NAME) })).toBeVisible();
});

test('generate a menu, save it, and open the shopping list', async ({ page }) => {
  await page.goto('/menu/new');

  await page.getByRole('button', { name: 'Скласти меню' }).click();

  // Preview appears without saving anything.
  await expect(page.getByRole('heading', { name: /Прев/ })).toBeVisible({ timeout: 30_000 });
  // The summary panel: the distinct-ingredient count is the number this screen is
  // ultimately judged on, so its presence is what gets asserted.
  await expect(page.getByText('інгредієнтів', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Зберегти меню' }).click();

  // Back on the week grid, with the plan rendered.
  await expect(page.getByRole('heading', { level: 1, name: 'Меню на тиждень' })).toBeVisible();
  // The panel names the day in full — "Сьогодні · середа, 5 серпня" — so this
  // anchors on the prefix. Still level 2: the week's day headings are level 3.
  await expect(
    page.getByRole('heading', { level: 2, name: /^Сьогодні · / }),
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

test('bento mode turns a chosen dinner into the next day’s lunch', async ({ page }) => {
  // Items 3 and 5: the rule is "cook double tonight, reheat tomorrow", so choosing
  // ONE dinner must fill TWO slots — and the lunch must be locked, because editing
  // it independently is exactly what the mode rules out.
  await page.goto('/menu/new');

  await page.getByRole('radio', { name: 'Вручну' }).click();
  await page.locator('input[type="checkbox"]').first().check();

  const days = page.locator('section >> ul > li.rounded-xl');
  await expect(days).toHaveCount(7);

  const monday = days.nth(0);
  const tuesday = days.nth(1);

  // Before anything is chosen, Tuesday's lunch already says where it will come from.
  await expect(tuesday).toContainText('з вечері');
  // ...and it offers no way to fill it by hand: only breakfast and dinner do.
  await expect(tuesday.getByRole('button', { name: '+ вибрати' })).toHaveCount(2);
  // Monday's lunch is the exception — nothing can derive it, so all three are open.
  await expect(monday.getByRole('button', { name: '+ вибрати' })).toHaveCount(3);

  await monday.getByRole('button', { name: '+ вибрати' }).last().click();
  await expect(page.getByText('Рахую, що краще пасує…')).toBeHidden();

  const picker = page.locator('div.border-primary\\/40');
  const chosen = (await picker.locator('ul > li button span.font-medium').first().innerText()).trim();
  await picker.locator('ul > li button').first().click();

  // The same dish now appears twice: cooked on Monday, reheated on Tuesday.
  await expect(monday).toContainText(chosen);
  await expect(tuesday).toContainText(chosen);
  await expect(tuesday).toContainText('розігріти');

  // And the day's calorie bar has appeared for both.
  await expect(tuesday).toContainText('ккал');

  await page.getByRole('button', { name: 'Зберегти меню' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Меню на тиждень' })).toBeVisible();

  // Saved, and the leftovers relationship survived the round trip.
  await expect(page.locator('article').nth(1)).toContainText('залишки');
});
