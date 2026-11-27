"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

/**
 * Marketing "Talk to sales" form handler.
 *
 * Submissions land in the `contact_requests` table — anon insert is
 * allowed by RLS, reads are platform-admin only. Topic + plan code are
 * captured from the URL so the team knows which CTA the prospect clicked.
 *
 * Light validation only — anything stricter belongs in the database
 * (CHECK constraints already guard email shape, status enum, etc.).
 */

export type ContactFormResult =
  | { ok: true }
  | { ok: false; error: string };

export async function submitContactRequest(
  _prev: ContactFormResult | null,
  formData: FormData
): Promise<ContactFormResult> {
  const name = String(formData.get("name") ?? "").trim();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const businessName = String(formData.get("businessName") ?? "").trim();
  const phone = String(formData.get("phone") ?? "").trim();
  const message = String(formData.get("message") ?? "").trim();
  const topic = String(formData.get("topic") ?? "").trim() || null;
  const planCode = String(formData.get("planCode") ?? "").trim() || null;

  if (!name) return { ok: false, error: "Please enter your name" };
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, error: "Please enter a valid email address" };
  }
  if (!message || message.length < 10) {
    return {
      ok: false,
      error: "Please tell us a bit more about what you're looking for",
    };
  }

  // Best-effort context capture for triage.
  const h = await headers();
  const userAgent = h.get("user-agent");
  const forwardedFor = h.get("x-forwarded-for");
  const ipAddress = forwardedFor ? forwardedFor.split(",")[0]?.trim() : null;

  const supabase = await createClient();
  const { error } = await supabase.from("contact_requests").insert({
    name,
    email,
    business_name: businessName || null,
    phone: phone || null,
    message,
    topic,
    plan_code: planCode,
    user_agent: userAgent,
    ip_address: ipAddress,
  });

  if (error) {
    return {
      ok: false,
      error: friendlyErrorMessage(
        error,
        "Couldn't submit your request. Please try again."
      ),
    };
  }

  return { ok: true };
}
