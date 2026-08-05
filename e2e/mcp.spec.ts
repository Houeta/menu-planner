import { expect, test, type APIRequestContext } from '@playwright/test';

/**
 * MCP acceptance criteria (SPEC §13 M4), exercised over real HTTP.
 *
 * SPEC §12 excludes MCP wrappers from unit testing — they are thin over a tested
 * domain — but the M4 criteria are behavioural, and the one they hinge on is the
 * most valuable guarantee in the project: the AI channel cannot quietly fill the
 * catalogue with duplicate ingredients. That earns a regression test.
 */

const ENDPOINT = '/api/mcp';
const TOKEN = 'e2e-mcp-token';

const HEADERS = {
  'content-type': 'application/json',
  accept: 'application/json, text/event-stream',
  authorization: `Bearer ${TOKEN}`,
};

type ToolOutcome = { readonly isError: boolean; readonly payload: Record<string, unknown> };

async function rpc(
  request: APIRequestContext,
  method: string,
  params: unknown,
): Promise<Record<string, unknown>> {
  const response = await request.post(ENDPOINT, {
    headers: HEADERS,
    data: { jsonrpc: '2.0', id: 1, method, params },
  });

  expect(response.status()).toBe(200);
  return (await response.json()) as Record<string, unknown>;
}

async function callTool(
  request: APIRequestContext,
  name: string,
  args: unknown,
): Promise<ToolOutcome> {
  const body = await rpc(request, 'tools/call', { name, arguments: args });

  const result = body.result as
    | { readonly isError?: boolean; readonly content?: { readonly text?: string }[] }
    | undefined;

  return {
    isError: result?.isError === true,
    payload: JSON.parse(result?.content?.[0]?.text ?? '{}') as Record<string, unknown>,
  };
}

test.describe.configure({ mode: 'serial' });

test('the endpoint refuses requests without a valid bearer token', async ({ request }) => {
  const anonymous = await request.post(ENDPOINT, {
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
  });
  expect(anonymous.status()).toBe(401);

  const wrongToken = await request.post(ENDPOINT, {
    headers: { ...HEADERS, authorization: 'Bearer definitely-not-the-token' },
    data: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
  });
  expect(wrongToken.status()).toBe(401);
});

test('it advertises every SPEC §8 tool', async ({ request }) => {
  const body = await rpc(request, 'tools/list', {});
  const tools = (body.result as { readonly tools: { readonly name: string }[] }).tools;
  const names = tools.map((tool) => tool.name);

  for (const required of [
    'list_ingredients',
    'get_ingredient',
    'create_ingredient',
    'add_ingredient_alias',
    'merge_ingredients',
    'list_dishes',
    'get_dish',
    'create_dish',
    'update_dish',
    'rate_dish',
    'generate_menu',
    'get_menu',
    'replace_slot',
    'get_shopping_list',
  ]) {
    expect(names, `missing tool ${required}`).toContain(required);
  }
});

test('an alias resolves to its canonical ingredient', async ({ request }) => {
  const { isError, payload } = await callTool(request, 'get_ingredient', { name: 'лук' });

  expect(isError).toBe(false);
  expect(payload.found).toBe(true);
  expect((payload.ingredient as { canonical_name: string }).canonical_name).toBe(
    'цибуля ріпчаста',
  );
});

test('creating «томати» when «помідори свіжі» exists returns suggestions, not a row', async ({
  request,
}) => {
  // The headline M4 criterion, and the failure mode that silently ruins the
  // generator's ingredient-overlap scoring.
  const before = await callTool(request, 'list_ingredients', { limit: 100 });
  const countBefore = (before.payload as unknown as unknown[]).length;
  expect(countBefore).toBeGreaterThan(10);

  const { isError, payload } = await callTool(request, 'create_ingredient', {
    canonical_name: 'томати',
    base_unit: 'g',
    category: 'vegetables',
    kcal_per_100: 20,
  });

  expect(isError).toBe(true);
  expect(payload.error).toBe('duplicate_ingredient');

  const suggestions = payload.suggestions as { readonly name: string }[];
  expect(suggestions.map((entry) => entry.name)).toContain('помідори свіжі');
  expect(String(payload.hint)).toContain('add_ingredient_alias');

  // Nothing was written.
  const after = await callTool(request, 'list_ingredients', { limit: 100 });
  expect((after.payload as unknown as unknown[]).length).toBe(countBefore);
});

test('a dish is created in one call from names written as a person would', async ({
  request,
}) => {
  const { isError, payload } = await callTool(request, 'create_dish', {
    name: 'MCP шакшука',
    meal_types: ['breakfast', 'lunch'],
    cook_time_min: 25,
    base_servings: 2,
    ingredients: [
      { name: 'яйця', amount: 4, unit: 'pcs' },
      { name: 'томати в соку', amount: 400, unit: 'g' },
      { name: 'болгарський перець', amount: 150, unit: 'g' },
      { name: 'цибуля', amount: 100, unit: 'g' },
      { name: 'оливкова олія', amount: 2, unit: 'tbsp' },
    ],
  });

  expect(isError).toBe(false);

  // Every alias resolved to its canonical row; nothing new was invented.
  const names = (payload.ingredients as { readonly name: string }[]).map((line) => line.name);
  expect(names).toEqual(
    expect.arrayContaining([
      'яйце куряче',
      'помідори консервовані',
      'перець солодкий',
      'цибуля ріпчаста',
      'олія оливкова',
    ]),
  );
  expect(payload.kcal_per_serving).toBeGreaterThan(0);
});

test('an unresolvable ingredient aborts the whole dish and says how to recover', async ({
  request,
}) => {
  const { isError, payload } = await callTool(request, 'create_dish', {
    name: 'MCP невідоме',
    meal_types: ['dinner'],
    cook_time_min: 10,
    ingredients: [
      { name: 'морква', amount: 100, unit: 'g' },
      { name: 'квіноа', amount: 80, unit: 'g' },
    ],
  });

  expect(isError).toBe(true);
  expect(payload.error).toBe('unknown_ingredients');
  expect((payload.unresolved as { readonly input: string }[])[0]?.input).toBe('квіноа');
  expect(String(payload.hint)).toContain('confirm_new');

  // Atomic: the dish must not exist.
  const lookup = await callTool(request, 'get_dish', { name: 'MCP невідоме' });
  expect(lookup.payload.found).toBe(false);
});

test('two lines resolving to the same ingredient are refused by name', async ({ request }) => {
  const { isError, payload } = await callTool(request, 'create_dish', {
    name: 'MCP дубль',
    meal_types: ['dinner'],
    cook_time_min: 10,
    ingredients: [
      { name: 'помідори', amount: 100, unit: 'g' },
      { name: 'томати', amount: 50, unit: 'g' },
    ],
  });

  expect(isError).toBe(true);
  expect(payload.error).toBe('duplicate_dish_ingredient');
  expect(payload.ingredient).toBe('помідори свіжі');
});

test('a menu can be generated and its shopping list read', async ({ request }) => {
  const generated = await callTool(request, 'generate_menu', {
    week_start: '2026-08-10',
    daily_kcal_min: 1500,
    daily_kcal_max: 2800,
    seed: 20260810,
  });

  expect(generated.isError).toBe(false);
  expect(generated.payload.status).toBe('draft');
  expect((generated.payload.slots as unknown[]).length).toBe(21);

  const menuId = generated.payload.menu_id as number;
  const shopping = await callTool(request, 'get_shopping_list', { menu_id: menuId });

  expect(shopping.isError).toBe(false);
  expect((shopping.payload.buy as unknown[]).length).toBeGreaterThan(0);
});
