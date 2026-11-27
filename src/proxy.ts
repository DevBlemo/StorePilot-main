import { NextResponse, type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";
import { isAdminPath } from "@/lib/admin/paths";

/**
 * Proxy (Next 16's name for middleware) — runs before every page request.
 *
 * Three responsibilities, in order:
 *
 *   1. Hostname gate for the admin console
 *      The console (see lib/admin/paths.ts — not /admin) is reachable ONLY
 *      on the configured admin hostname (STOREPILOT_ADMIN_HOST) or on local
 *      development hosts. From any other hostname its routes are a bare 404,
 *      so the console is invisible from the customer-facing domain.
 *
 *      In production: point two hostnames at the same app (e.g.
 *      app.storepilot.com + admin.storepilot.com) and set
 *      STOREPILOT_ADMIN_HOST=admin.storepilot.com. Without the variable the
 *      gate is off and the console is reachable on every hostname (still
 *      behind sign-in + MFA).
 *
 *   2. Supabase session refresh + auth redirects.
 *
 *   3. Hardening headers on every admin response:
 *        - Referrer-Policy: no-referrer — an admin clicking an outside link
 *          must not hand that site the console's path in the Referer header.
 *        - X-Robots-Tag: noindex — never in a search index.
 *        - Cache-Control: no-store — tenant data is never cached by a
 *          browser or shared proxy.
 *        - X-Frame-Options: DENY — can't be framed for clickjacking.
 *
 * None of this is the access control. Every admin page and server action
 * checks sign-in, platform-admin membership and fresh MFA on the server
 * (lib/admin/guard.ts), and the database checks again (migration 00089).
 */

const ADMIN_HOST =
  process.env.STOREPILOT_ADMIN_HOST?.toLowerCase().trim() || null;

function isLocalHost(host: string | null | undefined): boolean {
  if (!host) return false;
  const lower = host.toLowerCase();
  return (
    lower.startsWith("localhost") ||
    lower.startsWith("127.0.0.1") ||
    lower.startsWith("0.0.0.0") ||
    lower.startsWith("[::1]") ||
    lower.endsWith(".localhost")
  );
}

export async function proxy(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  const host = (request.headers.get("host") ?? "").toLowerCase();
  const admin = isAdminPath(pathname);

  // 1. Hostname gate. Bare 404 — identical to a path that genuinely doesn't
  //    exist, so a probe from the customer domain learns nothing.
  if (ADMIN_HOST && admin && !isLocalHost(host) && host !== ADMIN_HOST) {
    return new NextResponse("Not Found", { status: 404 });
  }

  // 2. Session refresh + auth redirects.
  const response = await updateSession(request);

  // 3. Hardening headers (also applied to the login redirect it may return).
  if (admin) {
    response.headers.set("Referrer-Policy", "no-referrer");
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("X-Frame-Options", "DENY");
  }
  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except:
     * - _next/static (static files)
     * - _next/image (image optimization)
     * - favicon.ico, sitemap.xml, robots.txt
     * - public assets (icons, logos, images)
     */
    "/((?!_next/static|_next/image|favicon.ico|sitemap.xml|robots.txt|manifest.json|icons/|logos/|images/).*)",
  ],
};
