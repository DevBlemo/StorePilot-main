import "server-only";
import {
  createClient as createSupabaseClient,
  type SupabaseClient,
} from "@supabase/supabase-js";

/**
 * Service-role Supabase client. BYPASSES RLS and has access to the
 * Admin API (auth.admin.*). NEVER expose to the browser — this file
 * is server-only and the key is server-only.
 *
 * Use sparingly: only for operations that genuinely need privileged
 * access — e.g. updating a user's password without their current
 * session (password recovery), or writing to tables that lock out
 * authenticated/anon entirely (password_reset_otps).
 */
// Untyped client on purpose: the admin path includes tables that don't
// live in the generated Database type (password_reset_otps, etc.) and we
// want straight-through access without per-call casts.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AdminClient = SupabaseClient<any, "public", any>;

let _admin: AdminClient | null = null;

export function createAdminClient(): AdminClient {
  if (_admin) return _admin;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Admin Supabase client requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY."
    );
  }

  _admin = createSupabaseClient(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  }) as unknown as AdminClient;
  return _admin;
}
