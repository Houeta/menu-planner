'use client';

import { Check, Copy, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { copyToClipboard } from '@/lib/clipboard';
import { cn } from '@/lib/utils';

/**
 * A copy button that says whether it worked.
 *
 * Both halves matter. The old one called `navigator.clipboard` — undefined over
 * plain http — swallowed the exception and reset its own label, so pressing it
 * looked exactly like pressing a decoration. Now the outcome is reported either
 * way: a tick when the text is on the clipboard, a cross with an explanation when
 * the browser refused, so nobody stands in a shop wondering.
 */

const FEEDBACK_MS = 2200;

type Outcome = 'idle' | 'copied' | 'failed';

export type CopyButtonProps = {
  readonly text: string;
  readonly children: React.ReactNode;
  readonly variant?: React.ComponentProps<typeof Button>['variant'];
  readonly size?: React.ComponentProps<typeof Button>['size'];
  readonly className?: string;
};

export function CopyButton({
  text,
  children,
  variant = 'secondary',
  size = 'sm',
  className,
}: CopyButtonProps) {
  const [outcome, setOutcome] = useState<Outcome>('idle');
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // A press followed by an unmount would otherwise set state on a dead component.
  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  function show(next: Outcome): void {
    setOutcome(next);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setOutcome('idle'), FEEDBACK_MS);
  }

  async function press(): Promise<void> {
    show((await copyToClipboard(text)) ? 'copied' : 'failed');
  }

  return (
    <span className="inline-flex items-center gap-2">
      <Button
        type="button"
        variant={variant}
        size={size}
        onClick={() => void press()}
        className={cn(
          'transition-colors',
          outcome === 'copied' && 'bg-primary text-primary-foreground hover:bg-primary',
          className,
        )}
      >
        {outcome === 'copied' && <Check aria-hidden="true" size={16} />}
        {outcome === 'failed' && <X aria-hidden="true" size={16} />}
        {outcome === 'idle' && <Copy aria-hidden="true" size={16} />}
        {children}
      </Button>

      {/* `role=status` so the outcome is announced, not only drawn. */}
      <span
        role="status"
        aria-live="polite"
        className={cn(
          'text-xs transition-opacity duration-200',
          outcome === 'idle' ? 'opacity-0' : 'opacity-100',
          outcome === 'failed' ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        {outcome === 'copied' && 'Скопійовано'}
        {outcome === 'failed' && 'Браузер не дозволив — виділіть текст вручну'}
      </span>
    </span>
  );
}
