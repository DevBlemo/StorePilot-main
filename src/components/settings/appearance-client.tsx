"use client";

import { useActionState, useEffect, useState } from "react";
import { Palette, SunMoon, Type } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { ImageUploader } from "@/components/shared/image-uploader";
import { ColorPicker } from "@/components/ui/color-picker";
import { ThemeHint, ThemeSwitcher } from "@/components/ui/theme-switcher";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { SubmitButton } from "@/components/settings/submit-button";
import {
  updateThemeAction,
  type SettingsActionResult,
} from "@/lib/settings/actions";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

const PRESETS = [
  { primary: "#96ca2d", accent: "#bdf271", label: "Lime (default)" },
  { primary: "#059669", accent: "#34d399", label: "Emerald" },
  { primary: "#0284c7", accent: "#38bdf8", label: "Sky" },
  { primary: "#4f46e5", accent: "#818cf8", label: "Indigo" },
  { primary: "#db2777", accent: "#f472b6", label: "Pink" },
  { primary: "#ea580c", accent: "#fb923c", label: "Orange" },
  { primary: "#1f2937", accent: "#6b7280", label: "Slate" },
];

export function AppearanceClient() {
  const org = useAuthStore((s) => s.organisation);
  const setOrganisation = useAuthStore((s) => s.setOrganisation);
  const [state, action] = useActionState<
    SettingsActionResult | null,
    FormData
  >(updateThemeAction, null);

  const theme = org?.settings?.theme;
  const [primary, setPrimary] = useState(theme?.primary_color ?? "#96ca2d");
  const [accent, setAccent] = useState(theme?.accent_color ?? "#bdf271");
  const [displayName, setDisplayName] = useState(
    theme?.business_name_display ?? ""
  );
  const [logoUrl, setLogoUrl] = useState(theme?.logo_url ?? "");
  const [faviconUrl, setFaviconUrl] = useState(theme?.favicon_url ?? "");

  // Sync local form state to the server theme whenever it changes (e.g.
  // refetch after save, or initial async load). Tracked by primary_color as
  // a cheap identity so the reseed only fires when the theme actually
  // changes — React-blessed setState-during-render pattern, no effect.
  const themeKey = theme?.primary_color ?? null;
  const [prevThemeKey, setPrevThemeKey] = useState<string | null>(themeKey);
  if (theme && themeKey !== prevThemeKey) {
    setPrevThemeKey(themeKey);
    setPrimary(theme.primary_color);
    setAccent(theme.accent_color);
    setDisplayName(theme.business_name_display ?? "");
    setLogoUrl(theme.logo_url ?? "");
    setFaviconUrl(theme.favicon_url ?? "");
  }

  useEffect(() => {
    if (!state) return;
    if (!state.ok) {
      toast.error("Couldn't save appearance", { description: state.error });
      return;
    }
    toast.success(state.message ?? "Appearance saved");
    if (org) {
      setOrganisation({
        ...org,
        settings: {
          ...org.settings,
          theme: {
            primary_color: primary,
            accent_color: accent,
            business_name_display: displayName,
            logo_url: logoUrl || undefined,
            favicon_url: faviconUrl || undefined,
          },
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <div>
      <SettingsPageHeader
        title="Appearance"
        description="Your theme, plus the brand colors, display name, and logo. Primary color is used on buttons, active states, and highlights throughout the app."
      />

      {/* Outside the form: it applies the moment it's picked and belongs to
          this person and device, while everything below is saved for the
          whole business. */}
      <Card className="mb-4">
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <SunMoon className="h-4 w-4 text-primary" />
            Theme
          </CardTitle>
          <CardDescription>
            Choose how StorePilot looks for you. System matches your device and
            changes along with it.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <ThemeSwitcher className="max-w-md" />
          <ThemeHint />
        </CardContent>
      </Card>

      <form action={action} className="space-y-4">
        {/* Colors */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Palette className="h-4 w-4 text-primary" />
              Brand Colors
            </CardTitle>
            <CardDescription>
              Pick any colour on the wheel, type a hex code, or start from a preset.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <ColorField
                name="primary_color"
                label="Primary"
                value={primary}
                onChange={setPrimary}
              />
              <ColorField
                name="accent_color"
                label="Accent"
                value={accent}
                onChange={setAccent}
              />
            </div>

            <div>
              <Label className="text-xs mb-2 block">Presets</Label>
              <div className="flex flex-wrap gap-2">
                {PRESETS.map((p) => (
                  <button
                    key={p.label}
                    type="button"
                    onClick={() => {
                      setPrimary(p.primary);
                      setAccent(p.accent);
                    }}
                    className="group inline-flex items-center gap-2 rounded-md border border-input px-3 py-1.5 text-xs hover:bg-accent/30"
                  >
                    <span
                      className="h-4 w-4 rounded-sm border"
                      style={{ backgroundColor: p.primary }}
                    />
                    <span
                      className="h-4 w-4 rounded-sm border"
                      style={{ backgroundColor: p.accent }}
                    />
                    <span>{p.label}</span>
                  </button>
                ))}
              </div>
            </div>

            {/* Preview */}
            <div className="rounded-md border border-input p-4 space-y-3">
              <p className="text-xs font-medium text-muted-foreground">
                Preview
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  className="rounded-md px-4 py-2 text-sm font-medium text-white shadow-sm"
                  style={{ backgroundColor: primary }}
                >
                  Primary Button
                </button>
                <span
                  className="inline-flex items-center rounded-sm px-2.5 py-0.5 text-xs font-medium"
                  style={{
                    backgroundColor: accent + "33",
                    color: primary,
                  }}
                >
                  Accent Badge
                </span>
                <span className="text-sm" style={{ color: primary }}>
                  Linked text
                </span>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Display name + logo */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Type className="h-4 w-4 text-primary" />
              Display Name &amp; Logo
            </CardTitle>
            <CardDescription>
              Override the business name shown in the header and on receipts.
              Leave empty to use the legal business name.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="business_name_display">Display Name</Label>
              <Input
                id="business_name_display"
                name="business_name_display"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder={org?.name ?? "Your Business"}
              />
            </div>

            <div className="space-y-1.5">
              <Label>Logo</Label>
              {/* Upload is the normal way; the hidden field is what the form
                  submits, whichever way the URL got there. */}
              <ImageUploader
                value={logoUrl || null}
                onChange={(url) => setLogoUrl(url ?? "")}
                kind="logos"
                size="lg"
                helperText="Shown in the header, on receipts and on invoices. PNG, JPG, WebP or SVG up to 10 MB. A square or wide logo on a plain background works best."
              />
              <input type="hidden" name="logo_url" value={logoUrl} />
              <LinkInstead
                id="logo_url_link"
                value={logoUrl}
                onChange={setLogoUrl}
                placeholder="https://..."
              />
            </div>

            <div className="space-y-1.5">
              <Label>Favicon</Label>
              <ImageUploader
                value={faviconUrl || null}
                onChange={(url) => setFaviconUrl(url ?? "")}
                kind="favicons"
                size="sm"
                accept="image/png,image/svg+xml,image/webp"
                maxSizeBytes={1024 * 1024}
                helperText="The small icon in the browser tab. A square PNG, SVG or WebP up to 1 MB."
              />
              <input type="hidden" name="favicon_url" value={faviconUrl} />
              <LinkInstead
                id="favicon_url_link"
                value={faviconUrl}
                onChange={setFaviconUrl}
                placeholder="https://.../favicon.ico"
              />
            </div>
          </CardContent>
        </Card>

        <Separator />

        <div className="flex justify-end pb-4">
          <SubmitButton label="Save Appearance" />
        </div>
      </form>
    </div>
  );
}

/** For an image already hosted somewhere: paste its link instead. */
function LinkInstead({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (v: string) => void;
  placeholder: string;
}) {
  return (
    <details className="group text-xs">
      <summary className="w-fit cursor-pointer text-muted-foreground hover:text-foreground">
        Or use an image link instead
      </summary>
      <Input
        id={id}
        aria-label="Image link"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="mt-2"
      />
    </details>
  );
}

function ColorField({
  name,
  label,
  value,
  onChange,
}: {
  name: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label} Color</Label>
      <ColorPicker value={value} onChange={onChange} label={`${label} colour`} />
      <input type="hidden" name={name} value={value} />
    </div>
  );
}
