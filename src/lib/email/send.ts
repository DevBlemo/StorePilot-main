import "server-only";
import { render } from "@react-email/render";
import type { ReactElement } from "react";
import { getResend, getFromAddress } from "./client";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type SendEmailInput = {
  to: string | string[];
  subject: string;
  /** React Email component instance — pre-rendered to HTML + plaintext. */
  template: ReactElement;
  /** Optional Reply-To header. */
  replyTo?: string;
  /** Optional tags forwarded to Resend for analytics + log filtering. */
  tags?: Array<{ name: string; value: string }>;
};

export type SendEmailResult =
  | { ok: true; id: string }
  | { ok: false; error: string };

/**
 * Centralised email send. Renders the React template to HTML + text,
 * dispatches via Resend, and never throws — failures come back as
 * { ok: false, error } so callers can decide whether to surface them
 * to the user or just log-and-continue (welcome emails, receipts, etc.
 * should NOT block the underlying user action if delivery fails).
 *
 * For dev convenience: if RESEND_API_KEY is missing we no-op with a
 * console warning instead of crashing — keeps local signup working
 * even before Resend is wired up.
 */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  if (!process.env.RESEND_API_KEY) {
    console.warn(
      `[email] RESEND_API_KEY missing — skipping send of "${input.subject}" to ${
        Array.isArray(input.to) ? input.to.join(",") : input.to
      }`
    );
    return { ok: false, error: "RESEND_API_KEY not configured" };
  }

  try {
    const [html, text] = await Promise.all([
      render(input.template),
      render(input.template, { plainText: true }),
    ]);

    const resend = getResend();
    const { data, error } = await resend.emails.send({
      from: getFromAddress(),
      to: input.to,
      subject: input.subject,
      html,
      text,
      replyTo: input.replyTo,
      tags: input.tags,
    });

    if (error) {
      console.error("[email] Resend rejected:", error);
      return {
        ok: false,
        error: friendlyErrorMessage(
          error,
          "The email couldn't be sent. Please try again."
        ),
      };
    }
    if (!data?.id) {
      return {
        ok: false,
        error: "The email couldn't be sent. Please try again.",
      };
    }
    return { ok: true, id: data.id };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown email error";
    console.error("[email] Send threw:", message);
    return { ok: false, error: message };
  }
}
