import type { Metadata } from 'next';
import Link from 'next/link';

import { BackLink } from '@/components/back-link';
import { MenuTemplateList, type WeekOption } from '@/components/menu-template-list';
import { Button } from '@/components/ui/button';
import { WEEK_LENGTH, addDays, startOfWeek, type IsoDate } from '@/domain/dates';
import { today } from '@/lib/clock';
import { formatWeekRange } from '@/lib/labels';
import { MAX_HISTORY_ENTRIES, listMenuTemplates } from '@/services/menu-templates';
import { listMenus } from '@/services/menus';

/**
 * Збережені меню — weeks kept for a second run.
 *
 * This screen exists because a good week is expensive to produce and trivial to lose:
 * one press of «Перескласти» and the arrangement that finally suited everybody is
 * gone. Two lists, one behaviour. «Збережені» are the weeks somebody named on
 * purpose; «Історія» is the copy the app takes of every approved week, so the good
 * one is recoverable even when nobody thought to press save.
 *
 * Applying leaves for `/` rather than reporting success here — the restored week is
 * the confirmation, and it is where the next thing happens anyway.
 */

export const dynamic = 'force-dynamic';

export const metadata: Metadata = { title: 'Збережені меню' };

/** This week plus the next three: as far ahead as anybody plans food. */
const TARGET_WEEK_COUNT = 4;

/** Extra wording for the nearest two options, where "which week" is ambiguous. */
const WEEK_HINTS = ['цей тиждень', 'наступний'] as const;

type SearchParams = Promise<{
  readonly error?: string;
  readonly renamed?: string;
  readonly deleted?: string;
}>;

function buildWeekOptions(
  currentWeek: IsoDate,
  plannedWeeks: ReadonlySet<string>,
): readonly WeekOption[] {
  return Array.from({ length: TARGET_WEEK_COUNT }, (_unused, index) => {
    const weekStart = addDays(currentWeek, index * WEEK_LENGTH);
    const hint = WEEK_HINTS[index];

    return {
      weekStart,
      label:
        hint === undefined
          ? formatWeekRange(weekStart)
          : `${formatWeekRange(weekStart)} (${hint})`,
      // Named here so the warning is concrete: this option costs you a plan.
      isPlanned: plannedWeeks.has(weekStart),
    };
  });
}

export default async function MenusPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const params = await searchParams;
  const [templates, menus] = await Promise.all([listMenuTemplates(), listMenus()]);

  const weekOptions = buildWeekOptions(
    startOfWeek(today()),
    new Set(menus.map((menu) => menu.weekStart)),
  );

  const saved = templates.filter((template) => template.kind === 'saved');
  const history = templates.filter((template) => template.kind === 'history');

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 pb-24 sm:pb-6">
      <BackLink href="/">Тиждень</BackLink>

      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold tracking-tight">
          Збережені меню
        </h1>
        <p className="text-sm text-muted-foreground">
          Тиждень, який вам сподобався, можна повторити — цілком, разом із залишками
          й порціями.
        </p>
      </header>

      {params.error !== undefined && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {params.error}
        </p>
      )}
      {params.renamed !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">Назву змінено.</p>
      )}
      {params.deleted !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">Збережене меню видалено.</p>
      )}

      {templates.length === 0 ? (
        <section className="rounded-lg border border-dashed border-border bg-muted/40 p-6 text-center">
          <h2 className="font-display text-lg font-medium">Тут поки порожньо</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Коли меню на тиждень вам сподобається, натисніть «Зберегти меню» на
            сторінці тижня — і зможете повторити його будь-коли. Кожен затверджений
            тиждень потрапляє сюди й сам.
          </p>
          <Button asChild className="mt-4">
            <Link href="/">До цього тижня</Link>
          </Button>
        </section>
      ) : (
        <>
          <MenuTemplateList
            title="Збережені"
            description="Тижні, які ви залишили навмисно. Вони нікуди не зникнуть."
            items={saved}
            weekOptions={weekOptions}
            emptyText="Поки жодного. Кнопка «Зберегти меню» — на сторінці тижня, поруч із «Перескласти»."
          />

          <MenuTemplateList
            title="Історія"
            description={`Затверджені тижні зберігаються сюди самі. Лишаються останні ${MAX_HISTORY_ENTRIES}.`}
            items={history}
            weekOptions={weekOptions}
            emptyText="Тут зʼявиться кожен тиждень, який ви затвердите."
          />
        </>
      )}
    </main>
  );
}
