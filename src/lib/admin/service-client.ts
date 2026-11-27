import "server-only";
import { createClient } from "@supabase/supabase-js";

/**
 * Service-role Supabase client. **Bypasses RLS** — use sparingly, only
 * from server-side admin code that has already verified the caller's
 * tier via `requirePlatformAdmin()` / `requireAdminRole()`.
 *
 * Specific use cases:
 *   - `supabase.auth.admin.*` operations (generateLink, listUsers,
 *     createUser etc.) which require the service role.
 *   - Cross-tenant reads from server-only contexts where we KNOW the
 *     caller is allowed but RLS would otherwise filter the result
 *     (e.g. resolving an email → user_id without going through the
 *     anon client's gated profile query).
 *
 * Never expose this client to the browser. The service role key
 * unconditionally grants god-mode access; leaking it means a complete
 * database compromise.
 *
 * Constructor explicitly disables auth refresh + session persistence
 * so we don't pick up cookies from the user's session.
 */
export function createServiceRoleClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    throw new Error(
      "createServiceRoleClient: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set."
    );
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
