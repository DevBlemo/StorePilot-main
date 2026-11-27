"use client";

import { useState } from "react";
import { Image as ImageIcon, Loader2, Upload, X, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils/cn";
import { uploadProductImage } from "@/hooks/use-products";
import { useSupabase } from "@/hooks/use-supabase";
import { friendlyErrorMessage } from "@/lib/utils/friendly-error";
import { toast } from "@/lib/toast";
import { useAuthStore } from "@/stores/auth-store";
import type { ProductDisplayShape } from "@/types/database";

export const PRODUCT_COLORS = [
  "#9ca3af", // default neutral grey
  "#ef4444", // red
  "#ec4899", // pink
  "#f59e0b", // orange / amber
  "#a3e635", // lime
  "#22c55e", // green
  "#3b82f6", // blue
  "#a855f7", // purple
] as const;

const SHAPES: { value: ProductDisplayShape; label: string }[] = [
  { value: "square", label: "Square" },
  { value: "circle", label: "Circle" },
  { value: "scallop", label: "Scallop" },
  { value: "hexagon", label: "Hexagon" },
];

export type RepresentationValue = {
  mode: "shape" | "image";
  display_color: string | null;
  display_shape: ProductDisplayShape | null;
  image_url: string | null;
};

interface RepresentationPickerProps {
  value: RepresentationValue;
  onChange: (next: RepresentationValue) => void;
  productId?: string;
  disabled?: boolean;
}

export function RepresentationPicker({
  value,
  onChange,
  productId,
  disabled,
}: RepresentationPickerProps) {
  const supabase = useSupabase();
  const orgId = useAuthStore((s) => s.organisation?.id);
  const [uploading, setUploading] = useState(false);

  function setMode(mode: "shape" | "image") {
    onChange({ ...value, mode });
  }

  async function handleFile(file: File) {
    if (!orgId) {
      toast.error("Couldn't upload the image", {
        description: "No organisation selected",
      });
      return;
    }
    setUploading(true);
    try {
      // For new products we upload under a "new" pseudo-folder. The product
      // row is created right after the form submits — the URL stays valid
      // because the bucket is public-read, regardless of the folder name.
      const url = await uploadProductImage({
        supabase,
        orgId,
        productId: productId ?? "new",
        file,
      });
      onChange({ ...value, image_url: url, mode: "image" });
    } catch (err) {
      toast.error("Couldn't upload the image", {
        description: friendlyErrorMessage(err, "Please try again."),
      });
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-4 rounded-lg border bg-card p-4">
      <div>
        <Label className="text-base">Representation on POS</Label>
        <p className="text-xs text-muted-foreground">
          Pick a colour and shape, or upload a product photo.
        </p>
      </div>

      {/* Mode toggle */}
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <ModeRadio
          checked={value.mode === "shape"}
          onSelect={() => setMode("shape")}
          label="Color and shape"
        />
        <ModeRadio
          checked={value.mode === "image"}
          onSelect={() => setMode("image")}
          label="Image"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        {/* Left column — controls vary by mode */}
        <div className="space-y-3">
          {value.mode === "shape" ? (
            <>
              <div>
                <Label className="text-xs text-muted-foreground">Color</Label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {PRODUCT_COLORS.map((color, idx) => {
                    const selected =
                      (value.display_color ?? PRODUCT_COLORS[0]) === color;
                    return (
                      <button
                        type="button"
                        key={color}
                        onClick={() =>
                          onChange({ ...value, display_color: color })
                        }
                        className={cn(
                          "h-10 w-10 rounded-md border-2 flex items-center justify-center transition",
                          selected
                            ? "border-foreground/70"
                            : "border-transparent hover:border-muted-foreground/40"
                        )}
                        style={{ backgroundColor: color }}
                        aria-label={`Color ${idx + 1}`}
                        disabled={disabled}
                      >
                        {selected && (
                          <Check
                            className={cn(
                              "h-4 w-4",
                              idx === 0 ? "text-black/70" : "text-white"
                            )}
                          />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <Label className="text-xs text-muted-foreground">Shape</Label>
                <div className="mt-2 flex flex-wrap gap-2">
                  {SHAPES.map((shape) => {
                    const selected =
                      (value.display_shape ?? "square") === shape.value;
                    return (
                      <button
                        type="button"
                        key={shape.value}
                        onClick={() =>
                          onChange({ ...value, display_shape: shape.value })
                        }
                        className={cn(
                          "h-10 w-10 border-2 flex items-center justify-center transition",
                          selected
                            ? "border-foreground/70"
                            : "border-muted-foreground/30 hover:border-muted-foreground/60",
                          shapeClass(shape.value)
                        )}
                        aria-label={shape.label}
                        title={shape.label}
                        disabled={disabled}
                      >
                        {selected && <Check className="h-4 w-4" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          ) : (
            <div>
              <Label className="text-xs text-muted-foreground">
                Product image
              </Label>
              <div className="mt-2 flex items-center gap-3">
                <label
                  className={cn(
                    "inline-flex cursor-pointer items-center gap-2 rounded-md border bg-background px-3 py-1.5 text-sm font-medium hover:bg-muted transition",
                    (uploading || disabled) && "opacity-60 pointer-events-none"
                  )}
                >
                  {uploading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Upload className="h-4 w-4" />
                  )}
                  {value.image_url ? "Replace image" : "Upload image"}
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="sr-only"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleFile(f);
                      e.target.value = "";
                    }}
                    disabled={uploading || disabled}
                  />
                </label>
                {value.image_url && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      onChange({ ...value, image_url: null })
                    }
                    disabled={disabled || uploading}
                  >
                    <X className="mr-1.5 h-3.5 w-3.5" /> Remove
                  </Button>
                )}
              </div>
              <p className="mt-1.5 text-xs text-muted-foreground">
                JPG, PNG, WebP, or GIF · max 5 MB
              </p>
            </div>
          )}
        </div>

        {/* Right column — live preview */}
        <RepresentationPreview value={value} />
      </div>
    </div>
  );
}

function ModeRadio({
  checked,
  onSelect,
  label,
}: {
  checked: boolean;
  onSelect: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className="flex items-center gap-2 text-sm"
    >
      <span
        className={cn(
          "flex h-4 w-4 items-center justify-center rounded-full border-2",
          checked ? "border-primary" : "border-muted-foreground/40"
        )}
      >
        {checked && <span className="h-2 w-2 rounded-full bg-primary" />}
      </span>
      <span className={checked ? "font-medium" : ""}>{label}</span>
    </button>
  );
}

/** Live preview of the current representation. */
export function RepresentationPreview({
  value,
  size = "lg",
}: {
  value: RepresentationValue;
  size?: "sm" | "md" | "lg";
}) {
  const sizeClass = size === "sm" ? "h-10 w-10" : size === "md" ? "h-16 w-16" : "h-28 w-28";

  if (value.mode === "image" && value.image_url) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={value.image_url}
        alt="Product preview"
        className={cn(sizeClass, "rounded-md object-cover bg-muted shrink-0")}
      />
    );
  }

  if (value.mode === "image" && !value.image_url) {
    return (
      <div
        className={cn(
          sizeClass,
          "rounded-md bg-muted flex items-center justify-center text-muted-foreground shrink-0"
        )}
      >
        <ImageIcon className="h-6 w-6" />
      </div>
    );
  }

  const color = value.display_color ?? PRODUCT_COLORS[0];
  const shape = value.display_shape ?? "square";
  return (
    <div
      className={cn(sizeClass, "shrink-0", shapeClass(shape))}
      style={{ backgroundColor: color }}
    />
  );
}

/** Tailwind class fragment that gives the swatch its outline shape. */
function shapeClass(shape: ProductDisplayShape): string {
  switch (shape) {
    case "circle":
      return "rounded-full";
    case "scallop":
      return "scallop-shape rounded-md";
    case "hexagon":
      return "hexagon-shape";
    default:
      return "rounded-md";
  }
}
