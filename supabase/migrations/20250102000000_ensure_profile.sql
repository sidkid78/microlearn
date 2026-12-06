-- ============================================================================
-- Profiles for users who already existed in the shared project.
--
-- auth.users is shared by every app on apps-shared. The signup trigger only
-- creates a microlearn profile for users who sign up *through microlearn*
-- (raw_user_meta_data.app = 'microlearn'), so someone whose account was made
-- by another app arrives here signed in but with no profile. Everything that
-- keys off the profile then fails quietly: checkout created a Stripe customer
-- it could not save, and the webhook 500'd with "No profile found matching
-- stripe_customer_id".
--
-- `microlearn.ensure_profile()` lets the app create the caller's profile the
-- first time they actually use microlearn. It only ever acts on auth.uid(),
-- so a user can create their own profile and nobody else's, with the same
-- defaults a fresh signup gets (member, trialing, free tier).
--
-- The insert logic lives in one place, `create_profile_for`, used by both the
-- signup trigger and ensure_profile, so the two paths cannot drift.
-- ============================================================================

CREATE FUNCTION microlearn.create_profile_for(p_user_id UUID, p_email TEXT, p_meta JSONB)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_tier_id UUID;
    v_profession_id UUID;
    v_requested TEXT := p_meta->>'profession_id';
BEGIN
    SELECT id INTO v_tier_id
    FROM microlearn.subscription_tiers
    WHERE slug = 'free'
    LIMIT 1;

    -- A requested profession is honoured only if it is a real, active one;
    -- anything else (absent, malformed, unknown) falls back to the default.
    IF v_requested ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        SELECT id INTO v_profession_id
        FROM microlearn.niche_professions
        WHERE id = v_requested::uuid AND is_active = true;
    END IF;
    IF v_profession_id IS NULL THEN
        SELECT id INTO v_profession_id
        FROM microlearn.niche_professions
        WHERE is_active = true
        ORDER BY created_at ASC
        LIMIT 1;
    END IF;

    INSERT INTO microlearn.profiles (
        id, email, full_name, avatar_url, tier_id, selected_profession_id, subscription_status
    ) VALUES (
        p_user_id,
        p_email,
        COALESCE(p_meta->>'full_name', p_meta->>'name', 'Solopreneur'),
        p_meta->>'avatar_url',
        v_tier_id,
        v_profession_id,
        'trialing'
    )
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO microlearn.user_streaks (user_id, current_streak, longest_streak)
    VALUES (p_user_id, 0, 0)
    ON CONFLICT (user_id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION microlearn.create_profile_for(UUID, TEXT, JSONB) FROM PUBLIC;

-- The signup trigger keeps its two rules (marker only; never fail a signup)
-- and now delegates the inserts.
CREATE OR REPLACE FUNCTION microlearn.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    IF COALESCE(NEW.raw_user_meta_data->>'app', '') <> 'microlearn' THEN
        RETURN NEW;
    END IF;

    BEGIN
        PERFORM microlearn.create_profile_for(NEW.id, NEW.email, COALESCE(NEW.raw_user_meta_data, '{}'::jsonb));
    EXCEPTION WHEN OTHERS THEN
        RAISE WARNING 'microlearn.handle_new_user: no profile for user %: % (SQLSTATE %)',
            NEW.id, SQLERRM, SQLSTATE;
    END;

    RETURN NEW;
END;
$$;

-- Callable by any signed-in user, for themselves only. Unlike the trigger it
-- raises on failure: the caller is the app, which should know.
CREATE FUNCTION microlearn.ensure_profile()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid UUID := (SELECT auth.uid());
    v_email TEXT;
    v_meta JSONB;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'ensure_profile requires a signed-in user' USING ERRCODE = '42501';
    END IF;

    IF EXISTS (SELECT 1 FROM microlearn.profiles WHERE id = v_uid) THEN
        RETURN;
    END IF;

    SELECT email, COALESCE(raw_user_meta_data, '{}'::jsonb)
    INTO v_email, v_meta
    FROM auth.users
    WHERE id = v_uid;

    PERFORM microlearn.create_profile_for(v_uid, v_email, v_meta);
END;
$$;

REVOKE ALL ON FUNCTION microlearn.ensure_profile() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION microlearn.ensure_profile() TO authenticated;
