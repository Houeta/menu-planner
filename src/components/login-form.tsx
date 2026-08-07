'use client';

import { useActionState } from 'react';

import { signInAction, type LoginState } from '@/app/login/actions';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/**
 * Choose who you are, then type the shared passphrase (SPEC §10).
 *
 * The identity is a radio group rather than a dropdown because there are two
 * options and both should be visible without a tap. This screen is opened on a
 * phone, half-awake, and the most costly mistake it can invite is signing in as the
 * other person and then rating their dinner as them.
 *
 * Two deliberate choices keep that mistake impossible:
 *
 * - **The radios are uncontrolled and the pill is styled with `peer-checked`.**
 *   Holding the selection in React state and painting from it looked fine and was
 *   wrong: React resets the form when an action settles, so after a mistyped
 *   password the DOM radio snapped back to the first person while the pill still
 *   showed the second — what you saw and what would be submitted disagreed. Styling
 *   straight off `:checked` means the picture cannot drift from the form.
 * - **The fieldset is keyed on the echoed `userId`.** A reset would otherwise put
 *   the choice back to the first person on every failed attempt; remounting with
 *   the right `defaultChecked` restores what was actually picked.
 */

export type LoginCandidate = {
  readonly id: number;
  readonly name: string;
};

/** Lives here rather than beside the action: `'use server'` exports functions only. */
const NO_ERROR: LoginState = { error: null, userId: null };

const PILL =
  'flex min-h-14 items-center justify-center rounded-2xl border border-input ' +
  'px-4 py-3 text-center text-base font-medium text-muted-foreground ' +
  'transition-colors hover:bg-secondary ' +
  'peer-checked:border-primary peer-checked:bg-primary ' +
  'peer-checked:text-primary-foreground ' +
  'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 ' +
  'peer-focus-visible:outline-ring';

export function LoginForm({
  users,
  next,
}: {
  readonly users: readonly LoginCandidate[];
  readonly next: string;
}) {
  const [state, formAction, isPending] = useActionState(signInAction, NO_ERROR);
  const selectedId = state.userId ?? users[0]?.id ?? null;

  return (
    <form action={formAction} className="flex flex-col gap-6">
      <input type="hidden" name="next" value={next} />

      <fieldset key={selectedId ?? 'none'} className="flex flex-col">
        <legend className="mb-3 text-sm font-medium">Хто заходить?</legend>

        <div className="grid grid-cols-2 gap-3">
          {users.map((user) => (
            <label key={user.id} className="cursor-pointer">
              <input
                type="radio"
                name="userId"
                value={user.id}
                defaultChecked={user.id === selectedId}
                className="peer sr-only"
              />
              <span className={PILL}>{user.name}</span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="flex flex-col gap-2">
        <Label htmlFor="passphrase">Пароль</Label>
        <Input
          id="passphrase"
          name="passphrase"
          type="password"
          autoComplete="current-password"
          required
        />
      </div>

      {state.error !== null && (
        <p
          role="alert"
          className="rounded-md bg-destructive/10 p-3 text-sm text-destructive"
        >
          {state.error}
        </p>
      )}

      <Button type="submit" size="lg" disabled={isPending}>
        {isPending ? 'Заходимо…' : 'Увійти'}
      </Button>
    </form>
  );
}
