import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { LoginForm } from '@/components/login-form';
import { isSessionAuthEnabled } from '@/lib/auth';
import { listUsers } from '@/services/users';

export const metadata: Metadata = { title: 'Вхід' };

/** Reads the user list and the session cookie; never prerender it. */
export const dynamic = 'force-dynamic';

type SearchParams = Promise<{ readonly next?: string }>;

export default async function LoginPage({
  searchParams,
}: {
  readonly searchParams: SearchParams;
}) {
  // With no session mode configured there is nothing to log into, and leaving a
  // dead form reachable would only invite doubt about whether it did anything.
  if (!isSessionAuthEnabled()) redirect('/');

  const params = await searchParams;
  const users = await listUsers();

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col justify-center gap-8 px-5 py-10">
      <header className="flex flex-col gap-2 text-center">
        <h1 className="font-display text-3xl font-bold tracking-tight">
          Меню на тиждень
        </h1>
        <p className="text-sm text-muted-foreground">
          Домашній планувальник. Реєстрації немає — тільки ви двоє.
        </p>
      </header>

      <section className="rounded-[28px] bg-card p-6 shadow-md sm:p-8">
        {users.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            У базі ще немає користувачів. Завантажте стартовий набір командою{' '}
            <code>npm run db:seed</code> — після цього тут зʼявиться вибір.
          </p>
        ) : (
          <LoginForm
            users={users.map((user) => ({ id: user.id, name: user.name }))}
            next={params.next ?? '/'}
          />
        )}
      </section>
    </main>
  );
}
