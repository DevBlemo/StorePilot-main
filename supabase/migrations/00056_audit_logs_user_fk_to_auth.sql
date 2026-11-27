-- ============================================================================
-- STOREPILOT — Repoint audit_logs.user_id FK from profiles → auth.users
-- ─────────────────────────────────────────────────────────────────────────────
-- Before this migration, audit_logs.user_id referenced public.profiles(id).
-- That created a chicken-and-egg deadlock during the signup RPC:
--   1. complete_signup inserts into `organisations`
--   2. audit_log_trigger fires, tries to write audit_logs with
--      user_id = auth.uid()
--   3. No profile row exists yet for the new user → FK violation
--   4. Whole RPC transaction rolls back → no org, no branch, no profile,
--      but the auth.users row from auth.signUp() (a separate API call)
--      survives. The user is stuck: "User already registered" on retry,
--      no profile to sign in with.
--
-- Fix: point the FK at auth.users(id). Semantically correct anyway —
-- audit_logs records WHO did an action, and that identity lives in auth.
-- public.profiles.id == auth.users.id (shared UUID), so app-side joins
-- via profiles still work.
--
-- ON DELETE SET NULL: if a user is later removed from auth, their audit
-- rows persist as "actor unknown" rather than cascading away — preserves
-- the audit trail's immutability promise from 00018.
-- ============================================================================

ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_user_id_fkey;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_user_id_fkey
  FOREIGN KEY (user_id)
  REFERENCES auth.users(id)
  ON DELETE SET NULL;

COMMENT ON COLUMN public.audit_logs.user_id IS
  'auth.users.id of the actor. NULL for system actions (migrations, triggers running without a JWT). FK survives profile deletion but not auth user deletion (set to NULL).';
