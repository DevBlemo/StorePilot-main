"use client";

import { useState } from "react";
import { Loader2, Upload, X, ImageIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils/cn";
import { uploadOrgAsset } from "@/lib/storage/upload";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

interface ImageUploaderProps {
  /** Current public URL of the uploaded image, or null when nothing is set. */
  value: string | null | undefined;
  onChange: (next: string | null) => void;
  /** Storage sub-folder for organising uploads (e.g. "logos"). */
  kind: string;
  /** Accept attribute for the file input. Defaults to all common image types. */
  accept?: string;
  /** Hint shown beneath the upload control. */
  helperText?: string;
  /** Visual size of the preview thumbnail. */
  size?: "sm" | "md" | "lg";
  /** True when the parent form is mid-submit and the uploader should lock. */
  disabled?: boolean;
  /** Override the maximum file size in bytes (defaults to 10 MB). */
  maxSizeBytes?: number;
  className?: string;
}

const DEFAULT_ACCEPT =
  "image/jpeg,image/png,image/webp,image/gif,image/svg+xml,image/avif";
const DEFAULT_MAX_BYTES = 10 * 1024 * 1024;

/**
 * Drop-in image uploader backed by the public `org-assets` Supabase bucket.
 *
 * The component owns the upload state but stores nothing locally — it just
 * notifies the parent of the resulting public URL via `onChange`. That keeps
 * the form a single source of truth for what gets persisted.
 */
export function ImageUploader({
  value,
  onChange,
  kind,
  accept = DEFAULT_ACCEPT,
  helperText,
  size = "md",
  disabled,
  maxSizeBytes = DEFAULT_MAX_BYTES,
  className,
}: ImageUploaderProps) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const [uploading, setUploading] = useState(false);

  const previewSize =
    size === "sm" ? "h-12 w-12" : size === "lg" ? "h-24 w-24" : "h-16 w-16";

  async function handleFile(file: File) {
    if (!orgId) {
      toast.error("Couldn't upload the image", {
        description:
          "Your session is missing some information. Please refresh the page and try again.",
      });
      return;
    }
    if (file.size > maxSizeBytes) {
      toast.error("File is too large", {
        description: `Maximum size is ${(maxSizeBytes / 1024 / 1024).toFixed(
          0
        )} MB.`,
      });
      return;
    }
    setUploading(true);
    try {
      const url = await uploadOrgAsset({ supabase, orgId, kind, file });
      onChange(url);
    } catch (err) {
      toast.error("Couldn't upload the image", {
        description: friendlyErrorMessage(err, "Please try again."),
      });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className={cn("space-y-2", className)}>
      <div className="flex items-center gap-3">
        {/* Preview */}
        {value ? (
          // Public-read storage URLs — plain <img> avoids the next/image
          // remotePatterns dance for arbitrary org-uploaded assets.
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={value}
            alt="Preview"
            className={cn(
              previewSize,
              "rounded-md object-contain bg-muted shrink-0 border"
            )}
          />
        ) : (
          <div
            className={cn(
              previewSize,
              "rounded-md bg-muted flex items-center justify-center text-muted-foreground shrink-0 border"
            )}
          >
            <ImageIcon className="h-5 w-5" />
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label
            className={cn(
              "inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-2 text-sm sm:py-1.5 font-medium hover:bg-muted transition w-fit",
              (uploading || disabled) && "opacity-60 pointer-events-none"
            )}
          >
            {uploading ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            {value ? "Replace" : "Upload"}
            <input
              type="file"
              accept={accept}
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void handleFile(f);
                // Reset so picking the *same* file again still re-triggers
                // onChange (browsers swallow change events otherwise).
                e.target.value = "";
              }}
              disabled={uploading || disabled}
            />
          </label>
          {value && !uploading && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-destructive hover:text-destructive w-fit"
              onClick={() => onChange(null)}
              disabled={disabled}
            >
              <X className="mr-1 h-3.5 w-3.5" />
              Remove
            </Button>
          )}
        </div>
      </div>

      {helperText && (
        <p className="text-xs text-muted-foreground">{helperText}</p>
      )}
    </div>
  );
}
