import type { Metadata } from 'next';

import { BackLink } from '@/components/back-link';
import { MenuGenerator } from '@/components/menu-generator';
import { startOfWeek } from '@/domain/dates';
import { personBandOf } from '@/domain/kcal-targets';
import { today } from '@/lib/clock';
import { pluralizeDishes } from '@/lib/labels';
import { listDishes } from '@/services/dishes';
import { getMenuByWeek } from '@/services/menus';
import { listUsers } from '@/services/users';

export const metadata: Metadata = { title: 'Скласти меню' };

/**
 * Never prerendered.
 *
 * This page reads the catalogue size and whether the week already has a menu.
 * Without this, Next statically renders it at build time, which both requires a
 * database during the build and bakes stale counts into the deployed page.
 */
export const dynamic = 'force-dynamic';

export default async function NewMenuPage() {
  const weekStart = startOfWeek(today());
  const [dishes, existing, users] = await Promise.all([
    listDishes(),
    getMenuByWeek(weekStart),
    listUsers(),
  ]);

  return (
    <main className="mx-auto flex w-full max-w-[1100px] flex-col gap-5 px-4 py-6 pb-24 sm:px-6 sm:pb-8 lg:px-10">
      <header className="flex flex-col gap-1">
        <BackLink href="/" className="mb-2">
          Тиждень
        </BackLink>
        <h1 className="font-display text-2xl font-bold tracking-tight">Скласти меню</h1>
        <p className="text-sm text-muted-foreground">
          {dishes.length === 0
            ? 'Каталог порожній — генератору нічого вибирати.'
            : `${pluralizeDishes(dishes.length)} у каталозі.`}
        </p>
      </header>

      <MenuGenerator
        defaultWeekStart={weekStart}
        dishCount={dishes.length}
        hasExistingMenu={existing !== null}
        people={users.map(personBandOf)}
      />
    </main>
  );
}
