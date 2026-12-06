import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';

/**
 * Make sure the signed-in user has a microlearn profile.
 *
 * The Supabase project is shared, so a user can arrive here already signed in
 * with an account another app created. The signup trigger deliberately skips
 * those users (it only acts on signups marked as microlearn's), which left
 * them with no profile: checkout then created a Stripe customer it could not
 * save, and the webhook failed with "No profile found matching
 * stripe_customer_id".
 *
 * `microlearn.ensure_profile()` creates the caller's own profile with the
 * same defaults as a fresh signup, and does nothing if one exists. Call this
 * with a *session* client before reading the profile; it acts on auth.uid().
 */
export async function ensureProfile(supabase: SupabaseClient<Database>): Promise<void> {
  const { error } = await supabase.rpc('ensure_profile');
  if (error) {
    throw new Error(`Could not create a microlearn profile: ${error.message}`);
  }
}
