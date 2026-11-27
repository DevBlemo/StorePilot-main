-- Add a platform admin (raw SQL — paste into Supabase Studio's SQL editor).
-- Replace the email below if you're adding someone else.
--
-- Idempotent: ON CONFLICT DO NOTHING means re-running this is harmless.
-- The user must already exist in auth.users (signed up to the app once);
-- if they haven't, the SELECT returns zero rows and nothing gets inserted.

INSERT INTO public.platform_admins (user_id, email, notes)
SELECT id, email, 'founder/dev'
FROM auth.users
WHERE lower(email) = lower('your-email@example.com')
ON CONFLICT (user_id) DO NOTHING;

-- Verify:
SELECT user_id, email, added_at, notes
FROM public.platform_admins
ORDER BY added_at DESC;
