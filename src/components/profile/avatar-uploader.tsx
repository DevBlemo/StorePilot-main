"use client";

import { useRef, useState, useTransition } from "react";
import { Camera, Loader2, Trash2 } from "lucide-react";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/client";
import { updateAvatarAction } from "@/lib/profile/actions";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

interface AvatarUploaderProps {
  userId: string;
  initials: string;
  currentAvatarUrl?: string | null;
}

const MAX_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPT = "image/jpeg,image/png,image/webp,image/gif";

export function AvatarUploader({
  userId,
  initials,
  currentAvatarUrl,
}: AvatarUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(
    currentAvatarUrl ?? null
  );
  const [uploading, setUploading] = useState(false);
  const [isPending, startTransition] = useTransition();
  const setUser = useAuthStore((s) => s.setUser);
  const user = useAuthStore((s) => s.user);

  async function handleFile(file: File) {
    if (file.size > MAX_BYTES) {
      toast.error("File must be under 5 MB");
      return;
    }
    if (!file.type.startsWith("image/")) {
      toast.error("File must be an image");
      return;
    }

    setUploading(true);
    try {
      const supabase = createClient();
      const ext = file.name.split(".").pop() ?? "jpg";
      // Stable path per user so old avatars are overwritten — no orphan files.
      const path = `${userId}/avatar-${Date.now()}.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("avatars")
        .upload(path, file, { upsert: true, contentType: file.type });

      if (uploadError) {
        console.error("[avatar-uploader] upload failed:", uploadError);
        toast.error("Couldn't upload your photo", {
          description: friendlyErrorMessage(
            uploadError,
            "Please try a different image."
          ),
        });
        setUploading(false);
        return;
      }

      const {
        data: { publicUrl },
      } = supabase.storage.from("avatars").getPublicUrl(path);

      // Bust the browser cache after overwrites
      const urlWithBust = `${publicUrl}?v=${Date.now()}`;

      startTransition(async () => {
        const result = await updateAvatarAction(urlWithBust);
        if (!result.ok) {
          toast.error("Couldn't update your photo", {
            description: result.error,
          });
        } else {
          setPreviewUrl(urlWithBust);
          if (user) setUser({ ...user, avatar_url: urlWithBust });
          toast.success("Profile photo updated");
        }
        setUploading(false);
      });
    } catch (err) {
      toast.error("Couldn't upload your photo", {
        description: friendlyErrorMessage(err, "Please try again."),
      });
      setUploading(false);
    }
  }

  async function handleRemove() {
    setUploading(true);
    startTransition(async () => {
      const result = await updateAvatarAction(null);
      if (!result.ok) {
        toast.error("Couldn't remove your photo", {
          description: result.error,
        });
      } else {
        setPreviewUrl(null);
        if (user) setUser({ ...user, avatar_url: null });
        toast.success("Profile photo removed");
      }
      setUploading(false);
    });
  }

  const busy = uploading || isPending;

  return (
    <div className="flex items-center gap-3 sm:gap-4">
      <Avatar className="h-16 w-16 shrink-0 sm:h-20 sm:w-20">
        {previewUrl && <AvatarImage src={previewUrl} alt="Profile" />}
        <AvatarFallback className="bg-primary text-primary-foreground text-xl font-semibold">
          {initials}
        </AvatarFallback>
      </Avatar>

      <div className="min-w-0 space-y-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => fileInputRef.current?.click()}
            disabled={busy}
          >
            {busy ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <Camera className="mr-2 h-4 w-4" />
            )}
            {previewUrl ? "Change" : "Upload"}
          </Button>
          {previewUrl && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={handleRemove}
              disabled={busy}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          JPG, PNG, WEBP or GIF. Max 5 MB.
        </p>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPT}
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
          e.target.value = "";
        }}
      />
    </div>
  );
}
