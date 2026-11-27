import "server-only";
import { Resend } from "resend";

/**
 * Lazy-init Resend client. We resolve env vars on first call rather than at
 * module import so that build-time imports (eg. in route bundles where the
 * env var hasn't been pulled yet) don't crash the build.
 *
 * RESEND_API_KEY is server-only. Never expose to the client.
 */
let _client: Resend | null = null;

export function getResend(): Resend {
  if (_client) return _client;

  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    throw new Error(
      "RESEND_API_KEY is not set. Add it to .env.local (local) or Vercel env vars (deploy). " +
        "Get a key at https://resend.com/api-keys."
    );
  }
  _client = new Resend(apiKey);
  return _client;
}

/**
 * Default From identity for all transactional email. Comes from env so the
 * same template ships from different addresses across dev / staging / prod.
 */
export function getFromAddress(): string {
  const email = process.env.RESEND_FROM_EMAIL;
  const name = process.env.RESEND_FROM_NAME ?? "StorePilot";
  if (!email) {
    throw new Error(
      "RESEND_FROM_EMAIL is not set. Use a verified-domain address eg noreply@send.yourdomain.com."
    );
  }
  return `${name} <${email}>`;
}
