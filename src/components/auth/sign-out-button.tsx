'use client';

import { useTransition } from 'react';
import { Loader2, LogOut } from 'lucide-react';
import { signOut } from '@/lib/actions/auth';

interface SignOutButtonProps {
  className?: string;
  /** Round icon-only button, sized to sit beside the feed's HUD controls. */
  compact?: boolean;
}

const FULL =
  'inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-neutral-900/80 px-3 py-1.5 text-xs font-medium text-neutral-200 backdrop-blur transition-colors hover:border-white/20 hover:bg-neutral-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-60';
const COMPACT =
  'flex h-10 w-10 items-center justify-center rounded-full border border-white/10 bg-black/60 text-neutral-200 shadow-lg backdrop-blur-md transition-transform hover:text-white active:scale-95 disabled:cursor-not-allowed disabled:opacity-60';

export function SignOutButton({ className = '', compact = false }: SignOutButtonProps) {
  const [isPending, startTransition] = useTransition();

  const handleSignOut = () => {
    startTransition(async () => {
      await signOut();
    });
  };

  return (
    <button
      type="button"
      onClick={handleSignOut}
      disabled={isPending}
      aria-label={isPending ? 'Signing out' : 'Sign out'}
      title="Sign out"
      className={`${compact ? COMPACT : FULL} ${className}`}
    >
      {isPending ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <LogOut className={compact ? 'h-4 w-4' : 'h-3.5 w-3.5'} />
      )}
      <span className={compact ? 'sr-only' : undefined}>
        {isPending ? 'Signing out...' : 'Sign out'}
      </span>
    </button>
  );
}
