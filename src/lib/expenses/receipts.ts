"use client";

import type { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

const MAX_RECEIPT_BYTES = 10 * 1024 * 1024; // matches the bucket limit
const ALLOWED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/pdf",
]);

export function validateReceiptFile(file: File): string | null {
  if (!ALLOWED_TYPES.has(file.type)) {
    return "Receipts can be a photo (JPG, PNG, WebP) or a PDF.";
  }
  if (file.size > MAX_RECEIPT_BYTES) {
    return "The receipt file is too large — keep it under 10 MB.";
  }
  return null;
}

/**
 * Upload a receipt to the PRIVATE `receipts` bucket and return its storage
 * path (not a URL — the bucket has no public reads). Path convention mirrors
 * uploadOrgAsset: <org_id>/expenses/<timestamp>-<safe-filename>.
 */
export async function uploadReceipt(opts: {
  supabase: ReturnType<typeof useSupabase>;
  orgId: string;
  file: File;
}): Promise<string> {
  const { supabase, orgId, file } = opts;

  const invalid = validateReceiptFile(file);
  if (invalid) throw new Error(invalid);

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${orgId}/expenses/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from("receipts")
    .upload(path, file, { cacheControl: "3600", upsert: false });
  if (error) {
    console.error("[uploadReceipt] upload failed:", error);
    throw new Error(
      friendlyErrorMessage(error, "Couldn't upload the receipt. Please try again.")
    );
  }
  return path;
}

/** Short-lived signed URL for viewing a receipt from the private bucket. */
export async function receiptSignedUrl(
  supabase: ReturnType<typeof useSupabase>,
  path: string
): Promise<string> {
  const { data, error } = await supabase.storage
    .from("receipts")
    .createSignedUrl(path, 60 * 60);
  if (error || !data?.signedUrl) {
    throw new Error(
      friendlyErrorMessage(error, "Couldn't open the receipt. Please try again.")
    );
  }
  return data.signedUrl;
}
