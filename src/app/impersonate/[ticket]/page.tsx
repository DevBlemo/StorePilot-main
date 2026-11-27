import type { Metadata } from "next";
import Link from "next/link";
import { verifyImpersonationTicket } from "@/lib/admin/impersonation-ticket";
import { consumeImpersonationTicketAction } from "@/lib/admin/impersonation-actions";
import { createServiceRoleClient } from "@/lib/admin/service-client";
import { Button } from "@/components/ui/button";
import { AlertTriangle, ShieldAlert } from "lucide-react";

export const metadata: Metadata = {
  title: "Start impersonation session",
};

// Force dynamic so nothing gets prerendered/cached. The whole point is that
// this page's GET does zero auth mutation; only the POST from the form does.
export const dynamic = "force-dynamic";
export const revalidate = 0;

/**
 * Impersonation interstitial.
 *
 * Renders a "Start session" confirmation page for a signed HMAC ticket.
 * The GET is prefetch-safe — no auth cookies are touched, no Supabase
 * mutation happens. Only the POST from the form (handled by
 * `consumeImpersonationTicketAction`) does the actual session exchange.
 *
 * If the ticket is expired / already used / malformed, we render an error
 * with a link back to the admin panel.
 */
const ERROR_MESSAGES: Record<string, { title: string; message: string }> = {
  expired: {
    title: "This impersonation link has expired",
    message:
      "The link is valid for 5 minutes from creation. Start a new one from the admin panel.",
  },
  invalid: {
    title: "This impersonation link is invalid",
    message: "The link has been tampered with or copied incorrectly.",
  },
  not_found: {
    title: "Impersonation session not found",
    message:
      "The session may have been ended, or was never created. Start a new one from the admin panel.",
  },
  ended: {
    title: "This impersonation session has ended",
    message: "Start a new one from the admin panel.",
  },
  already_used: {
    title: "This impersonation link has already been used",
    message:
      "Each ticket is single-use. Start a new one from the admin panel if you need to view again.",
  },
  target_email_missing: {
    title: "Target user has no email on file",
    message:
      "Impersonation needs the target user's email to establish a session, and this account has none.",
  },
  link_failed: {
    title: "Couldn't create the target user's session",
    message:
      "Supabase rejected the magic-link generation. Check the auth logs and try again.",
  },
  session_failed: {
    title: "Couldn't establish the impersonation session",
    message: "The magic-link exchange failed. Check the auth logs and try again.",
  },
};

export default async function ImpersonateInterstitial({
  params,
  searchParams,
}: {
  params: Promise<{ ticket: string }>;
  searchParams: Promise<{ error?: string }>;
}) {
  const [{ ticket }, { error }] = await Promise.all([params, searchParams]);

  // Consume-action failures redirect back here with ?error=<code>. Render
  // the mapped message.
  if (error) {
    const spec =
      ERROR_MESSAGES[error] ?? {
        title: "Impersonation failed",
        message: `The consume action reported: ${error}`,
      };
    return <ErrorScreen title={spec.title} message={spec.message} />;
  }

  const check = verifyImpersonationTicket(ticket);
  if (!check.ok) {
    const spec = ERROR_MESSAGES[check.reason === "expired" ? "expired" : "invalid"];
    return <ErrorScreen title={spec.title} message={spec.message} />;
  }

  // Look up the session to display context — target user + org + reason.
  // Uses the service-role client because this page is unauthenticated by
  // design (the admin opens it in a fresh window / incognito).
  const service = createServiceRoleClient();
  const { data: sessionRow } = await service
    .from("impersonation_sessions")
    .select(
      "id, admin_id, target_user_id, target_org_id, reason, started_at, expires_at, ended_at, metadata"
    )
    .eq("id", check.sessionId)
    .maybeSingle();

  if (!sessionRow) {
    const spec = ERROR_MESSAGES.not_found;
    return <ErrorScreen title={spec.title} message={spec.message} />;
  }
  const session = sessionRow as {
    id: string;
    admin_id: string;
    target_user_id: string;
    target_org_id: string;
    reason: string;
    started_at: string;
    expires_at: string;
    ended_at: string | null;
    metadata: { session_started_at?: string } & Record<string, unknown>;
  };

  // Server component — this render runs once per request against a live
  // wall clock. `Date.now()` is genuinely how we want to compare against
  // the session's expiry column. Silence the React 19 impurity rule
  // (intended for client components / hooks) for this specific call.
  // eslint-disable-next-line react-hooks/purity
  const nowMs = Date.now();
  if (session.ended_at) {
    const spec = ERROR_MESSAGES.ended;
    return <ErrorScreen title={spec.title} message={spec.message} />;
  }
  if (new Date(session.expires_at).getTime() < nowMs) {
    const spec = ERROR_MESSAGES.expired;
    return <ErrorScreen title={spec.title} message={spec.message} />;
  }
  if (session.metadata?.session_started_at) {
    const spec = ERROR_MESSAGES.already_used;
    return <ErrorScreen title={spec.title} message={spec.message} />;
  }

  // Fetch profile + org display info in parallel. Both via service role
  // because there's no session on this render.
  const [{ data: profile }, { data: org }, { data: adminUserResp }] =
    await Promise.all([
      service
        .from("profiles")
        .select("first_name, last_name, email, role")
        .eq("id", session.target_user_id)
        .maybeSingle(),
      service
        .from("organisations")
        .select("name, slug")
        .eq("id", session.target_org_id)
        .maybeSingle(),
      service.auth.admin.getUserById(session.admin_id),
    ]);

  const targetName = profile
    ? `${(profile as { first_name: string }).first_name} ${
        (profile as { last_name: string }).last_name
      }`.trim()
    : "unknown user";
  const targetEmail =
    (profile as { email?: string } | null)?.email ?? "(no email)";
  const targetRole = (profile as { role?: string } | null)?.role ?? "";
  const orgName = (org as { name?: string } | null)?.name ?? "unknown org";
  const orgSlug = (org as { slug?: string } | null)?.slug ?? "";
  const adminEmail = adminUserResp?.user?.email ?? "unknown admin";

  const expiresAt = new Date(session.expires_at);

  // Bind the ticket into the server action so the form submit carries it
  // through without exposing it as a query param on the POST.
  const consume = consumeImpersonationTicketAction.bind(null, ticket);

  return (
    <div className="min-h-screen bg-background py-12">
      <div className="mx-auto max-w-lg space-y-6 px-4">
        <div className="rounded-lg border bg-card p-5 sm:p-8">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-warning-subtle">
              <ShieldAlert className="h-5 w-5 text-warning" />
            </div>
            <div>
              <h1 className="text-xl font-semibold">Start impersonation session</h1>
              <p className="text-xs text-muted-foreground">
                You&apos;ll view the app as this user until you sign out.
              </p>
            </div>
          </div>

          <dl className="space-y-3 rounded-md border bg-muted/40 p-4 text-sm">
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Impersonating</dt>
              <dd className="min-w-0 text-right break-words">
                <div className="font-medium">{targetName}</div>
                <div className="text-xs text-muted-foreground break-all">{targetEmail}</div>
                {targetRole && (
                  <div className="text-xs text-muted-foreground">
                    Role: {targetRole}
                  </div>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Organisation</dt>
              <dd className="min-w-0 text-right break-words">
                <div className="font-medium">{orgName}</div>
                {orgSlug && (
                  <div className="font-mono text-xs text-muted-foreground">
                    {orgSlug}
                  </div>
                )}
              </dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Requested by</dt>
              <dd className="min-w-0 text-right text-sm break-all">{adminEmail}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Reason</dt>
              <dd className="max-w-[60%] text-right text-sm break-words">{session.reason}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="shrink-0 text-muted-foreground">Session ends</dt>
              <dd className="text-right text-sm">
                {expiresAt.toLocaleString()}
              </dd>
            </div>
          </dl>

          <form action={consume} className="mt-6">
            <Button type="submit" className="w-full" size="lg">
              Start impersonation session
            </Button>
          </form>

          <p className="mt-4 text-[11px] text-muted-foreground">
            Every action you take will be attributed to <strong>{targetName}</strong>
            {" "}and logged in this organisation&apos;s audit trail as an
            impersonation session initiated by {adminEmail}. Sign out of the
            impersonated user when you&apos;re done. This window will still
            hold that session otherwise.
          </p>
        </div>

        {/* No link back to the admin console: this page is public (anyone
            can open /impersonate/<anything>), so linking the console here
            would publish its unlisted path. The admin opened this in its
            own window and can simply close it. */}
        <p className="text-center text-xs text-muted-foreground">
          Not what you meant? Close this window.
        </p>
      </div>
    </div>
  );
}

function ErrorScreen({
  title,
  message,
}: {
  title: string;
  message: string;
}) {
  return (
    <div className="min-h-screen bg-background py-12">
      <div className="mx-auto max-w-lg space-y-6 px-4">
        <div className="rounded-lg border border-destructive/30 bg-card p-5 sm:p-8">
          <div className="mb-4 flex items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-md bg-destructive/10">
              <AlertTriangle className="h-5 w-5 text-destructive" />
            </div>
            <h1 className="text-xl font-semibold">{title}</h1>
          </div>
          <p className="text-sm text-muted-foreground">{message}</p>
          {/* Not a link to the admin console — this error screen is what
              anyone probing /impersonate/<random> sees. */}
          <Link
            href="/"
            className="mt-6 inline-block text-sm font-medium text-primary hover:underline"
          >
            Go to StorePilot →
          </Link>
        </div>
      </div>
    </div>
  );
}
