"use client";

import type { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";

export type UploadOrgAssetOpts = {
  supabase: ReturnType<typeof useSupabase>;
  orgId: string;
  /** Sub-folder under the org root (e.g. "logos", "signatures"). */
  kind: string;
  file: File;
};

/**
 * Upload a file to the public-read `org-assets` bucket and return its public
 * URL. Path convention: <org_id>/<kind>/<timestamp>-<safe-filename>.
 *
 * Filenames are sanitised so URLs stay valid (and predictable for cache
 * invalidation). The timestamp prefix prevents collisions if a user uploads
 * two files with the same name.
 */
export async function uploadOrgAsset(opts: UploadOrgAssetOpts): Promise<string> {
  const { supabase, orgId, kind, file } = opts;
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
  const path = `${orgId}/${kind}/${Date.now()}-${safeName}`;

  const { error } = await supabase.storage
    .from("org-assets")
    .upload(path, file, { cacheControl: "3600", upsert: false });
  if (error) {
    console.error("[uploadOrgAsset] upload failed:", error);
    throw new Error(
      friendlyErrorMessage(error, "Couldn't upload the image. Please try again.")
    );
  }

  const { data } = supabase.storage.from("org-assets").getPublicUrl(path);
  return data.publicUrl;
}
