/**
 * Central error humanizer — the LAST stop before an error string reaches
 * an end user.
 *
 * Raw Postgres/Supabase/network errors ("duplicate key value violates
 * unique constraint …") must never render in the UI. Every server action's
 * `{ ok: false, error }` envelope and every hook that throws toward a form
 * banner should route the underlying error through `friendlyErrorMessage`.
 *
 * Resolution order:
 *   1. Known constraint names        → precise, actionable message
 *   2. Postgres/PostgREST error code → category message
 *   3. Known message patterns        → category message
 *   4. Deliberate human messages     → passed through (RPCs that RAISE
 *      readable text, our own validation strings)
 *   5. Anything else                 → safe generic fallback
 *
 * Pure and isomorphic: no server-only imports, usable in client hooks.
 */

interface ErrorLike {
  code?: string;
  message?: string;
  details?: string;
  hint?: string;
}

const GENERIC_FALLBACK =
  "Something went wrong. Please try again. If it keeps happening, contact support.";

/** Unique-constraint → what the user should actually be told. */
const CONSTRAINT_MESSAGES: Array<{ match: RegExp; message: string }> = [
  {
    match: /users_email|profiles.*email/i,
    message:
      "An employee with this email address already exists. Use a different email or check the existing employee record.",
  },
  {
    match: /uq_products_branch_name_key/i,
    message:
      "Another product in this branch already has this name. Use the existing product, or give this one a different name.",
  },
  {
    match: /inventory_unique/i,
    message: "This product already has a stock record for this branch.",
  },
  {
    match: /orders_offline_id/i,
    message: "This sale has already been recorded.",
  },
  {
    match: /categories.*name|name.*categories/i,
    message: "A category with this name already exists.",
  },
];

const CODE_MESSAGES: Record<string, string> = {
  // Postgres SQLSTATE
  "23505": "This record already exists. Check for an existing entry with the same details.",
  "23503":
    "This record is linked to other data and can't be changed or removed. Remove or update the linked records first.",
  "23502": "A required field is missing. Fill in all required fields and try again.",
  "23514": "One of the values isn't valid. Check the highlighted fields and try again.",
  "22P02": "One of the values has the wrong format. Check the fields and try again.",
  "42501": "You don't have permission to do this. Contact your administrator if you think you should.",
  "25006": "The system is temporarily in read-only mode. Try again in a few minutes.",
  "40001": "The system was busy and couldn't complete this. Please try again.",
  "40P01": "The system was busy and couldn't complete this. Please try again.",
  "57014": "This took too long and was stopped. Please try again.",
  // PostgREST
  PGRST116: "This record no longer exists. It may have been deleted.",
  PGRST301: "Your session has expired. Please sign in again.",
};

const PATTERN_MESSAGES: Array<{ match: RegExp; message: string }> = [
  // ── Auth (must precede the generic "already exists" rule below so an
  //    account-exists error reads like an account, not a data-entry clash) ──
  {
    match: /email not confirmed|email_not_confirmed/i,
    message:
      "Please confirm your email first. Check your inbox for the verification link or code.",
  },
  {
    match: /user already registered|already been registered|already registered/i,
    message:
      "An account with this email already exists. Try signing in, or reset your password.",
  },
  {
    match: /(link|otp|token).*(invalid|expired)|invalid or has expired|otp_expired|token has expired/i,
    message: "This link or code has expired. Please request a new one.",
  },
  {
    match: /new password should be different|same_password/i,
    message: "Your new password must be different from your current one.",
  },
  {
    match: /password.*at least|weak.?password|password.*too (short|weak)/i,
    message: "That password is too weak. Please use at least 8 characters.",
  },
  {
    match: /for security purposes|you can only request this|only request this (after|once)/i,
    message: "You're doing that a bit too fast. Please wait a minute and try again.",
  },
  {
    match: /signups? (not allowed|disabled)/i,
    message: "New sign-ups are currently disabled. Please contact support.",
  },
  // ── Invalid credentials (before the generic permission rule) ──
  {
    match: /invalid login credentials/i,
    message: "Incorrect email or password.",
  },
  // ── Data / DB ──
  {
    match: /duplicate key value|already exists/i,
    message: "This record already exists. Check for an existing entry with the same details.",
  },
  {
    match: /violates foreign key/i,
    message:
      "This record is linked to other data and can't be changed or removed. Remove or update the linked records first.",
  },
  // ── Permission — also catches stripped RPC RAISE text like
  //    "requires org admin role" / "not authenticated" / "caller has no profile" ──
  {
    match: /row-level security|permission denied|insufficient[_ ]privilege|not authorized|requires? (org )?admin|requires .* role|not authenticated|caller has no profile/i,
    message: "You don't have permission to do this. Contact your administrator if you think you should.",
  },
  {
    match: /read-only transaction/i,
    message: "The system is temporarily in read-only mode. Try again in a few minutes.",
  },
  {
    match: /jwt|token.*expired|refresh_token/i,
    message: "Your session has expired. Please sign in again.",
  },
  // ── Network / timeout / availability ──
  {
    match: /failed to fetch|fetch failed|load failed|network( ?error|request failed)?|err_network|err_connection|\bdns\b|econnrefused|socket/i,
    message: "Couldn't reach the server. Check your internet connection and try again.",
  },
  {
    match: /timed out|timeout|etimedout|abort(ed|error)?|signal.*timed/i,
    message: "This took too long to respond. Check your connection and try again.",
  },
  {
    match: /http error \d{3}|\bhttp\s?\d{3}\b|service unavailable|bad gateway|gateway timeout/i,
    message: "The service is temporarily unavailable. Please try again shortly.",
  },
  {
    match: /quota_exceeded/i,
    message: "You've reached your plan's limit for this. Upgrade your plan to continue.",
  },
  {
    match: /rate limit|too many requests/i,
    message: "Too many attempts. Wait a moment and try again.",
  },
];

/** Words that mark a message as machine-speak, never fit for end users. */
const TECHNICAL_MARKERS =
  /violates|constraint|duplicate key|syntax|column|relation|schema|transaction|deadlock|null value|invalid input|sqlstate|pgrst|stack|undefined|\bnull\b|exception|threw:|incomplete response|\brpc\b|http \d{3}|_key\b|_fkey\b|_pkey\b/i;

/** A leading snake_case function-name prefix on a PL/pgSQL RAISE message. */
const RPC_PREFIX = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)+:\s*/i;

function extractParts(err: unknown): ErrorLike {
  if (typeof err === "string") return { message: err };
  if (err && typeof err === "object") {
    const e = err as Record<string, unknown>;
    return {
      code: typeof e.code === "string" ? e.code : undefined,
      message: typeof e.message === "string" ? e.message : undefined,
      details: typeof e.details === "string" ? e.details : undefined,
      hint: typeof e.hint === "string" ? e.hint : undefined,
    };
  }
  return {};
}

/**
 * Convert any thrown/returned error into a message safe to show end users.
 *
 * `fallback` overrides the generic last-resort text so call sites can say
 * something task-specific ("Couldn't save the product. Please try again.").
 */
export function friendlyErrorMessage(
  err: unknown,
  fallback: string = GENERIC_FALLBACK
): string {
  const { code, message = "", details = "" } = extractParts(err);
  // Strip a leading "snake_case_function: " prefix so the human-readable
  // remainder of a RAISE message can match a pattern and never renders raw.
  const stripped = message.replace(RPC_PREFIX, "").trim();
  const haystack = `${message} ${stripped} ${details}`;

  // 1. Known constraints — most precise, check first.
  for (const { match, message: friendly } of CONSTRAINT_MESSAGES) {
    if (match.test(haystack)) return friendly;
  }

  // 2. Error codes.
  if (code && CODE_MESSAGES[code]) return CODE_MESSAGES[code];

  // 3. Known raw-message patterns.
  for (const { match, message: friendly } of PATTERN_MESSAGES) {
    if (match.test(haystack)) return friendly;
  }

  // 4. Deliberately human messages (our own validation strings, RPCs that
  //    RAISE readable text) pass through — but only if they don't look
  //    technical and don't retain a function-name prefix.
  const candidate = stripped || message;
  if (
    candidate.length > 0 &&
    candidate.length <= 160 &&
    !TECHNICAL_MARKERS.test(candidate) &&
    !RPC_PREFIX.test(candidate)
  ) {
    return candidate;
  }

  // 5. Machine-speak we don't recognize — generic fallback.
  return fallback;
}
