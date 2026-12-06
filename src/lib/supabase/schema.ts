/**
 * This app shares its Supabase project with other apps, so everything it owns
 * lives in the `microlearn` schema rather than `public` (see
 * supabase/migrations/20250101000000_init.sql).
 *
 * Every client must pass `db: { schema: DB_SCHEMA }`; without it PostgREST
 * resolves `.from('profiles')` to another app's `public.profiles`.
 */
export const DB_SCHEMA = 'microlearn' as const;

/**
 * auth.users is shared too. The signup trigger creates a microlearn profile
 * only for users carrying this marker, so other apps' signups are left alone.
 * Pass it as `options.data` on every call that can create a user.
 */
export const SIGNUP_METADATA = { app: 'microlearn' } as const;
