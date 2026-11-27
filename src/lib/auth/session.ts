import "server-only";
import { createClient } from "@/lib/supabase/server";
import type { Profile, Organisation, Branch } from "@/types/database";

export interface SessionContext {
  user: Profile | null;
  organisation: Organisation | null;
  branch: Branch | null;
}

/**
 * Loads the full session context for the currently authenticated user.
 * Called once per dashboard layout render — the result is passed down
 * to client components via the AuthProvider.
 */
export async function getSessionContext(): Promise<SessionContext> {
  const supabase = await createClient();

  const {
    data: { user: authUser },
  } = await supabase.auth.getUser();

  if (!authUser) {
    return { user: null, organisation: null, branch: null };
  }

  // Query profile through RLS (requires tenant_id in JWT)
  let { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", authUser.id)
    .maybeSingle();

  // If profile is null, JWT might be stale — refresh and retry once
  if (!profile) {
    const { error: refreshError } = await supabase.auth.refreshSession();
    if (!refreshError) {
      const retry = await supabase
        .from("profiles")
        .select("*")
        .eq("id", authUser.id)
        .maybeSingle();
      profile = retry.data;
    }
  }

  if (!profile) {
    return { user: null, organisation: null, branch: null };
  }

  // Org and branch in parallel
  const [orgResult, branchResult] = await Promise.all([
    supabase
      .from("organisations")
      .select("*")
      .eq("id", profile.org_id)
      .maybeSingle(),
    profile.branch_id
      ? supabase
          .from("branches")
          .select("*")
          .eq("id", profile.branch_id)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  return {
    user: profile as Profile,
    organisation: (orgResult.data as Organisation) ?? null,
    branch: (branchResult.data as Branch) ?? null,
  };
}
