import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockRevalidatePath,
  mockRedirect,
  mockHeaders,
  mockCreateClient,
  mockCreateServerClient,
} = vi.hoisted(() => ({
  mockRevalidatePath: vi.fn(),
  mockRedirect: vi.fn((url: string) => {
    throw new Error(`NEXT_REDIRECT:${url}`);
  }),
  mockHeaders: vi.fn(async () => new Headers({ origin: 'http://localhost:3000' })),
  mockCreateClient: vi.fn(),
  mockCreateServerClient: vi.fn(),
}));

vi.mock('next/cache', () => ({
  revalidatePath: mockRevalidatePath,
}));

vi.mock('next/navigation', () => ({
  redirect: mockRedirect,
}));

vi.mock('next/headers', () => ({
  headers: mockHeaders,
}));

vi.mock('../src/lib/supabase/server', () => ({
  createClient: mockCreateClient,
}));

vi.mock('@supabase/ssr', () => ({
  createServerClient: mockCreateServerClient,
}));

import { sanitizeRedirectPath } from '../src/lib/auth/redirect';
import {
  signInWithPassword,
  signUpWithPassword,
  signInWithMagicLink,
  signOut,
} from '../src/lib/actions/auth';
import { GET as authCallbackGet } from '../src/app/auth/callback/route';
import { updateSession } from '../src/lib/supabase/middleware';

describe('sanitizeRedirectPath', () => {
  it('returns / for null, undefined, or empty strings', () => {
    expect(sanitizeRedirectPath(null)).toBe('/');
    expect(sanitizeRedirectPath(undefined)).toBe('/');
    expect(sanitizeRedirectPath('')).toBe('/');
    expect(sanitizeRedirectPath('   ')).toBe('/');
  });

  it('rejects open redirects and unsafe paths', () => {
    expect(sanitizeRedirectPath('//evil.com')).toBe('/');
    expect(sanitizeRedirectPath('https://evil.com')).toBe('/');
    expect(sanitizeRedirectPath('/\\evil.com')).toBe('/');
    expect(sanitizeRedirectPath('/foo\\bar')).toBe('/');
    expect(sanitizeRedirectPath('/foo\nbar')).toBe('/');
    expect(sanitizeRedirectPath('dashboard')).toBe('/');
  });

  it('preserves valid relative paths and query strings', () => {
    expect(sanitizeRedirectPath('/')).toBe('/');
    expect(sanitizeRedirectPath('/dashboard')).toBe('/dashboard');
    expect(sanitizeRedirectPath('/settings?tab=billing')).toBe('/settings?tab=billing');
  });
});

describe('Auth Server Actions', () => {
  const mockAuth = {
    signInWithPassword: vi.fn(),
    signUp: vi.fn(),
    signInWithOtp: vi.fn(),
    signOut: vi.fn(),
    exchangeCodeForSession: vi.fn(),
    verifyOtp: vi.fn(),
    getUser: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockResolvedValue({ auth: mockAuth });
    mockHeaders.mockResolvedValue(new Headers({ origin: 'http://localhost:3000' }));
  });

  it('signInWithPassword returns validation error for invalid email', async () => {
    const formData = new FormData();
    formData.set('email', 'not-an-email');
    formData.set('password', 'secret123');

    const result = await signInWithPassword({}, formData);
    expect(result.error).toBeTruthy();
    expect(mockAuth.signInWithPassword).not.toHaveBeenCalled();
  });

  it('signInWithPassword returns Supabase error on failure', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({
      error: { message: 'Invalid login credentials' },
    });

    const formData = new FormData();
    formData.set('email', 'user@example.com');
    formData.set('password', 'wrongpass');

    const result = await signInWithPassword({}, formData);
    expect(result).toEqual({ error: 'Invalid login credentials' });
  });

  it('signInWithPassword revalidates and redirects to sanitized path on success', async () => {
    mockAuth.signInWithPassword.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.set('email', 'user@example.com');
    formData.set('password', 'password123');
    formData.set('redirectTo', '/settings?tab=billing');

    await expect(signInWithPassword({}, formData)).rejects.toThrow(
      'NEXT_REDIRECT:/settings?tab=billing'
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith('/', 'layout');
  });

  it('signUpWithPassword returns confirmation message when no session is returned', async () => {
    mockAuth.signUp.mockResolvedValue({
      data: { session: null },
      error: null,
    });

    const formData = new FormData();
    formData.set('email', 'new@example.com');
    formData.set('password', 'password123');
    formData.set('confirmPassword', 'password123');
    formData.set('redirectTo', '//evil.com');

    const result = await signUpWithPassword({}, formData);
    expect(result).toEqual({ message: 'Check your email to confirm your account.' });
    expect(mockAuth.signUp).toHaveBeenCalledWith({
      email: 'new@example.com',
      password: 'password123',
      options: {
        emailRedirectTo: 'http://localhost:3000/auth/callback?next=%2F',
        // Marks the user as microlearn's in the shared auth.users table.
        data: { app: 'microlearn' },
      },
    });
  });

  it('signUpWithPassword redirects immediately when session is returned', async () => {
    mockAuth.signUp.mockResolvedValue({
      data: { session: { access_token: 'tok' } },
      error: null,
    });

    const formData = new FormData();
    formData.set('email', 'new@example.com');
    formData.set('password', 'password123');
    formData.set('confirmPassword', 'password123');
    formData.set('redirectTo', '/dashboard');

    await expect(signUpWithPassword({}, formData)).rejects.toThrow(
      'NEXT_REDIRECT:/dashboard'
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith('/', 'layout');
  });

  it('signInWithMagicLink sends OTP and returns confirmation message', async () => {
    mockAuth.signInWithOtp.mockResolvedValue({ error: null });

    const formData = new FormData();
    formData.set('email', 'magic@example.com');
    formData.set('redirectTo', '/settings');

    const result = await signInWithMagicLink({}, formData);
    expect(result).toEqual({ message: 'Check your email for your sign-in link.' });
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({
      email: 'magic@example.com',
      options: {
        emailRedirectTo: 'http://localhost:3000/auth/callback?next=%2Fsettings',
        data: { app: 'microlearn' },
      },
    });
  });

  it('signOut signs out, revalidates, and redirects to /login', async () => {
    mockAuth.signOut.mockResolvedValue({ error: null });

    await expect(signOut()).rejects.toThrow('NEXT_REDIRECT:/login');
    expect(mockAuth.signOut).toHaveBeenCalledTimes(1);
    expect(mockRevalidatePath).toHaveBeenCalledWith('/', 'layout');
  });
});

describe('GET /auth/callback', () => {
  const mockAuth = {
    exchangeCodeForSession: vi.fn(),
    verifyOtp: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    mockCreateClient.mockResolvedValue({ auth: mockAuth });
  });

  it('exchanges PKCE code and redirects to sanitized next path', async () => {
    mockAuth.exchangeCodeForSession.mockResolvedValue({ error: null });

    const req = new NextRequest(
      'http://localhost:3000/auth/callback?code=pkce_123&next=/settings?tab=billing'
    );
    const res = await authCallbackGet(req);

    expect(mockAuth.exchangeCodeForSession).toHaveBeenCalledWith('pkce_123');
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(
      'http://localhost:3000/settings?tab=billing'
    );
  });

  it('verifies OTP token_hash and type and sanitizes open redirects to /', async () => {
    mockAuth.verifyOtp.mockResolvedValue({ error: null });

    const req = new NextRequest(
      'http://localhost:3000/auth/callback?token_hash=hash_123&type=magiclink&next=//evil.com'
    );
    const res = await authCallbackGet(req);

    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({
      token_hash: 'hash_123',
      type: 'magiclink',
    });
    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/');
  });

  it('redirects to /login with error when params are missing or invalid', async () => {
    const req = new NextRequest('http://localhost:3000/auth/callback');
    const res = await authCallbackGet(req);

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toContain('/login?error=');
  });
});

describe('updateSession middleware', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('redirects authenticated user on /login to / instead of /feed', async () => {
    mockCreateServerClient.mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } } }),
      },
    });

    const req = new NextRequest('http://localhost:3000/login');
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe('http://localhost:3000/');
  });

  it('redirects authenticated user on /login to sanitized redirectTo', async () => {
    mockCreateServerClient.mockReturnValue({
      auth: {
        getUser: vi.fn().mockResolvedValue({ data: { user: { id: 'user-1' } } }),
      },
    });

    const req = new NextRequest(
      'http://localhost:3000/login?redirectTo=%2Fsettings%3Ftab%3Dbilling'
    );
    const res = await updateSession(req);

    expect(res.status).toBe(307);
    expect(res.headers.get('location')).toBe(
      'http://localhost:3000/settings?tab=billing'
    );
  });
});
