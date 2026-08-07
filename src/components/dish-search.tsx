'use client';

import { Loader2, Search } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition } from 'react';

import { Button } from '@/components/ui/button';
import type { MealType } from '@/domain/types';

/**
 * The dish search field, searching as you type.
 *
 * Pressing a button to search a catalogue of a few dozen dishes was a step too
 * many, so typing now drives the results directly. What it does NOT do is filter
 * on the client: the query goes into the URL with `router.replace`, the page stays
 * a Server Component, and the result is still a link you can send to someone. The
 * enclosing `<form method="get">` is kept for exactly that reason — with
 * JavaScript off, or with a keyboard on Enter, the browser submits it the old way
 * and lands on the same URL this component would have produced.
 *
 * Below `MIN_QUERY_LENGTH` the query is dropped rather than applied. One or two
 * Cyrillic letters match nearly everything through the fuzzy pass, so a half-typed
 * word would flash a meaningless list; showing the whole catalogue until the query
 * means something is calmer, and the hint under the field says so.
 */

const DEBOUNCE_MS = 250;
const MIN_QUERY_LENGTH = 3;

function buildHref(
  query: string,
  mealType: MealType | undefined,
  includeArchived: boolean,
): string {
  const params = new URLSearchParams();
  if (query.length > 0) params.set('q', query);
  if (mealType !== undefined) params.set('meal', mealType);
  if (includeArchived) params.set('archived', '1');

  return params.size > 0 ? `/dishes?${params.toString()}` : '/dishes';
}

export function DishSearch({
  query,
  mealType,
  includeArchived,
}: {
  /** The query the server actually filtered by — the URL's `q`. */
  readonly query: string;
  readonly mealType?: MealType | undefined;
  readonly includeArchived: boolean;
}) {
  const router = useRouter();
  const [value, setValue] = useState(query);
  const [isPending, startTransition] = useTransition();
  /**
   * The last query this component put into the URL.
   *
   * Without it, `q` disappearing (a filter chip, "Показати всі", the back button)
   * looks identical to the field being ahead of the URL, and the debounce effect
   * would immediately push the stale text back — making those controls do nothing.
   */
  const pushedQuery = useRef(query);
  /**
   * Whether this field has been typed in yet.
   *
   * A link someone shared is not ours to rewrite. Without this, opening
   * `/dishes?q=бо` — a perfectly good two-letter search that the server answers —
   * would immediately be replaced with a bare `/dishes`, because two characters is
   * below the threshold at which typing starts a search.
   */
  const hasTyped = useRef(false);

  useEffect(() => {
    if (query === pushedQuery.current) return;
    // The URL changed from somewhere else; adopt it instead of fighting it.
    pushedQuery.current = query;
    setValue(query);
  }, [query]);

  useEffect(() => {
    if (!hasTyped.current) return;

    const trimmed = value.trim();
    const next = trimmed.length >= MIN_QUERY_LENGTH ? trimmed : '';
    if (next === query) return;

    const timer = setTimeout(() => {
      pushedQuery.current = next;
      startTransition(() => {
        // `replace`, not `push`: typing should not bury the previous page under one
        // history entry per keystroke. `scroll: false` keeps the list where it is.
        router.replace(buildHref(next, mealType, includeArchived), { scroll: false });
      });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timer);
  }, [value, query, mealType, includeArchived, router]);

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-2">
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            size={16}
            className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
          />
          <input
            type="search"
            name="q"
            value={value}
            onChange={(event) => {
              hasTyped.current = true;
              setValue(event.target.value);
            }}
            placeholder="Пошук за назвою"
            aria-label="Пошук страв"
            aria-busy={isPending}
            autoComplete="off"
            className="h-11 w-full rounded-md border border-input bg-transparent pr-10 pl-9 text-base"
          />
          {isPending && (
            <Loader2
              aria-hidden="true"
              size={16}
              className="absolute top-1/2 right-3 -translate-y-1/2 animate-spin text-muted-foreground"
            />
          )}
        </div>

        {/* The no-JavaScript path. Visually hidden rather than removed: it is what
            makes Enter submit the GET form, and it still reaches the keyboard. */}
        <Button type="submit" variant="secondary" className="sr-only focus:not-sr-only">
          Знайти
        </Button>
      </div>

      {/*
        The hint is static, so it must NOT sit in the live region: a screen reader
        would read all sixty characters of it again after every debounced search,
        interrupting whatever was being read. Only the transient part is announced.
      */}
      <p className="text-xs text-muted-foreground">
        Пошук починається від {MIN_QUERY_LENGTH} символів — коротший запит показує всі
        страви.
      </p>
      <span role="status" aria-live="polite" className="sr-only">
        {isPending ? 'Шукаю…' : ''}
      </span>
    </div>
  );
}
