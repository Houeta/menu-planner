import {
  applyTemplateFormAction,
  deleteTemplateFormAction,
  renameTemplateFormAction,
} from '@/app/menus/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { formatDayMonthYear, formatWeekRange, plural } from '@/lib/labels';
import { MENU_TEMPLATE_NAME_MAX_LENGTH } from '@/schemas/menu-template';
import type { MenuTemplateSummary } from '@/services/menu-templates';

/**
 * A section of saved weeks, drawn as cards.
 *
 * A Server Component with plain forms, deliberately. Applying a saved menu is the one
 * irreversible thing on this page — it replaces whatever was planned for the chosen
 * week — and it is exactly the sort of button pressed on a phone. Plain `<form>`
 * submissions need no JavaScript at all, and rename hides behind a `<details>`, which
 * is also native.
 *
 * Each card has to answer "is this the week I am thinking of?" before it offers to
 * restore it. Hence the dates it came from and a few dish names, rather than only a
 * title someone typed months ago.
 */

/** One choice in the "apply to which week" select. */
export type WeekOption = {
  /** Monday, 'YYYY-MM-DD'. */
  readonly weekStart: string;
  readonly label: string;
  /** That week already has a menu, which applying will replace. */
  readonly isPlanned: boolean;
};

/**
 * "3 прийоми їжі".
 *
 * Local rather than in `lib/labels`: it is this screen's phrasing, and `plural()` —
 * the part genuinely easy to get wrong — is already shared.
 */
function pluralizeMeals(count: number): string {
  return `${count} ${plural(count, 'прийом їжі', 'прийоми їжі', 'прийомів їжі')}`;
}

export function MenuTemplateList({
  title,
  description,
  items,
  weekOptions,
  emptyText,
}: {
  readonly title: string;
  readonly description: string;
  readonly items: readonly MenuTemplateSummary[];
  readonly weekOptions: readonly WeekOption[];
  readonly emptyText: string;
}) {
  return (
    <section className="flex flex-col gap-3">
      <header className="flex flex-col gap-1">
        <h2 className="font-display text-lg font-medium">{title}</h2>
        <p className="text-sm text-muted-foreground">{description}</p>
      </header>

      {items.length === 0 ? (
        <p className="rounded-xl border border-dashed border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((template) => (
            <MenuTemplateCard
              key={template.id}
              template={template}
              weekOptions={weekOptions}
            />
          ))}
        </ul>
      )}
    </section>
  );
}

function MenuTemplateCard({
  template,
  weekOptions,
}: {
  readonly template: MenuTemplateSummary;
  readonly weekOptions: readonly WeekOption[];
}) {
  const hiddenDishes = template.distinctDishCount - template.preview.length;

  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
      <div className="flex flex-col gap-1">
        <h3 className="font-medium">{template.name}</h3>
        <p className="text-xs text-muted-foreground">
          Збережено {formatDayMonthYear(template.savedOn)} · тиждень{' '}
          {formatWeekRange(template.sourceWeekStart)} ·{' '}
          {pluralizeMeals(template.mealCount)}
          {template.leftoverCount > 0 && `, з них ${template.leftoverCount} із залишків`}
        </p>
      </div>

      {template.preview.length > 0 && (
        <p className="text-sm text-muted-foreground">
          {template.preview.join(', ')}
          {hiddenDishes > 0 && ` та ще ${hiddenDishes}`}
        </p>
      )}

      <form
        action={applyTemplateFormAction}
        className="flex flex-wrap items-end gap-2 border-t border-border pt-3"
      >
        <input type="hidden" name="templateId" value={template.id} />

        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Застосувати на тиждень
          <select
            name="weekStart"
            className="h-9 min-w-56 rounded-md border border-input bg-transparent px-2 text-sm text-foreground"
          >
            {weekOptions.map((option) => (
              <option key={option.weekStart} value={option.weekStart}>
                {option.label}
                {option.isPlanned ? ' — вже заплановано' : ''}
              </option>
            ))}
          </select>
        </label>

        <Button type="submit" size="sm">
          Застосувати
        </Button>
      </form>

      {/* Said before the button is pressed, not after: this is the destructive part. */}
      <p className="text-xs text-muted-foreground">
        Меню обраного тижня буде замінено цим. Слоти застосуються зафіксованими, щоб
        перегенерація їх не стерла.
      </p>

      <div className="flex flex-wrap items-start gap-x-4 gap-y-2 border-t border-border pt-3">
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground underline underline-offset-2 hover:text-foreground">
            Перейменувати
          </summary>

          <form
            action={renameTemplateFormAction}
            className="mt-2 flex flex-wrap items-center gap-2"
          >
            <input type="hidden" name="id" value={template.id} />
            <Input
              name="name"
              defaultValue={template.name}
              maxLength={MENU_TEMPLATE_NAME_MAX_LENGTH}
              required
              aria-label="Нова назва"
              className="h-8 w-52"
            />
            <Button type="submit" size="sm" variant="secondary">
              Зберегти назву
            </Button>
          </form>
        </details>

        <form action={deleteTemplateFormAction}>
          <input type="hidden" name="id" value={template.id} />
          <button
            type="submit"
            className="text-xs text-muted-foreground underline underline-offset-2 hover:text-destructive"
          >
            Видалити
          </button>
        </form>
      </div>
    </li>
  );
}
