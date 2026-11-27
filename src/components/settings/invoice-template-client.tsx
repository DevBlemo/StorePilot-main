"use client";

import {
  useActionState,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Building2,
  Check,
  CreditCard,
  Eye,
  LayoutTemplate,
  Palette,
  PenTool,
  RotateCcw,
  StickyNote,
  Type,
} from "lucide-react";
import { ImageUploader } from "@/components/shared/image-uploader";
import { ColorPicker } from "@/components/ui/color-picker";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { SubmitButton } from "@/components/settings/submit-button";
import {
  updateInvoiceTemplateAction,
  type SettingsActionResult,
} from "@/lib/settings/actions";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils/cn";
import { InvoicePreview } from "@/components/invoices/invoice-preview";
import {
  COLOUR_PRESETS,
  DEFAULT_ACCENT,
  HEX_RE,
  INVOICE_FONTS,
  INVOICE_STYLES,
  readableOn,
} from "@/lib/invoices/template";
import type {
  Invoice,
  InvoiceItem,
  InvoicePayment,
  InvoiceStyle,
  InvoiceTemplate,
} from "@/types/database";

/**
 * Invoice design: how every invoice the business sends looks.
 *
 * Edits a draft of settings.invoice_template and renders it live with the
 * real InvoicePreview, so what you see here is exactly what prints. Nothing
 * is stored until Save; the server re-checks every field.
 */

const SAMPLE_ITEMS: InvoiceItem[] = [
  {
    id: "demo-1",
    invoice_id: "demo",
    name: "Queen size duvet set",
    description: "Cotton, white, with 2 pillow cases",
    product_id: null,
    variant_id: null,
    quantity: 2,
    unit_price: 450,
    discount_amount: 0,
    tax_rate: 0.15,
    tax_amount: 135,
    total_amount: 1035,
    position: 0,
    created_at: new Date().toISOString(),
  },
  {
    id: "demo-2",
    invoice_id: "demo",
    name: "Delivery within Accra",
    description: null,
    product_id: null,
    variant_id: null,
    quantity: 1,
    unit_price: 50,
    discount_amount: 0,
    tax_rate: 0,
    tax_amount: 0,
    total_amount: 50,
    position: 1,
    created_at: new Date().toISOString(),
  },
];

const SAMPLE_PAYMENTS: InvoicePayment[] = [
  {
    id: "demo-pay",
    invoice_id: "demo",
    org_id: "demo",
    amount: 500,
    method: "mobile_money",
    reference: "MTN 4471",
    paid_at: new Date().toISOString(),
    notes: null,
    recorded_by: null,
    created_at: new Date().toISOString(),
  } as InvoicePayment,
];

/** What a fresh template looks like: the defaults resolveInvoiceTemplate applies. */
const DEFAULT_DRAFT: InvoiceTemplate = {
  style: "classic",
  font: "sans",
  logo_size: "md",
  show_business_name: true,
  document_title: "Invoice",
  bill_to_label: "Billed to",
  show_tax_column: true,
  show_item_descriptions: true,
  show_payment_history: true,
  show_status_badge: true,
  show_powered_by: true,
  footer: "Thank you for your business.",
  signature_label: "Authorised signatory",
  show_tax_id: false,
};

export function InvoiceTemplateClient() {
  const org = useAuthStore((s) => s.organisation);
  const setOrganisation = useAuthStore((s) => s.setOrganisation);
  const branch = useAuthStore((s) => s.currentBranch);

  const [state, action] = useActionState<SettingsActionResult | null, FormData>(
    updateInvoiceTemplateAction,
    null
  );

  const brandColour = org?.settings?.theme?.primary_color ?? DEFAULT_ACCENT;
  const [draft, setDraft] = useState<InvoiceTemplate>(() => ({
    ...DEFAULT_DRAFT,
    primary_color: brandColour,
    ...(org?.settings?.invoice_template ?? {}),
  }));
  const [prefix, setPrefix] = useState(org?.settings?.invoice_prefix ?? "INV-");
  const [previewAs, setPreviewAs] = useState<"a4" | "thermal">("a4");
  const [previewPaid, setPreviewPaid] = useState(false);

  const set = <K extends keyof InvoiceTemplate>(key: K, value: InvoiceTemplate[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const colour = draft.primary_color ?? brandColour;
  const colourValid = HEX_RE.test(colour);

  useEffect(() => {
    if (!state) return;
    if (!state.ok) {
      toast.error("Couldn't save the invoice design", { description: state.error });
      return;
    }
    toast.success(state.message ?? "Invoice design saved");
    if (org) {
      setOrganisation({
        ...org,
        settings: { ...org.settings, invoice_template: draft, invoice_prefix: prefix },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const nextNumber = `${prefix}${String(org?.settings?.invoice_next_number ?? 1).padStart(6, "0")}`;

  const previewInvoice = useMemo<Invoice>(() => {
    const today = new Date();
    const total = 1085;
    const paid = previewPaid ? 500 : 0;
    return {
      id: "demo",
      org_id: org?.id ?? "demo",
      branch_id: null,
      customer_id: null,
      invoice_number: nextNumber,
      status: previewPaid ? "partial" : "sent",
      issue_date: today.toISOString().slice(0, 10),
      due_date: new Date(today.getTime() + 14 * 86_400_000).toISOString().slice(0, 10),
      customer_name: "Adwoa Mensah",
      customer_email: "adwoa@example.com",
      customer_phone: "+233 24 000 0000",
      customer_address: "12 Oxford Street\nOsu, Accra",
      currency: "GHS",
      subtotal: 950,
      discount_amount: 0,
      tax_amount: 135,
      total_amount: total,
      paid_amount: paid,
      balance_amount: total - paid,
      notes: null,
      terms: null,
      footer: null,
      source_order_id: null,
      parent_invoice_id: null,
      is_recurring: false,
      recurring_interval: null,
      next_run_at: null,
      created_by: null,
      sent_at: null,
      viewed_at: null,
      cancelled_at: null,
      cancelled_by: null,
      created_at: today.toISOString(),
      updated_at: today.toISOString(),
    };
  }, [org?.id, nextNumber, previewPaid]);

  const previewOrg = useMemo(
    () =>
      org
        ? {
            ...org,
            settings: {
              ...org.settings,
              // An unfinished hex code previews as the last valid colour.
              invoice_template: { ...draft, primary_color: colourValid ? colour : brandColour },
            },
          }
        : null,
    [org, draft, colour, colourValid, brandColour]
  );

  function fillFromBranch() {
    if (!branch) return;
    setDraft((d) => ({
      ...d,
      business_address: branch.address ?? d.business_address,
      business_phone: branch.phone ?? d.business_phone,
      business_email: branch.email ?? d.business_email,
    }));
  }

  return (
    <div>
      <SettingsPageHeader
        title="Invoice design"
        description="Make every invoice look like your business: layout, colours, logo, details and wording."
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <form action={action} className="min-w-0 space-y-4">
          <input
            type="hidden"
            name="template"
            value={JSON.stringify({ ...draft, invoice_prefix: prefix })}
          />

          {/* ── Layout ── */}
          <Section icon={LayoutTemplate} title="Layout" description="The overall look of the page.">
            <div className="grid grid-cols-2 gap-3">
              {INVOICE_STYLES.map((s) => (
                <StyleTile
                  key={s.value}
                  style={s.value}
                  label={s.label}
                  description={s.description}
                  colour={colourValid ? colour : brandColour}
                  selected={(draft.style ?? "classic") === s.value}
                  onSelect={() => set("style", s.value)}
                />
              ))}
            </div>
            <div className="space-y-1.5">
              <Label>Font</Label>
              <div className="grid grid-cols-3 gap-2">
                {INVOICE_FONTS.map((f) => (
                  <Choice
                    key={f.value}
                    selected={(draft.font ?? "sans") === f.value}
                    onSelect={() => set("font", f.value)}
                  >
                    <span style={{ fontFamily: f.stack }} className="text-base">
                      Aa
                    </span>
                    <span className="text-xs">{f.label}</span>
                  </Choice>
                ))}
              </div>
            </div>
          </Section>

          {/* ── Colour ── */}
          <Section icon={Palette} title="Colour" description="Used for headings, the table and totals.">
            <div className="flex flex-wrap gap-2">
              {COLOUR_PRESETS.map((p) => {
                const on = colour.toLowerCase() === p.hex;
                return (
                  <button
                    key={p.hex}
                    type="button"
                    title={p.name}
                    aria-label={`${p.name} colour`}
                    aria-pressed={on}
                    onClick={() => set("primary_color", p.hex)}
                    className={cn(
                      "flex h-9 w-9 items-center justify-center rounded-full ring-offset-2 ring-offset-background transition-shadow",
                      on ? "ring-2 ring-foreground" : "hover:ring-2 hover:ring-border"
                    )}
                    style={{ backgroundColor: p.hex }}
                  >
                    {on && <Check className="h-4 w-4" style={{ color: readableOn(p.hex) }} />}
                  </button>
                );
              })}
            </div>
            <div className="flex items-center gap-2">
              <ColorPicker
                value={colourValid ? colour : brandColour}
                onChange={(hex) => set("primary_color", hex)}
                label="Invoice colour"
                className="flex-1"
              />
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={() => set("primary_color", brandColour)}
              >
                Use brand colour
              </Button>
            </div>
            {!colourValid && (
              <p className="text-xs text-destructive">Enter a 6-digit hex code, e.g. #96ca2d.</p>
            )}
          </Section>

          {/* ── Logo ── */}
          <Section icon={Building2} title="Logo and business details" description="Printed at the top of every invoice.">
            <div className="space-y-1.5">
              <Label>Logo</Label>
              <ImageUploader
                value={draft.logo_url || null}
                onChange={(url) => set("logo_url", url ?? undefined)}
                kind="logos"
                size="lg"
                helperText="Leave blank to use your brand logo. JPG, PNG, WebP, SVG up to 10 MB."
              />
            </div>
            <div className="space-y-1.5">
              <Label>Logo size</Label>
              <div className="grid grid-cols-3 gap-2">
                {(["sm", "md", "lg"] as const).map((sz) => (
                  <Choice
                    key={sz}
                    selected={(draft.logo_size ?? "md") === sz}
                    onSelect={() => set("logo_size", sz)}
                  >
                    <span className="text-sm">{{ sm: "Small", md: "Medium", lg: "Large" }[sz]}</span>
                  </Choice>
                ))}
              </div>
            </div>
            <ToggleRow
              label="Show business name"
              hint="Turn off if your logo already includes it."
              checked={draft.show_business_name ?? true}
              onChange={(v) => set("show_business_name", v)}
            />

            <div className="flex items-center justify-between gap-2 pt-2">
              <Label>Contact details</Label>
              {branch && (branch.address || branch.phone || branch.email) && (
                <Button type="button" variant="outline" size="sm" onClick={fillFromBranch}>
                  Fill from {branch.name}
                </Button>
              )}
            </div>
            <Textarea
              aria-label="Business address"
              value={draft.business_address ?? ""}
              onChange={(e) => set("business_address", e.target.value)}
              placeholder={"Address, e.g. 14 Ring Road\nAccra"}
              rows={2}
              maxLength={300}
            />
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Input
                aria-label="Phone"
                value={draft.business_phone ?? ""}
                onChange={(e) => set("business_phone", e.target.value)}
                placeholder="Phone"
                maxLength={60}
              />
              <Input
                aria-label="Email"
                type="email"
                value={draft.business_email ?? ""}
                onChange={(e) => set("business_email", e.target.value)}
                placeholder="Email"
                maxLength={120}
              />
              <Input
                aria-label="Website"
                className="sm:col-span-2"
                value={draft.business_website ?? ""}
                onChange={(e) => set("business_website", e.target.value)}
                placeholder="Website or social handle"
                maxLength={120}
              />
            </div>
            <ToggleRow
              label="Show tax or VAT number"
              checked={draft.show_tax_id ?? false}
              onChange={(v) => set("show_tax_id", v)}
            />
            {draft.show_tax_id && (
              <Input
                aria-label="Tax ID"
                value={draft.tax_id ?? ""}
                onChange={(e) => set("tax_id", e.target.value)}
                placeholder="e.g. C0012345678 (GRA TIN)"
                maxLength={60}
              />
            )}
          </Section>

          {/* ── Wording and numbering ── */}
          <Section icon={Type} title="Wording and numbering">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Document title" hint="e.g. Tax invoice, Bill. Quotations keep their own title.">
                <Input
                  value={draft.document_title ?? ""}
                  onChange={(e) => set("document_title", e.target.value)}
                  placeholder="Invoice"
                  maxLength={40}
                />
              </Field>
              <Field label="Customer heading">
                <Input
                  value={draft.bill_to_label ?? ""}
                  onChange={(e) => set("bill_to_label", e.target.value)}
                  placeholder="Billed to"
                  maxLength={40}
                />
              </Field>
              <Field label="Invoice number prefix" hint={`Next invoice: ${nextNumber}`}>
                <Input
                  value={prefix}
                  onChange={(e) => setPrefix(e.target.value.replace(/\s/g, "").slice(0, 10))}
                  placeholder="INV-"
                  className="font-mono"
                />
              </Field>
            </div>
          </Section>

          {/* ── What to show ── */}
          <Section icon={Eye} title="What to show">
            <ToggleRow
              label="Tax column"
              checked={draft.show_tax_column ?? true}
              onChange={(v) => set("show_tax_column", v)}
            />
            <ToggleRow
              label="Item descriptions"
              checked={draft.show_item_descriptions ?? true}
              onChange={(v) => set("show_item_descriptions", v)}
            />
            <ToggleRow
              label="Payments received"
              hint="Lists each payment made against the invoice."
              checked={draft.show_payment_history ?? true}
              onChange={(v) => set("show_payment_history", v)}
            />
            <ToggleRow
              label="Status stamp"
              hint="Paid, Part paid, Overdue and so on, beside the title."
              checked={draft.show_status_badge ?? true}
              onChange={(v) => set("show_status_badge", v)}
            />
            <ToggleRow
              label="“Generated by StorePilot” line"
              checked={draft.show_powered_by ?? true}
              onChange={(v) => set("show_powered_by", v)}
            />
          </Section>

          {/* ── Terms and footer ── */}
          <Section
            icon={StickyNote}
            title="Terms and footer"
            description="Shown on every invoice unless changed on the invoice itself."
          >
            <Field label="Terms and conditions">
              <Textarea
                value={draft.terms ?? ""}
                onChange={(e) => set("terms", e.target.value)}
                placeholder="Payment due within 14 days. Goods remain our property until paid in full."
                rows={4}
                maxLength={2000}
              />
            </Field>
            <Field label="Footer">
              <Input
                value={draft.footer ?? ""}
                onChange={(e) => set("footer", e.target.value)}
                placeholder="Thank you for your business."
                maxLength={500}
              />
            </Field>
          </Section>

          <Section
            icon={CreditCard}
            title="Payment details"
            description="How customers can pay you: bank, mobile money, cheque."
          >
            <Textarea
              value={draft.bank_details ?? ""}
              onChange={(e) => set("bank_details", e.target.value)}
              placeholder={"Bank: GCB, Account: 1234567890\nMoMo: 0244 000 000 (MTN, Jane Hans)"}
              rows={4}
              maxLength={1000}
            />
          </Section>

          <Section icon={PenTool} title="Signature">
            <Field label="Signature label">
              <Input
                value={draft.signature_label ?? ""}
                onChange={(e) => set("signature_label", e.target.value)}
                placeholder="Authorised signatory"
                maxLength={60}
              />
            </Field>
            <div className="space-y-1.5">
              <Label>Signature image</Label>
              <ImageUploader
                value={draft.signature_url || null}
                onChange={(url) => set("signature_url", url ?? undefined)}
                kind="signatures"
                size="lg"
                helperText="A signature on a transparent background, or leave blank for a plain signature line."
              />
            </div>
          </Section>

          <div className="flex flex-col-reverse gap-2 pb-6 sm:flex-row sm:justify-between">
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                // The look only: logo, contact details, terms, payment details
                // and signature are the business's content and stay.
                setDraft((d) => ({
                  ...d,
                  style: DEFAULT_DRAFT.style,
                  font: DEFAULT_DRAFT.font,
                  logo_size: DEFAULT_DRAFT.logo_size,
                  primary_color: brandColour,
                  show_business_name: true,
                  document_title: DEFAULT_DRAFT.document_title,
                  bill_to_label: DEFAULT_DRAFT.bill_to_label,
                  show_tax_column: true,
                  show_item_descriptions: true,
                  show_payment_history: true,
                  show_status_badge: true,
                  show_powered_by: true,
                }));
                toast.info("Layout, colour and display options reset", {
                  description: "Save to keep it. Your logo, details and terms are unchanged.",
                });
              }}
            >
              <RotateCcw className="mr-2 h-4 w-4" />
              Reset look to defaults
            </Button>
            <SubmitButton label="Save design" />
          </div>
        </form>

        {/* ── Live preview ── */}
        <div className="min-w-0 lg:sticky lg:top-4 lg:self-start">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs uppercase tracking-wider text-muted-foreground">Live preview</p>
            <div className="flex gap-1">
              <Pill on={!previewPaid} onClick={() => setPreviewPaid(false)}>Unpaid</Pill>
              <Pill on={previewPaid} onClick={() => setPreviewPaid(true)}>Part paid</Pill>
              <span className="mx-1 w-px bg-border" />
              <Pill on={previewAs === "a4"} onClick={() => setPreviewAs("a4")}>A4</Pill>
              <Pill on={previewAs === "thermal"} onClick={() => setPreviewAs("thermal")}>Till roll</Pill>
            </div>
          </div>
          <div className="max-h-[80vh] overflow-y-auto rounded-lg border bg-muted/40 p-3">
            {previewAs === "a4" ? (
              <FitToWidth width={840}>
                <InvoicePreview
                  invoice={previewInvoice}
                  items={SAMPLE_ITEMS}
                  payments={previewPaid ? SAMPLE_PAYMENTS : []}
                  organisation={previewOrg}
                  layout="a4"
                  className="w-[840px] shadow-sm"
                />
              </FitToWidth>
            ) : (
              <InvoicePreview
                invoice={previewInvoice}
                items={SAMPLE_ITEMS}
                payments={[]}
                organisation={previewOrg}
                layout="thermal"
                className="shadow-sm"
              />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shrinks a fixed-width page to fit its column, keeping the true layout. */
function FitToWidth({ width, children }: { width: number; children: React.ReactNode }) {
  const outer = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(1);
  const [height, setHeight] = useState<number | undefined>(undefined);

  useLayoutEffect(() => {
    const o = outer.current;
    const i = inner.current;
    if (!o || !i) return;
    const update = () => {
      const s = Math.min(1, o.clientWidth / width);
      setScale(s);
      setHeight(i.offsetHeight * s);
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(o);
    ro.observe(i);
    return () => ro.disconnect();
  }, [width]);

  return (
    <div ref={outer} className="w-full overflow-hidden" style={{ height }}>
      <div
        ref={inner}
        style={{ width, transform: `scale(${scale})`, transformOrigin: "top left" }}
      >
        {children}
      </div>
    </div>
  );
}

function Section({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="h-4 w-4 text-primary" />
          {title}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-3">{children}</CardContent>
    </Card>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  );
}

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-md border p-3">
      <span>
        <span className="block text-sm font-medium">{label}</span>
        {hint && <span className="block text-xs text-muted-foreground">{hint}</span>}
      </span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

function Choice({
  selected,
  onSelect,
  children,
}: {
  selected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex flex-col items-center justify-center gap-0.5 rounded-md border px-2 py-2 transition-colors",
        selected ? "border-primary bg-primary/10 text-foreground" : "border-border hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

function Pill({
  on,
  onClick,
  children,
}: {
  on: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
        on
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border text-muted-foreground hover:bg-muted"
      )}
    >
      {children}
    </button>
  );
}

/** A small drawing of each layout, in the chosen colour. */
function StyleTile({
  style,
  label,
  description,
  colour,
  selected,
  onSelect,
}: {
  style: InvoiceStyle;
  label: string;
  description: string;
  colour: string;
  selected: boolean;
  onSelect: () => void;
}) {
  const bar = "h-1 rounded-full bg-gray-200";
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "rounded-lg border p-2 text-left transition-colors",
        selected ? "border-primary ring-1 ring-primary" : "border-border hover:bg-muted"
      )}
    >
      <div className="mb-2 aspect-[4/3] overflow-hidden rounded border border-border bg-white p-1.5">
        {style === "modern" ? (
          <div className="-mx-1.5 -mt-1.5 mb-1.5 h-4" style={{ backgroundColor: colour }} />
        ) : style === "bold" ? (
          <div className="mb-1.5 h-2.5 w-3/5 rounded-sm" style={{ backgroundColor: colour }} />
        ) : (
          <div className="mb-1.5 flex items-center gap-1">
            <div className="h-3 w-3 rounded-sm" style={{ backgroundColor: style === "minimal" ? "#e5e7eb" : colour }} />
            <div className="h-1 flex-1 rounded-full" style={{ backgroundColor: style === "minimal" ? colour : "#e5e7eb" }} />
          </div>
        )}
        {style === "classic" && <div className="mb-1.5 h-0.5" style={{ backgroundColor: colour }} />}
        <div
          className="mb-1 h-1.5 rounded-sm"
          style={{
            backgroundColor:
              style === "minimal" ? "#e5e7eb" : style === "modern" ? `${colour}33` : colour,
          }}
        />
        <div className="space-y-1">
          <div className={bar} />
          <div className={bar} />
          <div className={cn(bar, "w-2/3")} />
        </div>
        <div
          className="ml-auto mt-1.5 h-1.5 w-1/3 rounded-sm"
          style={{ backgroundColor: style === "bold" ? colour : "#d1d5db" }}
        />
      </div>
      <p className="text-sm font-medium">{label}</p>
      <p className="text-[11px] leading-tight text-muted-foreground">{description}</p>
    </button>
  );
}
