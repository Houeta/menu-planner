'use client';

import { BookmarkPlus, Check, X } from 'lucide-react';
import { useRef, useState, useTransition } from 'react';

import { saveMenuAsTemplateAction } from '@/app/menus/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { MENU_TEMPLATE_NAME_MAX_LENGTH } from '@/schemas/menu-template';

/**
 * "Keep this week", in the week-page header.
 *
 * Two states rather than a dialog: the button alone until it is pressed, then a name
 * field beside it. A week worth keeping is kept on the spot, and a modal for one text
 * field is a lot of ceremony for a header control sitting next to «Перескласти» — the
 * very button that destroys the week somebody liked.
 *
 * The name is prefilled and editable. "Тиждень 3–9 серпня" is a fine default that
 * needs no thought; «Улюблений тиждень» is what gets typed when the week actually
 * meant something, which is the whole reason for saving it.
 *
 * A client component because the outcome has to land next to the field: navigating
 * away from the week to announce that the week was saved is the wrong direction.
 */

type Status =
  | { readonly kind: 'idle' }
  | { readonly kind: 'saved' }
  | { readonly kind: 'failed'; readonly message: string };

export function SaveMenuButton({
  menuId,
  defaultName,
}: {
  readonly menuId: number;
  readonly defaultName: string;
}): React.ReactElement {
  const [isOpen, setIsOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [isPending, startTransition] = useTransition();

  /**
   * A ref, not `isPending`, guards re-entry.
   *
   * Two Enter presses in the same frame — which is what holding the key down
   * produces — both read the `isPending` of the render they were created in, so a
   * check on it lets the second through and files the same week twice. The ref is
   * written synchronously and is the only thing that closes that window.
   */
  const inFlight = useRef(false);

  function save(): void {
    if (inFlight.current || name.trim().length === 0) return;
    inFlight.current = true;

    startTransition(async () => {
      try {
        const result = await saveMenuAsTemplateAction(menuId, name);

        if (!result.ok) {
          setStatus({ kind: 'failed', message: result.error.message });
          return;
        }

        setStatus({ kind: 'saved' });
        setIsOpen(false);
      } finally {
        inFlight.current = false;
      }
    });
  }

  if (!isOpen) {
    return (
      <span className="inline-flex items-center gap-2">
        <Button
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            setStatus({ kind: 'idle' });
            setIsOpen(true);
          }}
        >
          <BookmarkPlus aria-hidden="true" size={16} />
          Зберегти меню
        </Button>
        <StatusNote status={status} />
      </span>
    );
  }

  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Input
        value={name}
        onChange={(event) => setName(event.target.value)}
        // Enter is what a hand does after typing a name into a lone field.
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          save();
        }}
        disabled={isPending}
        maxLength={MENU_TEMPLATE_NAME_MAX_LENGTH}
        aria-label="Назва збереженого меню"
        placeholder="Назва меню"
        className="h-8 w-52"
      />

      <Button
        type="button"
        size="sm"
        onClick={save}
        disabled={isPending || name.trim().length === 0}
      >
        {isPending ? 'Зберігаю…' : 'Зберегти'}
      </Button>

      <Button type="button" size="sm" variant="ghost" onClick={() => setIsOpen(false)}>
        Скасувати
      </Button>

      <StatusNote status={status} />
    </span>
  );
}

/** `role=status` so the outcome is announced, not only drawn. */
function StatusNote({ status }: { readonly status: Status }) {
  if (status.kind === 'idle') return null;

  return (
    <span
      role="status"
      aria-live="polite"
      className={
        status.kind === 'failed'
          ? 'inline-flex items-center gap-1 text-xs text-destructive'
          : 'inline-flex items-center gap-1 text-xs text-muted-foreground'
      }
    >
      {status.kind === 'saved' ? (
        <>
          <Check aria-hidden="true" size={14} />
          Збережено
        </>
      ) : (
        <>
          <X aria-hidden="true" size={14} />
          {status.message}
        </>
      )}
    </span>
  );
}
