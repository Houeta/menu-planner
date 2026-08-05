---
name: menu-planner
description: Conventions for managing the Menu Planner catalogue over MCP — how to name Ukrainian ingredients, which base unit to pick, where calorie data comes from, and the order of tool calls when adding a dish. Read this before calling create_ingredient or create_dish.
---

# Menu Planner — catalogue conventions

This catalogue has one failure mode that matters. If `цибуля`, `лук` and
`цибуля ріпчаста` end up as three rows, the menu generator can no longer find
ingredient overlap between dishes, and the shopping list stops being useful. Nothing
errors; it just quietly gets worse.

The server enforces what it can — it refuses near-duplicates and resolves names
before writing. These conventions cover what it cannot enforce: judgement.

## Naming ingredients

Ukrainian, and specifically:

- **Nominative singular noun**, with any qualifier **after** it:
  `помідори консервовані`, not `консервовані помідори`.
  `олія соняшникова`, not `соняшникова олія`.
- **Canonical name is the precise one**; the loose or foreign word becomes an alias.
  Canonical `цибуля ріпчаста`; aliases `лук`, `цибуля`, `onion`.
- **Do not encode a brand or a pack size in the name.** `молоко`, not
  `молоко Яготинське 2.5% 900 мл`. Pack sizes are their own field.
- **Distinguish products that behave differently.** `помідори свіжі` and
  `помідори консервовані` are two ingredients: different calories, different shelf
  life, not interchangeable in a recipe. But `цибуля жовта` and `цибуля ріпчаста`
  are one ingredient with an alias.

### Apostrophes

`мʼясо`, `говʼядина` — the normaliser strips apostrophes, so `говядина` already
resolves to `говʼядина`. Do **not** add the apostrophe-free spelling as an alias; it
collides with the canonical name and the call will be refused.

## Choosing `base_unit`

| Content | `base_unit` | Also set |
| --- | --- | --- |
| Dry or solid, weighed | `g` | `density_g_per_ml` if recipes use spoons or cups |
| Liquid | `ml` | `density_g_per_ml` |
| Counted, unstable weight | `pcs` | `avg_weight_g` — **required**, or calories cannot be computed |

`pcs` without `avg_weight_g` is legal but degrades the product: that ingredient stays
in pieces all the way into the shopping list and contributes nothing to calories. Use
it only when a weight genuinely makes no sense.

## Calorie data

`kcal_per_100` is per 100 g **or** 100 ml, matching `base_unit`.

1. The packaging of the specific product, when you have it.
2. Otherwise an ordinary reference value.
3. Always the **raw, unprocessed** figure when the dish cooks the ingredient — rice
   is 344, not the ~130 of boiled rice. The recipe amount refers to what you put in.

**Leave it out when you genuinely do not know.** Unknown is a supported state and the
UI says so out loud. Passing `0` silently corrupts every dish and day total that
includes the ingredient, and nothing will flag it.

## Required fields

`canonical_name`, `base_unit`, `category`, and — do not skip these two —
`category` and `is_pantry_staple`.

- `category` drives the order of the shopping list, which follows the walk through
  the shop. A wrong category means a wrong route.
- `is_pantry_staple: true` moves the item to "check at home" instead of "buy". Correct
  for salt, oil, spices, sugar, flour. Wrong for anything you actually run out of.
- `shelf_life_days` matters for perishables. It is what stops the generator from
  buying a bunch of dill for one dish.

## Adding a dish — the order of calls

**Resolve every ingredient first, then write once.**

1. `list_ingredients` with a query for each ingredient in the recipe. Read what comes
   back — a match on an alias is a match.
2. For anything unmatched, decide:
   - Wrong wording for something that exists → `add_ingredient_alias`. This is the
     usual answer for synonyms; no string similarity relates `томати` to `помідори`.
   - Genuinely new product → `create_ingredient`.
3. One `create_dish` with all the lines. It resolves every name before writing
   anything, so a single unrecognised name aborts the whole call — you will not get
   half a dish.

### Reading amounts off a recipe

Use the unit the recipe uses: `г`, `кг`, `мл`, `л`, `ч. л.` (`tsp`), `ст. л.`
(`tbsp`), `скл.` (`cup`), `щіпка` (`pinch`), `шт` (`pcs`). Conversion happens on the
server. Do not convert spoons to millilitres yourself — that is where "30 tbsp of
oil instead of 30 ml" comes from.

Mark garnishes and anything genuinely optional as `is_optional: true`; those are left
out of both the calorie total and the shopping list.

Set `base_servings` to what the recipe actually yields, not to what you plan to eat.
The generator scales it.

`batch_friendly: true` only if it is still good the next day, and it only earns
leftovers planning when `cook_time_min` is above 45 — that combination is what lets
one pot cover three meals.

## When a call is refused

Refusals are structured and tell you how to recover. Read the payload rather than
retrying.

- `unknown_ingredients` — per input, a list of `suggestions` with confidence. Pick
  one, or add an alias, or create the ingredient.
- `similar_ingredient_exists` — a near-duplicate. Use the existing row, or pass
  `confirm_new: true` **only** if it is genuinely a different product.
- `duplicate_ingredient` — the name or alias is already taken; the response names the
  owner.
- `duplicate_dish_ingredient` — two of your lines resolved to the same ingredient
  (`помідори` and `томати`). Merge them into one line.
- `ingredient_in_use` — deletion is refused while a dish uses it. Use
  `merge_ingredients` instead.
- `incompatible_merge` — the two ingredients have different base units, or a dish
  lists both in units that cannot be reconciled.

None of these are transient. Retrying the same call gets the same answer.

## Things not to do

- Do not create an ingredient without searching first.
- Do not pass `confirm_new: true` to get past a refusal you have not read.
- Do not invent ratings. They are the generator's strongest input and they belong to
  the two people who eat the food.
- Do not put a calorie figure in `kcal_override` because the computed one looks off.
  Fix the ingredient data instead; the override exists for dishes whose ingredient
  list cannot express reality, like shop-bought bread.
