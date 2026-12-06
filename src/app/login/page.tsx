import { AuthShell } from '@/components/auth/auth-shell';
import { LoginForm } from '@/components/auth/login-form';
import { sanitizeRedirectPath } from '@/lib/auth/redirect';

interface LoginPageProps {
  searchParams: Promise<{
    redirectTo?: string;
    error?: string;
    message?: string;
  }>;
}

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const redirectTo = sanitizeRedirectPath(params.redirectTo);

  return (
    <AuthShell
      title="Welcome back"
      subtitle="Sign in with your password or a magic link to continue learning."
    >
      <LoginForm
        redirectTo={redirectTo}
        initialError={params.error}
        initialMessage={params.message}
      />
    </AuthShell>
  );
}
