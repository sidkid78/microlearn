'use client';

import { useActionState, useState } from 'react';
import Link from 'next/link';
import { Loader2, Lock, Mail, Sparkles } from 'lucide-react';
import {
  signInWithMagicLink,
  signInWithPassword,
  type AuthActionState,
} from '@/lib/actions/auth';

interface LoginFormProps {
  redirectTo: string;
  initialError?: string;
  initialMessage?: string;
}

const initialState: AuthActionState = {};

export function LoginForm({
  redirectTo,
  initialError,
  initialMessage,
}: LoginFormProps) {
  const [mode, setMode] = useState<'password' | 'magic-link'>('password');
  const [passwordState, passwordAction, isPasswordPending] = useActionState(
    signInWithPassword,
    initialState
  );
  const [magicState, magicAction, isMagicPending] = useActionState(
    signInWithMagicLink,
    initialState
  );

  const activeState = mode === 'password' ? passwordState : magicState;
  const errorMessage = activeState.error ?? initialError;
  const infoMessage = activeState.message ?? initialMessage;

  const signupHref =
    redirectTo && redirectTo !== '/'
      ? `/signup?redirectTo=${encodeURIComponent(redirectTo)}`
      : '/signup';

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-1 rounded-xl border border-neutral-800 bg-neutral-950 p-1">
        <button
          type="button"
          onClick={() => setMode('password')}
          className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            mode === 'password'
              ? 'bg-neutral-800 text-white'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          Password
        </button>
        <button
          type="button"
          onClick={() => setMode('magic-link')}
          className={`rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
            mode === 'magic-link'
              ? 'bg-neutral-800 text-white'
              : 'text-neutral-400 hover:text-white'
          }`}
        >
          Magic Link
        </button>
      </div>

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

      {mode === 'password' ? (
        <form action={passwordAction} className="space-y-4">
          <input type="hidden" name="redirectTo" value={redirectTo} />

          <div className="space-y-1.5">
            <label htmlFor="login-email" className="block text-sm font-medium text-neutral-300">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input
                id="login-email"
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
            <label htmlFor="login-password" className="block text-sm font-medium text-neutral-300">
              Password
            </label>
            <div className="relative">
              <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input
                id="login-password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                placeholder="••••••••"
                className="w-full rounded-xl border border-neutral-800 bg-neutral-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isPasswordPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-neutral-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isPasswordPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Signing in...
              </>
            ) : (
              'Sign in'
            )}
          </button>
        </form>
      ) : (
        <form action={magicAction} className="space-y-4">
          <input type="hidden" name="redirectTo" value={redirectTo} />

          <div className="space-y-1.5">
            <label htmlFor="magic-email" className="block text-sm font-medium text-neutral-300">
              Email
            </label>
            <div className="relative">
              <Mail className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-500" />
              <input
                id="magic-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                placeholder="you@example.com"
                className="w-full rounded-xl border border-neutral-800 bg-neutral-950 py-2.5 pl-10 pr-3 text-sm text-white placeholder:text-neutral-500 focus:border-amber-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={isMagicPending}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-neutral-950 transition-colors hover:bg-amber-400 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isMagicPending ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                Sending link...
              </>
            ) : (
              <>
                <Sparkles className="h-4 w-4" />
                Send magic link
              </>
            )}
          </button>
        </form>
      )}

      <p className="text-center text-sm text-neutral-400">
        Don&apos;t have an account?{' '}
        <Link href={signupHref} className="font-medium text-amber-400 hover:text-amber-300">
          Create one
        </Link>
      </p>
    </div>
  );
}
