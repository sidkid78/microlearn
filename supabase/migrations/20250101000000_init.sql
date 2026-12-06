-- ============================================================================
-- microlearn: the whole app lives in its own schema.
--
-- This database is shared with other apps (apps-shared). Everything this app
-- owns is under `microlearn`, so its `profiles`, its enums and its helper
-- functions cannot collide with another app's `public.profiles` or
-- `public.is_admin()`. The only objects outside the schema are the ones that
-- cannot live inside it, and each is named for this app:
--   * trigger on auth.users     -> on_auth_user_created_microlearn
--   * storage buckets           -> learning-videos, learning-thumbnails
--   * storage.objects policies  -> prefixed "microlearn: "
--
-- The schema must also be listed under Dashboard -> API -> Exposed schemas
-- (and in supabase/config.toml [api].schemas locally), and the clients pass
-- `db: { schema: 'microlearn' }`.
--
-- Functions use `SET search_path = ''` and fully-qualified names, so nothing
-- another app puts in `public` can shadow what these resolve to.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE SCHEMA IF NOT EXISTS microlearn;

-- ----------------------------------------------------------------------------
-- 1. Enum types
-- ----------------------------------------------------------------------------
CREATE TYPE microlearn.user_role AS ENUM ('member', 'admin', 'service_role');
CREATE TYPE microlearn.subscription_status AS ENUM ('trialing', 'active', 'past_due', 'canceled', 'unpaid');
CREATE TYPE microlearn.video_generation_status AS ENUM ('pending', 'scripting', 'rendering', 'ready', 'failed');
CREATE TYPE microlearn.delivery_status AS ENUM ('queued', 'delivered', 'watched', 'skipped');

-- ----------------------------------------------------------------------------
-- 2. Tables
-- ----------------------------------------------------------------------------
CREATE TABLE microlearn.subscription_tiers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name VARCHAR(50) NOT NULL UNIQUE,
    slug VARCHAR(50) NOT NULL UNIQUE,
    stripe_price_id VARCHAR(100) UNIQUE,
    daily_video_limit INT NOT NULL DEFAULT 1,
    max_professions INT NOT NULL DEFAULT 1,
    features JSONB NOT NULL DEFAULT '{}'::jsonb,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE microlearn.niche_professions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug VARCHAR(60) NOT NULL UNIQUE,
    title VARCHAR(100) NOT NULL,
    description TEXT,
    icon_url TEXT,
    is_active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE TABLE microlearn.profiles (
    id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    email VARCHAR(255) NOT NULL,
    full_name VARCHAR(100),
    avatar_url TEXT,
    role microlearn.user_role NOT NULL DEFAULT 'member',
    tier_id UUID NOT NULL REFERENCES microlearn.subscription_tiers(id),
    subscription_status microlearn.subscription_status NOT NULL DEFAULT 'trialing',
    stripe_customer_id VARCHAR(100) UNIQUE,
    selected_profession_id UUID REFERENCES microlearn.niche_professions(id) ON DELETE SET NULL,
    timezone VARCHAR(50) NOT NULL DEFAULT 'UTC',
    delivery_hour_utc SMALLINT NOT NULL DEFAULT 6 CHECK (delivery_hour_utc BETWEEN 0 AND 23),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX idx_profiles_delivery_time ON microlearn.profiles(delivery_hour_utc, timezone);
CREATE INDEX idx_profiles_delivery ON microlearn.profiles(delivery_hour_utc, subscription_status);
CREATE INDEX idx_profiles_profession ON microlearn.profiles(selected_profession_id);
CREATE INDEX idx_profiles_tier ON microlearn.profiles(tier_id);

CREATE TABLE microlearn.topics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    profession_id UUID NOT NULL REFERENCES microlearn.niche_professions(id) ON DELETE CASCADE,
    title VARCHAR(150) NOT NULL,
    category VARCHAR(50) NOT NULL,
    difficulty_level SMALLINT NOT NULL DEFAULT 1 CHECK (difficulty_level BETWEEN 1 AND 5),
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX idx_topics_profession ON microlearn.topics(profession_id);

CREATE TABLE microlearn.generated_videos (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    topic_id UUID NOT NULL REFERENCES microlearn.topics(id) ON DELETE RESTRICT,
    title VARCHAR(200) NOT NULL,
    script TEXT NOT NULL,
    captions JSONB,
    video_storage_path TEXT NOT NULL,
    thumbnail_storage_path TEXT NOT NULL,
    duration_seconds NUMERIC(4, 2) NOT NULL DEFAULT 60.00 CHECK (duration_seconds <= 75.00),
    generation_status microlearn.video_generation_status NOT NULL DEFAULT 'pending',
    ai_metadata JSONB DEFAULT '{}'::jsonb,
    render_errors TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

CREATE INDEX idx_videos_topic ON microlearn.generated_videos(topic_id);
CREATE INDEX idx_videos_status ON microlearn.generated_videos(generation_status);
CREATE INDEX idx_videos_ready ON microlearn.generated_videos(topic_id) WHERE generation_status = 'ready';

CREATE TABLE microlearn.user_feed_deliveries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id UUID NOT NULL REFERENCES microlearn.profiles(id) ON DELETE CASCADE,
    video_id UUID NOT NULL REFERENCES microlearn.generated_videos(id) ON DELETE RESTRICT,
    scheduled_for DATE NOT NULL,
    status microlearn.delivery_status NOT NULL DEFAULT 'queued',
    delivery_metadata JSONB DEFAULT '{}'::jsonb,
    watched_at TIMESTAMPTZ,
    watch_duration_seconds NUMERIC(5, 2) DEFAULT 0.00,
    is_completed BOOLEAN GENERATED ALWAYS AS (watch_duration_seconds >= 50.00) STORED,
    created_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    CONSTRAINT unique_user_video_scheduled UNIQUE(user_id, video_id, scheduled_for)
);

CREATE INDEX idx_deliveries_user_date ON microlearn.user_feed_deliveries(user_id, scheduled_for DESC);
CREATE INDEX idx_deliveries_status ON microlearn.user_feed_deliveries(status);
CREATE INDEX idx_deliveries_video ON microlearn.user_feed_deliveries(video_id);

CREATE TABLE microlearn.user_streaks (
    user_id UUID PRIMARY KEY REFERENCES microlearn.profiles(id) ON DELETE CASCADE,
    current_streak INT NOT NULL DEFAULT 0,
    longest_streak INT NOT NULL DEFAULT 0,
    last_completed_date DATE,
    freeze_tokens_remaining SMALLINT NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now())
);

-- ----------------------------------------------------------------------------
-- 3. Signup hook
--
-- auth.users is shared by every app in this project, so this trigger fires
-- for their signups too. Two rules keep it from being anyone else's problem:
--   * it acts only on users who signed up through this app, marked by
--     raw_user_meta_data.app = 'microlearn' (set by signUp / signInWithOtp
--     in src/lib/actions/auth.ts);
--   * it never fails the signup. An error here is logged as a WARNING and the
--     user is created without a microlearn profile, rather than aborting the
--     INSERT into auth.users for every app at once.
-- It is named for this app and never touches any other trigger.
-- ----------------------------------------------------------------------------
CREATE FUNCTION microlearn.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_tier_id UUID;
    v_profession_id UUID;
BEGIN
    IF COALESCE(NEW.raw_user_meta_data->>'app', '') <> 'microlearn' THEN
        RETURN NEW;
    END IF;

    BEGIN
        SELECT id INTO v_tier_id
        FROM microlearn.subscription_tiers
        WHERE slug = 'free'
        LIMIT 1;

        SELECT id INTO v_profession_id
        FROM microlearn.niche_professions
        WHERE is_active = true
        ORDER BY created_at ASC
        LIMIT 1;

        INSERT INTO microlearn.profiles (
            id, email, full_name, avatar_url, tier_id, selected_profession_id, subscription_status
        ) VALUES (
            NEW.id,
            NEW.email,
            COALESCE(NEW.raw_user_meta_data->>'full_name', 'Solopreneur'),
            NEW.raw_user_meta_data->>'avatar_url',
            v_tier_id,
            COALESCE((NEW.raw_user_meta_data->>'profession_id')::uuid, v_profession_id),
            'trialing'
        )
        ON CONFLICT (id) DO NOTHING;

        INSERT INTO microlearn.user_streaks (user_id, current_streak, longest_streak)
        VALUES (NEW.id, 0, 0)
        ON CONFLICT (user_id) DO NOTHING;
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'microlearn.handle_new_user: no profile for user %: % (SQLSTATE %)',
            NEW.id, SQLERRM, SQLSTATE;
    END;

    RETURN NEW;
END;
$$;

CREATE TRIGGER on_auth_user_created_microlearn
    AFTER INSERT ON auth.users
    FOR EACH ROW
    EXECUTE FUNCTION microlearn.handle_new_user();

-- ----------------------------------------------------------------------------
-- 4. Streak state machine
-- ----------------------------------------------------------------------------
CREATE FUNCTION microlearn.process_daily_streak_increment()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_streak RECORD;
    v_today DATE := CURRENT_DATE;
BEGIN
    -- Only evaluate on the transition to the completion threshold.
    IF NEW.is_completed = true AND (OLD.is_completed IS DISTINCT FROM true) THEN
        SELECT * INTO v_streak
        FROM microlearn.user_streaks
        WHERE user_id = NEW.user_id
        FOR UPDATE;

        IF v_streak.last_completed_date IS NULL THEN
            UPDATE microlearn.user_streaks
            SET current_streak = 1,
                longest_streak = GREATEST(longest_streak, 1),
                last_completed_date = v_today,
                updated_at = clock_timestamp()
            WHERE user_id = NEW.user_id;
        ELSIF v_streak.last_completed_date = v_today THEN
            NULL;  -- already counted today
        ELSIF v_streak.last_completed_date = (v_today - INTERVAL '1 day')::date THEN
            UPDATE microlearn.user_streaks
            SET current_streak = current_streak + 1,
                longest_streak = GREATEST(longest_streak, current_streak + 1),
                last_completed_date = v_today,
                updated_at = clock_timestamp()
            WHERE user_id = NEW.user_id;
        ELSE
            UPDATE microlearn.user_streaks
            SET current_streak = 1,
                last_completed_date = v_today,
                updated_at = clock_timestamp()
            WHERE user_id = NEW.user_id;
        END IF;

        NEW.status = 'watched';
        NEW.watched_at = clock_timestamp();
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER on_delivery_progress_updated
    BEFORE UPDATE OF watch_duration_seconds ON microlearn.user_feed_deliveries
    FOR EACH ROW
    EXECUTE FUNCTION microlearn.process_daily_streak_increment();

-- ----------------------------------------------------------------------------
-- 5. Row level security
-- ----------------------------------------------------------------------------
ALTER TABLE microlearn.subscription_tiers ENABLE ROW LEVEL SECURITY;
ALTER TABLE microlearn.niche_professions ENABLE ROW LEVEL SECURITY;
ALTER TABLE microlearn.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE microlearn.topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE microlearn.generated_videos ENABLE ROW LEVEL SECURITY;
ALTER TABLE microlearn.user_feed_deliveries ENABLE ROW LEVEL SECURITY;
ALTER TABLE microlearn.user_streaks ENABLE ROW LEVEL SECURITY;

CREATE FUNCTION microlearn.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
SECURITY DEFINER
STABLE
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1 FROM microlearn.profiles
        WHERE id = (SELECT auth.uid()) AND role = 'admin'
    );
$$;

-- Tiers & professions: public catalogue, admin-managed.
CREATE POLICY "Anyone can view active tiers"
    ON microlearn.subscription_tiers FOR SELECT
    USING (is_active = true);
CREATE POLICY "Admin manage subscription_tiers"
    ON microlearn.subscription_tiers FOR ALL TO authenticated
    USING (microlearn.is_admin());

CREATE POLICY "Anyone can view active professions"
    ON microlearn.niche_professions FOR SELECT
    USING (is_active = true);
CREATE POLICY "Admin manage niche_professions"
    ON microlearn.niche_professions FOR ALL TO authenticated
    USING (microlearn.is_admin());

-- Profiles: own row only. Which columns a user may change is enforced by the
-- column-level UPDATE grant below, not by the policy.
CREATE POLICY "Users view own profile"
    ON microlearn.profiles FOR SELECT TO authenticated
    USING ((SELECT auth.uid()) = id);
CREATE POLICY "Users update own profile"
    ON microlearn.profiles FOR UPDATE TO authenticated
    USING ((SELECT auth.uid()) = id)
    WITH CHECK ((SELECT auth.uid()) = id);
CREATE POLICY "Admin manage profiles"
    ON microlearn.profiles FOR ALL TO authenticated
    USING (microlearn.is_admin());

-- Topics
CREATE POLICY "Authenticated view topics"
    ON microlearn.topics FOR SELECT TO authenticated
    USING (true);
CREATE POLICY "Admin manage topics"
    ON microlearn.topics FOR ALL TO authenticated
    USING (microlearn.is_admin());

-- Videos: readable only once delivered to the user.
CREATE POLICY "View videos delivered to user"
    ON microlearn.generated_videos FOR SELECT TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM microlearn.user_feed_deliveries ufd
            WHERE ufd.video_id = generated_videos.id
              AND ufd.user_id = (SELECT auth.uid())
        )
        OR microlearn.is_admin()
    );
CREATE POLICY "Admin manage generated_videos"
    ON microlearn.generated_videos FOR ALL TO authenticated
    USING (microlearn.is_admin());

-- Feed deliveries
CREATE POLICY "Users view own deliveries"
    ON microlearn.user_feed_deliveries FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Users update own delivery progress"
    ON microlearn.user_feed_deliveries FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (user_id = (SELECT auth.uid()));
CREATE POLICY "Admin manage deliveries"
    ON microlearn.user_feed_deliveries FOR ALL TO authenticated
    USING (microlearn.is_admin());

-- Streaks: written only by the streak trigger (SECURITY DEFINER).
CREATE POLICY "Users view own streaks"
    ON microlearn.user_streaks FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));
CREATE POLICY "Admin manage streaks"
    ON microlearn.user_streaks FOR ALL TO authenticated
    USING (microlearn.is_admin());

-- ----------------------------------------------------------------------------
-- 6. Grants
--
-- This project does not auto-grant new objects to the Data API roles. GRANT
-- decides whether a role may touch a table at all; RLS above decides which
-- rows. Grants follow the policies: a role gets no privilege a policy can't
-- use.
-- ----------------------------------------------------------------------------
REVOKE ALL ON SCHEMA microlearn FROM PUBLIC;
GRANT USAGE ON SCHEMA microlearn TO anon, authenticated, service_role;

GRANT ALL ON ALL TABLES IN SCHEMA microlearn TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA microlearn TO service_role;

-- Signed-out visitors see the catalogue (pricing, profession picker).
GRANT SELECT ON microlearn.subscription_tiers, microlearn.niche_professions TO anon;

GRANT SELECT ON ALL TABLES IN SCHEMA microlearn TO authenticated;

-- What a member changes through the session client, and nothing else: no
-- role, tier_id or subscription_status (the Stripe webhook sets those with
-- the service role), so a user cannot promote themselves to admin.
GRANT UPDATE (full_name, avatar_url, selected_profession_id, timezone,
              delivery_hour_utc, stripe_customer_id, updated_at)
    ON microlearn.profiles TO authenticated;
GRANT UPDATE (watch_duration_seconds, watched_at, delivery_metadata)
    ON microlearn.user_feed_deliveries TO authenticated;

-- Admin-managed tables (the "Admin manage ..." policies).
GRANT INSERT, UPDATE, DELETE ON
    microlearn.subscription_tiers,
    microlearn.niche_professions,
    microlearn.topics,
    microlearn.generated_videos,
    microlearn.user_feed_deliveries,
    microlearn.user_streaks
TO authenticated;

REVOKE ALL ON FUNCTION microlearn.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION microlearn.is_admin() TO authenticated, service_role;
REVOKE ALL ON FUNCTION microlearn.handle_new_user() FROM PUBLIC;
REVOKE ALL ON FUNCTION microlearn.process_daily_streak_increment() FROM PUBLIC;

-- ----------------------------------------------------------------------------
-- 7. Storage
-- ----------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES
    -- A lesson is narration plus slides, not a rendered MP4, so this bucket
    -- holds .wav audio and .jpg/.png slides. The MP4 and HLS types stay for
    -- any lesson produced before the change.
    ('learning-videos', 'learning-videos', false, 52428800,
     ARRAY['video/mp4', 'application/x-mpegURL', 'video/MP2T',
           'audio/wav', 'audio/x-wav', 'audio/mpeg',
           'image/jpeg', 'image/png', 'image/webp']),
    ('learning-thumbnails', 'learning-thumbnails', false, 5242880,
     ARRAY['image/webp', 'image/jpeg', 'image/png'])
ON CONFLICT (id) DO NOTHING;

-- storage.objects is shared by every app; every policy here is scoped to this
-- app's buckets and named for it.
CREATE POLICY "microlearn: stream delivered videos"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'learning-videos'
        AND (
            EXISTS (
                SELECT 1
                FROM microlearn.user_feed_deliveries ufd
                JOIN microlearn.generated_videos gv ON ufd.video_id = gv.id
                WHERE ufd.user_id = (SELECT auth.uid())
                  AND gv.video_storage_path = storage.objects.name
            )
            OR microlearn.is_admin()
        )
    );

CREATE POLICY "microlearn: read delivered thumbnails"
    ON storage.objects FOR SELECT TO authenticated
    USING (
        bucket_id = 'learning-thumbnails'
        AND (
            EXISTS (
                SELECT 1
                FROM microlearn.user_feed_deliveries ufd
                JOIN microlearn.generated_videos gv ON ufd.video_id = gv.id
                WHERE ufd.user_id = (SELECT auth.uid())
                  AND gv.thumbnail_storage_path = storage.objects.name
            )
            OR microlearn.is_admin()
        )
    );

CREATE POLICY "microlearn: admin upload assets"
    ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (
        bucket_id IN ('learning-videos', 'learning-thumbnails')
        AND microlearn.is_admin()
    );

CREATE POLICY "microlearn: admin manage assets"
    ON storage.objects FOR ALL TO authenticated
    USING (
        bucket_id IN ('learning-videos', 'learning-thumbnails')
        AND microlearn.is_admin()
    );

-- ----------------------------------------------------------------------------
-- 8. Seed catalogue
-- ----------------------------------------------------------------------------
INSERT INTO microlearn.subscription_tiers (name, slug, daily_video_limit, max_professions, features)
VALUES
    ('Solopreneur Free', 'free', 1, 1, '{"captions": true, "audio_speed": false}'::jsonb),
    ('Solopreneur Pro', 'pro', 3, 3, '{"captions": true, "audio_speed": true, "offline_downloads": true}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO microlearn.niche_professions (slug, title, description)
VALUES
    ('b2b-copywriter', 'B2B Copywriter', 'Conversion rate optimization, cold email sequences, and landing page frameworks.'),
    ('indie-hacker', 'Technical Solopreneur', 'SaaS architecture, micro-funnels, rapid prototyping, and API monetization.'),
    ('notion-consultant', 'Notion Solutions Architect', 'Enterprise workflow design, template monetization, and client onboarding.')
ON CONFLICT (slug) DO NOTHING;
