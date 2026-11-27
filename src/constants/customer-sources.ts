/**
 * Where a customer came from — the channels a shop in this market actually
 * sells through. Stored on customers.acquisition_source as the `value`;
 * anything typed under "Other" is stored as typed and shown as-is, so a shop
 * can track a channel this list doesn't know without any code change.
 */
export const CUSTOMER_SOURCES = [
  { value: "walk_in", label: "Walk-in" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram", label: "Instagram" },
  { value: "tiktok", label: "TikTok" },
  { value: "facebook", label: "Facebook" },
  { value: "snapchat", label: "Snapchat" },
  { value: "x", label: "X (Twitter)" },
  { value: "jiji", label: "Jiji" },
  { value: "jumia", label: "Jumia" },
  { value: "tonaton", label: "Tonaton" },
  { value: "google", label: "Google / Website" },
  { value: "friends_family", label: "Family & friends" },
  { value: "referral", label: "Referral" },
  { value: "flyer", label: "Flyer / signboard" },
  { value: "radio_tv", label: "Radio / TV" },
  { value: "market", label: "Market / fair" },
] as const;

const LABELS = new Map<string, string>(
  CUSTOMER_SOURCES.map((s) => [s.value, s.label])
);

/** Display label for a stored source: known key → its label, else as typed. */
export function customerSourceLabel(value: string | null | undefined): string | null {
  if (!value) return null;
  return LABELS.get(value) ?? value;
}

export function isKnownCustomerSource(value: string | null | undefined): boolean {
  return !!value && LABELS.has(value);
}
