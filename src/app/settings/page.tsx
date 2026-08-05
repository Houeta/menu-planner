import type { Metadata } from 'next';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { getEnv } from '@/lib/env';
import { listUsers } from '@/services/users';
import {
  issueLinkCodeFormAction,
  unbindChatFormAction,
  updatePreferencesFormAction,
} from './actions';

export const metadata: Metadata = { title: 'Налаштування' };

/** Reads user state, so it must never be prerendered. */
export const dynamic = 'force-dynamic';

type SearchParams = Promise<{
  readonly code?: string;
  readonly saved?: string;
  readonly unbound?: string;
  readonly error?: string;
}>;

export default async function SettingsPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  const params = await searchParams;
  const users = await listUsers();
  const env = getEnv();

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-1">
        <h1 className="font-display text-2xl font-bold tracking-tight">Налаштування</h1>
        <p className="text-sm text-muted-foreground">
          Час нагадувань і привʼязка Telegram. Час — за {env.APP_TIMEZONE}.
        </p>
      </header>

      {params.error !== undefined && (
        <p className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
          {params.error}
        </p>
      )}
      {params.saved !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">Збережено.</p>
      )}
      {params.unbound !== undefined && (
        <p className="rounded-md bg-primary/10 p-3 text-sm">Чат відвʼязано.</p>
      )}

      {params.code !== undefined && (
        <section className="rounded-xl border border-primary/50 bg-primary/5 p-4">
          <h2 className="font-display text-base font-medium">Код привʼязки</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Надішліть боту <code>/start {params.code}</code> — код одноразовий і діє 15
            хвилин.
          </p>
          <p className="mt-3 select-all font-mono text-2xl font-bold tracking-widest tabular-nums">
            {params.code}
          </p>
        </section>
      )}

      {users.length === 0 ? (
        <section className="rounded-xl border border-dashed border-border bg-muted/40 p-6 text-center">
          <h2 className="font-display text-lg font-medium">Немає користувачів</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Завантажте стартовий набір командою <code>npm run db:seed</code>.
          </p>
        </section>
      ) : (
        users.map((user) => (
          <section key={user.id} className="flex flex-col gap-4 rounded-xl border border-border p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-base font-medium">{user.name}</h2>
              <span className="text-sm text-muted-foreground">
                {user.telegramChatId === null ? 'Telegram не привʼязано' : 'Telegram привʼязано'}
              </span>
            </div>

            <form action={updatePreferencesFormAction} className="flex flex-col gap-4">
              <input type="hidden" name="userId" value={user.id} />

              <div className="grid gap-4 sm:grid-cols-3">
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`breakfast-${user.id}`}>Сніданок</Label>
                  <Input
                    id={`breakfast-${user.id}`}
                    name="notifyBreakfast"
                    type="time"
                    defaultValue={user.notifyBreakfast ?? ''}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`lunch-${user.id}`}>Обід</Label>
                  <Input
                    id={`lunch-${user.id}`}
                    name="notifyLunch"
                    type="time"
                    defaultValue={user.notifyLunch ?? ''}
                  />
                </div>
                <div className="flex flex-col gap-2">
                  <Label htmlFor={`dinner-${user.id}`}>Вечеря</Label>
                  <Input
                    id={`dinner-${user.id}`}
                    name="notifyDinner"
                    type="time"
                    defaultValue={user.notifyDinner ?? ''}
                  />
                </div>
              </div>

              <fieldset className="flex flex-col gap-2">
                <legend className="mb-2 text-sm font-medium">
                  Ккал на день — норма {user.name}
                </legend>
                <div className="grid gap-3 sm:max-w-80 sm:grid-cols-2">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`kcal-min-${user.id}`}>Мінімум</Label>
                    <Input
                      id={`kcal-min-${user.id}`}
                      name="dailyKcalMin"
                      inputMode="numeric"
                      defaultValue={user.dailyKcalMin ?? ''}
                      placeholder="не задано"
                    />
                  </div>
                  <div className="flex flex-col gap-2">
                    <Label htmlFor={`kcal-max-${user.id}`}>Максимум</Label>
                    <Input
                      id={`kcal-max-${user.id}`}
                      name="dailyKcalMax"
                      inputMode="numeric"
                      defaultValue={user.dailyKcalMax ?? ''}
                      placeholder="не задано"
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Це норма однієї людини. Обмеження на день для меню — сума норм усіх,
                  бо готується на всіх з одної каструлі.
                </p>
              </fieldset>

              <p className="text-xs text-muted-foreground">
                Порожнє поле часу означає, що нагадування вимкнене.
              </p>

              <Button type="submit" className="self-start">
                Зберегти
              </Button>
            </form>

            <div className="flex flex-wrap gap-3 border-t border-border pt-4">
              <form action={issueLinkCodeFormAction}>
                <input type="hidden" name="userId" value={user.id} />
                <Button type="submit" variant="secondary" size="sm">
                  {user.telegramChatId === null ? 'Отримати код привʼязки' : 'Новий код'}
                </Button>
              </form>

              {user.telegramChatId !== null && (
                <form action={unbindChatFormAction}>
                  <input type="hidden" name="userId" value={user.id} />
                  <Button type="submit" variant="ghost" size="sm">
                    Відвʼязати Telegram
                  </Button>
                </form>
              )}
            </div>
          </section>
        ))
      )}

      <section className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
        <h2 className="font-display text-base font-medium text-foreground">Розклад</h2>
        <ul className="mt-2 flex flex-col gap-1">
          <li>
            Меню на наступний тиждень: день {env.SCHEDULE_WEEKLY_PLAN_WEEKDAY} о{' '}
            <span className="tabular-nums">{env.SCHEDULE_WEEKLY_PLAN_AT}</span>
          </li>
          <li>
            Нагадування підготувати заздалегідь:{' '}
            <span className="tabular-nums">{env.SCHEDULE_PREP_AHEAD_AT}</span>
          </li>
          <li>Підтверджень потрібно: {env.REQUIRED_APPROVALS}</li>
          <li>Планувальник: {env.CRON_MODE}</li>
        </ul>
        <p className="mt-2 text-xs">Змінюється через env, див. .env.example.</p>
      </section>
    </main>
  );
}
