import type {
  InvoiceFont,
  InvoiceStyle,
  InvoiceTemplate,
  Organisation,
} from "@/types/database";

/**
 * How an organisation's invoices look, with every default filled in.
 *
 * The saved template (settings.invoice_template) only holds what the owner
 * changed. Everything that draws an invoice (the document, the settings
 * preview, the email) reads it through resolveInvoiceTemplate, so they
 * agree on the defaults and an invoice saved before a new option existed
 * keeps looking exactly as it did.
 */

export const DEFAULT_ACCENT = "#96ca2d";

export const INVOICE_STYLES: {
  value: InvoiceStyle;
  label: string;
  description: string;
}[] = [
  { value: "classic", label: "Classic", description: "Coloured rule and table heading" },
  { value: "modern", label: "Modern", description: "Full colour header band" },
  { value: "minimal", label: "Minimal", description: "Clean, colour only on the title" },
  { value: "bold", label: "Bold", description: "Large title and a coloured total" },
];

export const INVOICE_FONTS: { value: InvoiceFont; label: string; stack: string }[] = [
  {
    value: "sans",
    label: "Clean",
    stack:
      'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  },
  {
    value: "serif",
    label: "Elegant",
    stack: 'Georgia, Cambria, "Times New Roman", Times, serif',
  },
  {
    value: "mono",
    label: "Typewriter",
    stack: 'ui-monospace, "SF Mono", Menlo, Consolas, "Courier New", monospace',
  },
];

/** Ready-made colours. Any hex colour can still be picked by hand. */
export const COLOUR_PRESETS: { name: string; hex: string }[] = [
  { name: "Lime", hex: "#96ca2d" },
  { name: "Forest", hex: "#2f6b3a" },
  { name: "Ocean", hex: "#1d4ed8" },
  { name: "Navy", hex: "#1e293b" },
  { name: "Royal", hex: "#6d28d9" },
  { name: "Rose", hex: "#be185d" },
  { name: "Crimson", hex: "#b91c1c" },
  { name: "Amber", hex: "#d97706" },
  { name: "Gold", hex: "#ca8a04" },
  { name: "Teal", hex: "#0f766e" },
  { name: "Charcoal", hex: "#374151" },
  { name: "Black", hex: "#000000" },
];

export const LOGO_SIZES = { sm: 48, md: 64, lg: 96 } as const;

export const HEX_RE = /^#[0-9a-f]{6}$/i;

export type ResolvedInvoiceTemplate = Required<
  Omit<InvoiceTemplate, "logo_url" | "signature_url" | "tax_id">
> & {
  logo_url: string | null;
  signature_url: string | null;
  tax_id: string;
  businessName: string;
  /** Text colour that stays readable on the accent (white or near-black). */
  onAccent: string;
  /** The accent at ~8% strength, for tinted rows and boxes. */
  accentTint: string;
  fontStack: string;
  logoPx: number;
};

export function resolveInvoiceTemplate(
  organisation: Pick<Organisation, "name" | "settings"> | null
): ResolvedInvoiceTemplate {
  const tpl: InvoiceTemplate = organisation?.settings?.invoice_template ?? {};
  const theme = organisation?.settings?.theme;
  const accent =
    [tpl.primary_color, theme?.primary_color].find((c) => c && HEX_RE.test(c)) ??
    DEFAULT_ACCENT;
  const font = tpl.font ?? "sans";
  const logoSize = tpl.logo_size ?? "md";

  return {
    style: tpl.style ?? "classic",
    font,
    primary_color: accent,
    logo_url: tpl.logo_url || theme?.logo_url || null,
    logo_size: logoSize,
    show_business_name: tpl.show_business_name ?? true,
    business_address: tpl.business_address ?? "",
    business_phone: tpl.business_phone ?? "",
    business_email: tpl.business_email ?? "",
    business_website: tpl.business_website ?? "",
    document_title: tpl.document_title?.trim() || "Invoice",
    bill_to_label: tpl.bill_to_label?.trim() || "Billed to",
    show_tax_column: tpl.show_tax_column ?? true,
    show_item_descriptions: tpl.show_item_descriptions ?? true,
    show_payment_history: tpl.show_payment_history ?? true,
    show_status_badge: tpl.show_status_badge ?? true,
    show_powered_by: tpl.show_powered_by ?? true,
    terms: tpl.terms ?? "",
    footer: tpl.footer ?? "",
    signature_label: tpl.signature_label ?? "",
    signature_url: tpl.signature_url || null,
    show_tax_id: tpl.show_tax_id ?? false,
    tax_id: tpl.tax_id ?? "",
    bank_details: tpl.bank_details ?? "",
    businessName:
      theme?.business_name_display || organisation?.name || "Your business",
    onAccent: readableOn(accent),
    accentTint: withAlpha(accent, 0.08),
    fontStack: INVOICE_FONTS.find((f) => f.value === font)?.stack ?? INVOICE_FONTS[0].stack,
    logoPx: LOGO_SIZES[logoSize] ?? LOGO_SIZES.md,
  };
}

/** White on dark colours, near-black on light ones (WCAG relative luminance). */
export function readableOn(hex: string): string {
  const [r, g, b] = rgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // Contrast against white vs against #111: pick whichever is higher.
  const vsWhite = 1.05 / (lum + 0.05);
  const vsDark = (lum + 0.05) / 0.0555;
  return vsWhite >= vsDark ? "#ffffff" : "#111111";
}

export function withAlpha(hex: string, alpha: number): string {
  const [r, g, b] = rgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function rgb(hex: string): [number, number, number] {
  const h = HEX_RE.test(hex) ? hex.slice(1) : DEFAULT_ACCENT.slice(1);
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}
