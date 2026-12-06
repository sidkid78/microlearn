import Link from 'next/link';
import type { ReactNode } from 'react';
import { ArrowLeft, Sparkles } from 'lucide-react';

interface AuthShellProps {
  title: string;
  subtitle: string;
  children: ReactNode;
  showBackLink?: boolean;
}

export function AuthShell({
  title,
  subtitle,
  children,
  showBackLink = true,
}: AuthShellProps) {
  return (
    <main className="min-h-screen w-full bg-neutral-950 text-white flex flex-col items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        {showBackLink && (
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm text-neutral-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Microlearn
          </Link>
        )}

        <div className="rounded-2xl border border-white/10 bg-neutral-900/90 p-6 sm:p-8 shadow-2xl">
          <div className="mb-6 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-400">
              <Sparkles className="h-3.5 w-3.5" />
              Microlearn
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-white">{title}</h1>
            <p className="text-sm text-neutral-400">{subtitle}</p>
          </div>

          {children}
        </div>
      </div>
    </main>
  );
}
