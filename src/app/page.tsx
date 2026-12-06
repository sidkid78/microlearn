import Link from 'next/link';
import { Sparkles } from 'lucide-react';
import { createClient } from '@/lib/supabase/server';
import { ensureProfile } from '@/lib/supabase/ensure-profile';
import { getSupabaseAdmin } from '@/lib/supabase/admin';
import { FeedContainer } from '@/components/feed/feed-container';
import { DailyDropLockedCard } from '@/components/feed/daily-drop-locked-card';
import { SignOutButton } from '@/components/auth/sign-out-button';
import { checkUserEntitlements } from '@/lib/billing/entitlements';
import { DELIVERY_SELECT, signDeliveries } from '@/lib/feed/deliveries';

export default async function Home() {
  const sessionClient = await createClient();

  const {
    data: { user },
  } = await sessionClient.auth.getUser();

  // Local development only: adopt a seeded user instead of signing in.
  //
  // There is no auth UI in this project yet, so the home page can only
  // ever render its locked state — which makes the feed impossible to
  // look at while building it. `npm run seed:dev` creates a real user
  // with a real profile, entitlement and deliveries, and this adopts
  // that id.
  //
  // It is NOT a way around the entitlement check: everything below still
  // runs, so a seeded user on a tier without access still sees the
  // locked card. The only thing skipped is proving who you are.
  //
  // Two conditions, both required, so this cannot reach production:
  // NODE_ENV is `production` in any real deployment, and the variable
  // lives in .env.local, which is gitignored.
  const devUserId =
    process.env.NODE_ENV !== 'production' ? process.env.DEV_BYPASS_USER_ID : undefined;

  if (!user && !devUserId) {
    return (
      <main className="min-h-screen w-full bg-neutral-950 text-white flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-md rounded-2xl border border-white/10 bg-neutral-900/90 p-8 text-center shadow-2xl space-y-6">
          <div className="mx-auto inline-flex items-center gap-2 rounded-full border border-amber-500/30 bg-amber-500/10 px-3 py-1 text-xs font-medium text-amber-400">
            <Sparkles className="h-3.5 w-3.5" />
            Microlearn
          </div>

          <div className="space-y-2">
            <h1 className="text-2xl font-semibold tracking-tight text-white">
              Your daily micro-learning drop
            </h1>
            <p className="text-sm text-neutral-400">
              Sign in to watch today&apos;s curated lessons and track your learning streak.
            </p>
          </div>

          <div className="flex flex-col gap-3">
            <Link
              href="/login"
              className="inline-flex w-full items-center justify-center rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-semibold text-neutral-950 transition-colors hover:bg-amber-400"
            >
              Sign in
            </Link>
            <Link
              href="/signup"
              className="inline-flex w-full items-center justify-center rounded-xl border border-white/10 bg-neutral-950 px-4 py-2.5 text-sm font-medium text-neutral-200 transition-colors hover:border-white/20 hover:text-white"
            >
              Create account
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const authOverlay = user ? (
    <div className="fixed right-4 top-4 z-50">
      <SignOutButton />
    </div>
  ) : (
    <div className="fixed right-4 top-4 z-50">
      <Link
        href="/login"
        className="inline-flex items-center rounded-full border border-amber-500/30 bg-neutral-900/80 px-3 py-1.5 text-xs font-medium text-amber-300 backdrop-blur transition-colors hover:border-amber-400/50 hover:text-amber-200"
      >
        Dev bypass · Sign in
      </Link>
    </div>
  );

  const userId = user?.id ?? (devUserId as string);

  // Skipping auth is not enough on its own: every query below runs
  // through RLS, which correctly denies an unauthenticated request. So
  // the bypass path reads with the service-role client — the same one
  // the webhooks and the pipeline already use — while a real session
  // keeps using the session client and stays subject to RLS.
  const supabase = user ? sessionClient : getSupabaseAdmin();

  // A user whose account another app on the shared project created has no
  // microlearn profile yet; give them one before anything reads it.
  if (user) await ensureProfile(sessionClient);

  // Check user entitlements before proceeding with expensive feed data fetching
  const entitlements = await checkUserEntitlements(userId, supabase);

  // Fetch profile to get deliveryHourUtc for fallback or gating UI
  const { data: profile } = await supabase
    .from('profiles')
    .select('delivery_hour_utc')
    .eq('id', userId)
    .single();

  const deliveryHourUtc = profile?.delivery_hour_utc ?? 12;

  // Gate content if entitlement check fails
  if (!entitlements.canAccessDailyFeed) {
    return (
      <>
        {authOverlay}
        <DailyDropLockedCard deliveryHourUtc={deliveryHourUtc} />
      </>
    );
  }

  // Fetch streak
  const { data: streak } = await supabase
    .from('user_streaks')
    .select('current_streak, longest_streak')
    .eq('user_id', userId)
    .single();

  // Fetch deliveries with videos and topics
  const { data: deliveriesData } = await supabase
    .from('user_feed_deliveries')
    .select(DELIVERY_SELECT)
    .eq('user_id', userId)
    .order('scheduled_for', { ascending: false });

  if (!deliveriesData || deliveriesData.length === 0) {
    return (
      <>
        {authOverlay}
        <DailyDropLockedCard deliveryHourUtc={deliveryHourUtc} />
      </>
    );
  }

  const initialDeliveries = await signDeliveries(supabase, deliveriesData);

  return (
    <main className="h-screen w-full bg-black overflow-hidden">
      {/* Signed in, sign-out sits in the feed's HUD beside the sound toggle;
          the fixed corner overlay would cover that toggle. */}
      {!user && authOverlay}
      <FeedContainer
        initialDeliveries={initialDeliveries}
        streak={streak}
        userId={userId}
        canSignOut={!!user}
      />
    </main>
  );
}
