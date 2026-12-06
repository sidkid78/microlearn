'use client';

import { useActionState } from 'react';
import Link from 'next/link';
import { Loader2, Lock, Mail } from 'lucide-react';
import { signUpWithPassword, type AuthActionState } from '@/lib/actions/auth';

interface SignupFormProps {
  redirectTo: string;
  initialError?: string;
  initialMessage?: string;
}

const initialState: AuthActionState = {};

export function SignupForm({
  redirectTo,
  initialError,
  initialMessage,
}: SignupFormProps) {
  const [state, formAction, isPending] = useActionState(
    signUpWithPassword,
    initialState
  );

  const errorMessage = state.error ?? initialError;
  const infoMessage = state.message ?? initialMessage;

  const loginHref =
    redirectTo && redirectTo !== '/'
      ? `/login?redirectTo=${encodeURIComponent(redirectTo)}`
      : '/login';

  return (
    <div className="space-y-5">
      {errorMessage && (
        <div
          role="alert"
          className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300"
        >
          {errorMessage}
        </div>
      )}

      {infoMessage && (
        <div
          role="status"
          className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-300"
        >
          {infoMessage}
        </div>
      )}

      <form action={formAction} className="space-y-4">
        <input type="hidden" name="redirectTo" value={redirectTo} />

        <div className="space-y-1.5">
          <label htmlFor="signup-email" className="block text-sm font-medium text-neutral-300">
            Email
          </label>
          <div className="relative">
            <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
            <input
              id="signup-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
              className="w-full rounded-xl border border-neutral-800 bg-neutral-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-password" className="block text-sm font-medium text-neutral-300">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
            <input
              id="signup-password"
              name="password"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              placeholder="At least 8 characters"
              className="w-full rounded-xl border border-neutral-800 bg-neutral-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="space-y-1.5">
          <label htmlFor="signup-confirm-password" className="block text-sm font-medium text-neutral-300">
            Confirm password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
            <input
              id="signup-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              minLength={8}
              required
              placeholder="Repeat your password"
              className="w-full rounded-xl border border-neutral-800 bg-neutral-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={isPending}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-neutral-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
        >
          {isPending ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              Creating account...
            </>
          ) : (
            'Create account'
          )}
        </button>
      </form>

      <p className="text-center text-sm text-neutral-400">
        Already have an account?{' '}
        <Link href={loginHref} className="font-medium text-amber-400 hover:text-amber-300">
          Sign in
        </Link>
      </p>
    </div>
  );
}
