import { AuthShell } from '@/components/auth/auth-shell';
import { SignupForm } from '@/components/auth/signup-form';
import { sanitizeRedirectPath } from '@/lib/auth/redirect';

interface SignupPageProps {
  searchParams: Promise<{
    redirectTo?: string;
    error?: string;
    message?: string;
  }>;
}

export default async function SignupPage({ searchParams }: SignupPageProps) {
  const params = await searchParams;
  const redirectTo = sanitizeRedirectPath(params.redirectTo);

  return (
    <AuthShell
      title="Create your account"
      subtitle="Start your daily Microlearn drops with email and password."
    >
      <SignupForm
        redirectTo={redirectTo}
        initialError={params.error}
        initialMessage={params.message}
      />
    </AuthShell>
  );
}
