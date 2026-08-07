import type { Metadata } from 'next';

import { BackLink } from '@/components/back-link';
import { DishForm } from '@/components/dish-form';

export const metadata: Metadata = { title: 'Нова страва' };

export default function NewDishPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 py-6 pb-24 sm:pb-6">
      <header className="flex flex-col gap-2">
        <BackLink href="/dishes">Страви</BackLink>
        <h1 className="font-display text-2xl font-bold tracking-tight">Нова страва</h1>
      </header>

      <DishForm />
    </main>
  );
}
