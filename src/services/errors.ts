/**
 * Structured service errors.
 *
 * SPEC §8 is specific about the shape of a failed `create_dish`: an error code, a
 * per-input list of unresolved names with scored suggestions, and a hint telling
 * the caller how to recover. That shape is defined HERE, in the service layer,
 * rather than at the MCP boundary — because the browser form and the MCP tool
 * must fail identically. If MCP invented its own error format, the AI channel and
 * the UI would disagree about what a validation failure means, and the AI channel
 * is the one most likely to keep going and pollute the catalogue.
 *
 * `toPayload()` output is what MCP returns verbatim and what Server Actions
 * translate into Ukrainian field errors.
 */

export const SERVICE_ERROR_CODES = [
  'unknown_ingredients',
  'duplicate_ingredient',
  'similar_ingredient_exists',
  'duplicate_alias',
  'ingredient_in_use',
  'ingredient_not_found',
  'incompatible_merge',
  'duplicate_dish',
  'dish_not_found',
  'duplicate_dish_ingredient',
  'user_not_found',
  'invalid_input',
] as const;

export type ServiceErrorCode = (typeof SERVICE_ERROR_CODES)[number];

export type ServiceErrorPayload = {
  readonly error: ServiceErrorCode;
  readonly message: string;
  readonly [key: string]: unknown;
};

export abstract class ServiceError extends Error {
  abstract readonly code: ServiceErrorCode;

  protected constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }

  /** Serialisable form. MCP returns this as-is (SPEC §8). */
  toPayload(): ServiceErrorPayload {
    return { error: this.code, message: this.message };
  }
}

export function isServiceError(error: unknown): error is ServiceError {
  return error instanceof ServiceError;
}

// --- Ingredient resolution -------------------------------------------------

export type IngredientSuggestion = {
  readonly name: string;
  readonly confidence: number;
};

export type UnresolvedIngredient = {
  /** Exactly what the caller wrote. */
  readonly input: string;
  readonly suggestions: readonly IngredientSuggestion[];
};

/**
 * Hint text is Ukrainian because SPEC §8 specifies it that way: it is read
 * alongside Ukrainian ingredient names by whoever — or whatever — is fixing the
 * call. It is runtime message content, not a code comment.
 */
const UNRESOLVED_HINT =
  'Виберіть існуючий інгредієнт, додайте аліас через add_ingredient_alias, ' +
  'або створіть новий з confirm_new: true';

/**
 * One or more ingredient names could not be resolved to catalogue rows.
 *
 * The single most important error in the system: it is what stops a model from
 * silently creating an eighth spelling of "onion" and quietly breaking the
 * generator's ingredient-overlap scoring.
 */
export class UnknownIngredientsError extends ServiceError {
  override readonly code = 'unknown_ingredients' as const;

  constructor(readonly unresolved: readonly UnresolvedIngredient[]) {
    super(
      `Не вдалося розпізнати інгредієнти: ${unresolved
        .map((entry) => entry.input)
        .join(', ')}`,
    );
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      unresolved: this.unresolved,
      hint: UNRESOLVED_HINT,
    };
  }
}

// --- Ingredient writes -----------------------------------------------------

/** The name or one of the aliases already exists, exactly. */
export class DuplicateIngredientError extends ServiceError {
  override readonly code = 'duplicate_ingredient' as const;

  constructor(
    readonly input: string,
    readonly existingName: string,
    readonly existingId: number,
    /**
     * Candidates worth offering alongside the exact hit.
     *
     * SPEC §13 M4 requires that creating `томати` when `помідори свіжі` exists
     * returns SUGGESTIONS. In the seeded catalogue `томати` is an alias, so it
     * lands on this exact-duplicate path rather than the fuzzy one — and this path
     * should still hand back candidates instead of only saying "taken".
     */
    readonly suggestions: readonly IngredientSuggestion[] = [],
  ) {
    super(`Інгредієнт «${input}» вже існує як «${existingName}»`);
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      input: this.input,
      existing: { id: this.existingId, name: this.existingName },
      suggestions: this.suggestions,
      hint: 'Використайте наявний інгредієнт або додайте аліас через add_ingredient_alias',
    };
  }
}

/** A similar name exists; creating anyway requires `confirmNew` (SPEC §8). */
export class SimilarIngredientExistsError extends ServiceError {
  override readonly code = 'similar_ingredient_exists' as const;

  constructor(
    readonly input: string,
    readonly suggestions: readonly IngredientSuggestion[],
  ) {
    super(
      `Схожі інгредієнти вже є: ${suggestions.map((s) => `«${s.name}»`).join(', ')}`,
    );
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      input: this.input,
      suggestions: this.suggestions,
      hint:
        'Використайте існуючий інгредієнт, або передайте confirm_new: true, ' +
        'якщо це справді інший продукт',
    };
  }
}

export class DuplicateAliasError extends ServiceError {
  override readonly code = 'duplicate_alias' as const;

  constructor(
    readonly alias: string,
    readonly ownerName: string,
  ) {
    super(`Аліас «${alias}» вже належить інгредієнту «${ownerName}»`);
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      alias: this.alias,
      owner: this.ownerName,
    };
  }
}

/** Deleting an ingredient used by dishes is forbidden; merge instead (SPEC §3). */
export class IngredientInUseError extends ServiceError {
  override readonly code = 'ingredient_in_use' as const;

  constructor(
    readonly ingredientName: string,
    readonly dishNames: readonly string[],
  ) {
    super(
      `«${ingredientName}» використовується у стравах: ${dishNames.join(', ')}. ` +
        'Видалення заборонене — обʼєднайте інгредієнти замість цього.',
    );
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      ingredient: this.ingredientName,
      dishes: this.dishNames,
      hint: 'Скористайтесь merge_ingredients',
    };
  }
}

/**
 * Two ingredients cannot be merged because their base units differ.
 *
 * Recipe lines keep the unit the user typed, so repointing them at an ingredient
 * with a different `base_unit` would silently reinterpret every amount — `2 pcs`
 * against a gram-based ingredient means something else entirely once the target
 * is millilitre-based.
 */
export class IncompatibleMergeError extends ServiceError {
  override readonly code = 'incompatible_merge' as const;

  constructor(
    readonly fromName: string,
    readonly intoName: string,
    readonly reason: string,
  ) {
    super(`Не можна обʼєднати «${fromName}» з «${intoName}»: ${reason}`);
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      from: this.fromName,
      into: this.intoName,
      reason: this.reason,
    };
  }
}

// --- Dish writes -----------------------------------------------------------

export class DuplicateDishError extends ServiceError {
  override readonly code = 'duplicate_dish' as const;

  // Deliberately not called `name`: that would shadow `Error.name`.
  readonly dishName: string;

  constructor(dishName: string) {
    super(`Страва «${dishName}» вже існує`);
    this.dishName = dishName;
  }

  override toPayload(): ServiceErrorPayload {
    return { error: this.code, message: this.message, dish: this.dishName };
  }
}

/**
 * Two ingredient lines in one dish resolved to the same catalogue row.
 *
 * `dish_ingredients` is keyed on `(dish_id, ingredient_id)`, so this would be a
 * primary-key violation. It happens naturally when a caller writes both
 * `помідори` and `томати`, which are the same thing — hence a named error that
 * says which lines collided rather than a raw SQLite constraint failure.
 */
export class DuplicateDishIngredientError extends ServiceError {
  override readonly code = 'duplicate_dish_ingredient' as const;

  constructor(
    readonly canonicalName: string,
    readonly inputs: readonly string[],
  ) {
    super(
      `«${inputs.join('» і «')}» — це той самий інгредієнт «${canonicalName}». ` +
        'Обʼєднайте ці рядки в один.',
    );
  }

  override toPayload(): ServiceErrorPayload {
    return {
      error: this.code,
      message: this.message,
      ingredient: this.canonicalName,
      inputs: this.inputs,
    };
  }
}

// --- Lookups ---------------------------------------------------------------

export class NotFoundError extends ServiceError {
  override readonly code: ServiceErrorCode;

  constructor(code: 'ingredient_not_found' | 'dish_not_found' | 'user_not_found', label: string) {
    super(label);
    this.code = code;
  }
}

export function ingredientNotFound(reference: string | number): NotFoundError {
  return new NotFoundError('ingredient_not_found', `Інгредієнт «${reference}» не знайдено`);
}

export function dishNotFound(reference: string | number): NotFoundError {
  return new NotFoundError('dish_not_found', `Страву «${reference}» не знайдено`);
}

export function userNotFound(reference: string | number): NotFoundError {
  return new NotFoundError('user_not_found', `Користувача «${reference}» не знайдено`);
}

export class InvalidInputError extends ServiceError {
  override readonly code = 'invalid_input' as const;

  constructor(
    message: string,
    readonly fieldErrors: Readonly<Record<string, readonly string[]>> = {},
  ) {
    super(message);
  }

  override toPayload(): ServiceErrorPayload {
    return { error: this.code, message: this.message, fieldErrors: this.fieldErrors };
  }
}
