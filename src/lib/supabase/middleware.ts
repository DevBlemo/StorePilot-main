import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { adminPath } from "@/lib/admin/paths";

/**
 * Supabase auth middleware — refreshes the session on every request
 * and protects routes that require authentication.
 */
export async function updateSession(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Refresh the session — this is required for Server Components
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;

  // The admin surface has its OWN auth pages under /(admin-auth)/admin/*.
  // They live under /admin/login, /admin/setup-mfa, /admin/verify-mfa.
  // Unauthenticated users hitting protected /admin/* paths get sent to
  // /admin/login (not the customer /login) so they're never bounced to
  // the wrong identity surface.
  const isAdminAuthPage =
    path === adminPath("/login") ||
    path === adminPath("/setup-mfa") ||
    path === adminPath("/verify-mfa");
  const isCustomerAuthPage =
    path.startsWith("/login") ||
    path.startsWith("/register") ||
    path.startsWith("/verify-otp") ||
    path.startsWith("/forgot-password") ||
    // Impersonation interstitial — the whole point is it's opened in a
    // fresh window (usually incognito) with no session yet. See
    // src/lib/admin/impersonation-ticket.ts for the design rationale.
    path.startsWith("/impersonate/");

  /**
   * The one auth page you reach *while signed in*.
   *
   * A freshly invited employee has must_change_password set, so both the
   * dashboard and the till bounce them here to replace their temporary
   * password. It must therefore be excluded from the "signed in? go to
   * /overview" rule below — grouping it with /login meant middleware sent
   * them to /overview, the layout sent them back here, and the two bounced
   * forever. Every invited employee was locked out of the app with a blank
   * screen.
   *
   * Whether they still *need* this page is the page's own call: it redirects
   * to /overview once must_change_password clears, so the intent behind that
   * rule is preserved by the code that can actually evaluate it.
   */
  const isPostAuthPage = path.startsWith("/set-password");

  const isAuthPage = isAdminAuthPage || isCustomerAuthPage || isPostAuthPage;

  const isAdminPath = path === adminPath() || path.startsWith(adminPath("/"));

  // Redirect unauthenticated users to the right login surface — but only
  // for app pages. Marketing pages (home, pricing, features, contact, etc.)
  // are public by design; they're how potential customers find us. Keep
  // this list in sync with the routes scaffolded under src/app/(marketing)/.
  if (!user && !isAuthPage && !isPublicMarketingPath(path)) {
    const url = request.nextUrl.clone();
    url.pathname = isAdminPath ? adminPath("/login") : "/login";
    return NextResponse.redirect(url);
  }

  // Redirect authenticated users away from customer auth pages. Admin
  // auth pages handle their own "already signed in" routing in the
  // server component (they may need to send to setup-mfa or verify-mfa
  // rather than straight to /admin), so we don't second-guess them here.
  if (user && isCustomerAuthPage) {
    const url = request.nextUrl.clone();
    url.pathname = "/overview";
    return NextResponse.redirect(url);
  }

  // Subscription gate — URL-proof block on business modules when the org has
  // no active (or grace-period) subscription. The allowed minimal surface
  // (Overview, Subscription, Settings, Profile) is never gated, so a locked
  // org can always see its dashboard and renew. The POS terminal is handled
  // in its own layout (a lock screen, not a redirect) to avoid bouncing a
  // punched-in cashier who has nowhere else to land.
  if (user && isGatedBusinessPath(path)) {
    const { data: state, error } = await supabase.rpc("my_access_state");
    // Fail OPEN on error (e.g. the lifecycle migration isn't applied yet) so
    // a transient failure never locks the whole app out.
    if (!error && state === "locked") {
      const url = request.nextUrl.clone();
      url.pathname = "/overview";
      url.search = "";
      return NextResponse.redirect(url);
    }
  }

  return supabaseResponse;
}

/**
 * Business-module path prefixes that require an active subscription. The POS
 * terminal is deliberately excluded (locked in its own layout). Kept in sync
 * with the `lockable` nav items in src/components/layout/sidebar.tsx.
 */
const GATED_BUSINESS_PREFIXES = [
  "/products",
  "/inventory",
  "/customers",
  "/reports",
  "/orders",
  "/invoices",
  "/expenses",
  "/shifts",
  "/employees",
];

function isGatedBusinessPath(path: string): boolean {
  for (const prefix of GATED_BUSINESS_PREFIXES) {
    if (path === prefix || path.startsWith(prefix + "/")) return true;
  }
  return false;
}

/**
 * Marketing routes that anyone — signed in or not — should be able to load.
 * These are the prefixes scaffolded under `src/app/(marketing)/`. The
 * route-group parens don't show up in the URL, so middleware can't infer
 * "this is a marketing page" from the path; the allowlist is explicit.
 *
 * Add a new entry here whenever you scaffold a new marketing page.
 */
const PUBLIC_MARKETING_PREFIXES = [
  "/", // home
  "/pricing",
  "/contact",
  "/features",
  "/demo",
  "/security",
  "/privacy",
  "/terms",
  "/legal", // /legal/dpa and any future /legal/* docs
  "/industries", // /industries and /industries/[slug]
  "/resources",
  "/changelog",
  "/case-studies",
  "/about",
  "/blog",
  "/careers",
  "/docs", // /docs and /docs/api
  "/help",
  "/status",
  "/modules",
  "/integrations",
  "/get-started",
  "/faq",
];

function isPublicMarketingPath(path: string): boolean {
  if (path === "/") return true;
  for (const prefix of PUBLIC_MARKETING_PREFIXES) {
    if (prefix === "/") continue;
    if (path === prefix || path.startsWith(prefix + "/")) return true;
  }
  return false;
}
