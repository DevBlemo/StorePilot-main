"use client";

import { cn } from "@/lib/utils/cn";
import {
  resolveInvoiceTemplate,
  type ResolvedInvoiceTemplate,
} from "@/lib/invoices/template";
import type {
  Invoice,
  InvoiceItem,
  InvoicePayment,
  Organisation,
} from "@/types/database";

interface InvoicePreviewProps {
  invoice: Invoice;
  items: InvoiceItem[];
  payments: InvoicePayment[];
  organisation: Organisation | null;
  /** Compact (thermal-receipt) variant — narrows the layout to ~80mm. */
  layout?: "a4" | "thermal";
  className?: string;
}

/** Stamp beside the title. A plain sent invoice needs none. */
const STATUS_BADGE: Partial<Record<Invoice["status"], { label: string; tone: string }>> = {
  draft: { label: "Draft", tone: "text-gray-500 border-gray-400" },
  partial: { label: "Part paid", tone: "text-amber-700 border-amber-500" },
  paid: { label: "Paid", tone: "text-emerald-700 border-emerald-600" },
  overdue: { label: "Overdue", tone: "text-red-700 border-red-500" },
  cancelled: { label: "Cancelled", tone: "text-red-700 border-red-500" },
};

/**
 * Print-ready invoice document. Renders both the screen preview *and* the
 * printed page — wrapped in a `print-area` div so the parent's @media print
 * rules can swap the body out cleanly.
 *
 * Its look comes from the organisation's invoice template (style, colour,
 * font, logo, business details, wording, which parts show), resolved with
 * defaults by resolveInvoiceTemplate. The same component draws the live
 * preview on the Invoice design settings page.
 */
export function InvoicePreview({
  invoice,
  items,
  payments,
  organisation,
  layout = "a4",
  className,
}: InvoicePreviewProps) {
  const t = resolveInvoiceTemplate(organisation);
  const fmt = (n: number) =>
    `${invoice.currency === "GHS" ? "GH₵" : invoice.currency} ${n.toFixed(2)}`;
  const fmtDate = (d: string) =>
    new Date(d).toLocaleDateString("en-GH", {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  const title = invoice.status === "quotation" ? "Quotation" : t.document_title;
  const badge = t.show_status_badge ? STATUS_BADGE[invoice.status] : undefined;

  if (layout === "thermal") {
    return (
      <ThermalInvoice
        invoice={invoice}
        items={items}
        t={t}
        title={title}
        badge={badge?.label}
        fmt={fmt}
        fmtDate={fmtDate}
        className={className}
      />
    );
  }

  const { style } = t;
  const accent = t.primary_color;
  const terms = invoice.terms ?? (t.terms || null);
  const footer = invoice.footer ?? (t.footer || null);
  const colCount = t.show_tax_column ? 5 : 4;

  const meta = (
    <>
      <p className={cn("tabular-nums font-bold", style === "bold" ? "text-lg" : "text-xl")}>
        {invoice.invoice_number}
      </p>
      <p className="text-xs opacity-75">Issued {fmtDate(invoice.issue_date)}</p>
      {invoice.due_date && (
        <p className="text-xs opacity-75">Due {fmtDate(invoice.due_date)}</p>
      )}
    </>
  );

  const badgeEl = badge && (
    <span
      className={cn(
        "inline-block rounded border-2 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider",
        style === "modern" ? "border-current" : badge.tone
      )}
    >
      {badge.label}
    </span>
  );

  const titleEl = (
    <p
      className={cn(
        "font-bold uppercase tracking-wider",
        style === "bold" ? "text-5xl font-black leading-none" : "text-sm"
      )}
      style={style === "minimal" || style === "bold" ? { color: accent } : undefined}
    >
      {title}
    </p>
  );

  return (
    <div
      className={cn(
        "light invoice-preview mx-auto max-w-[840px] bg-white p-10 text-sm text-black",
        className
      )}
      style={{ minHeight: "1100px", fontFamily: t.fontStack }}
    >
      {/* ── Header ── */}
      {style === "modern" ? (
        <div
          className="-mx-10 -mt-10 mb-8 flex items-start gap-5 px-10 py-8"
          style={{ backgroundColor: accent, color: t.onAccent }}
        >
          <Identity t={t} invert />
          <div className="shrink-0 space-y-1 text-right">
            {titleEl}
            {meta}
            {badgeEl}
          </div>
        </div>
      ) : style === "bold" ? (
        <div className="mb-8">
          <div className="flex items-start gap-5">
            <Identity t={t} />
            {badgeEl && <div className="shrink-0">{badgeEl}</div>}
          </div>
          <div
            className="mt-6 flex items-end justify-between gap-4 border-b-4 pb-4"
            style={{ borderColor: accent }}
          >
            {titleEl}
            <div className="text-right">{meta}</div>
          </div>
        </div>
      ) : (
        <div
          className={cn(
            "mb-6 flex items-start gap-5 pb-6",
            style === "classic" ? "border-b-2" : "border-b border-gray-200"
          )}
          style={style === "classic" ? { borderColor: accent } : undefined}
        >
          <Identity t={t} />
          <div className="shrink-0 space-y-1 text-right">
            {titleEl}
            {meta}
            {badgeEl}
          </div>
        </div>
      )}

      {/* ── Customer and amount due ── */}
      <div className="mb-8 grid grid-cols-2 gap-6">
        <div>
          <p className="mb-1 text-xs uppercase tracking-wider text-gray-500">{t.bill_to_label}</p>
          <p className="font-semibold">{invoice.customer_name ?? "Walk-in customer"}</p>
          {invoice.customer_email && (
            <p className="text-xs text-gray-600">{invoice.customer_email}</p>
          )}
          {invoice.customer_phone && (
            <p className="text-xs text-gray-600">{invoice.customer_phone}</p>
          )}
          {invoice.customer_address && (
            <p className="whitespace-pre-line text-xs text-gray-600">
              {invoice.customer_address}
            </p>
          )}
        </div>
        <div
          className={cn("text-right", style === "bold" && "rounded-lg px-5 py-4")}
          style={style === "bold" ? { backgroundColor: accent, color: t.onAccent } : undefined}
        >
          <p
            className={cn(
              "mb-1 text-xs uppercase tracking-wider",
              style === "bold" ? "opacity-80" : "text-gray-500"
            )}
          >
            Amount due
          </p>
          <p className="text-3xl font-bold tabular-nums">{fmt(invoice.balance_amount)}</p>
          {invoice.paid_amount > 0 && (
            <p className={cn("text-xs", style === "bold" ? "opacity-80" : "text-gray-600")}>
              Paid: {fmt(invoice.paid_amount)} of {fmt(invoice.total_amount)}
            </p>
          )}
        </div>
      </div>

      {/* ── Line items ── */}
      <table className="mb-6 w-full">
        <thead>
          <tr
            className={cn(
              "text-xs uppercase tracking-wider",
              style === "minimal" && "border-b border-gray-300 text-gray-500",
              style === "modern" && "border-b-2 text-gray-800"
            )}
            style={
              style === "classic" || style === "bold"
                ? { backgroundColor: accent, color: t.onAccent }
                : style === "modern"
                  ? { backgroundColor: t.accentTint, borderColor: accent }
                  : undefined
            }
          >
            <th className="px-3 py-2 text-left font-semibold">Item</th>
            <th className="w-20 px-3 py-2 text-right font-semibold">Qty</th>
            <th className="w-28 px-3 py-2 text-right font-semibold">Price</th>
            {t.show_tax_column && (
              <th className="w-24 px-3 py-2 text-right font-semibold">Tax</th>
            )}
            <th className="w-32 px-3 py-2 text-right font-semibold">Total</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-200">
          {items.map((it, i) => (
            <tr
              key={it.id}
              style={
                style === "modern" && i % 2 === 1
                  ? { backgroundColor: t.accentTint }
                  : undefined
              }
            >
              <td className="px-3 py-2 align-top">
                <p className="font-medium">{it.name}</p>
                {t.show_item_descriptions && it.description && (
                  <p className="mt-0.5 text-xs text-gray-600">{it.description}</p>
                )}
              </td>
              <td className="px-3 py-2 text-right tabular-nums">{it.quantity}</td>
              <td className="px-3 py-2 text-right tabular-nums">
                {it.unit_price.toFixed(2)}
                {it.discount_amount > 0 && (
                  <span className="block text-[10px] text-emerald-700">
                    -{it.discount_amount.toFixed(2)} disc.
                  </span>
                )}
              </td>
              {t.show_tax_column && (
                <td className="px-3 py-2 text-right tabular-nums">
                  {it.tax_rate > 0 ? `${(it.tax_rate * 100).toFixed(0)}%` : "N/A"}
                </td>
              )}
              <td className="px-3 py-2 text-right font-medium tabular-nums">
                {it.total_amount.toFixed(2)}
              </td>
            </tr>
          ))}
          {items.length === 0 && (
            <tr>
              <td colSpan={colCount} className="px-3 py-6 text-center text-xs text-gray-500">
                No items
              </td>
            </tr>
          )}
        </tbody>
      </table>

      {/* ── Totals ── */}
      <div className="mb-8 ml-auto w-72">
        {[
          ["Subtotal", invoice.subtotal],
          ...(invoice.discount_amount > 0
            ? ([["Discount", -invoice.discount_amount]] as const)
            : []),
          ["Tax", invoice.tax_amount],
        ].map(([label, value]) => (
          <div key={String(label)} className="flex justify-between py-1.5 text-sm">
            <span className="text-gray-600">{label}</span>
            <span className="tabular-nums">{fmt(value as number)}</span>
          </div>
        ))}
        <div
          className={cn(
            "mt-1 flex justify-between pt-2 text-base font-bold",
            style === "bold" ? "rounded-md px-3 py-2" : "border-t-2"
          )}
          style={
            style === "bold"
              ? { backgroundColor: accent, color: t.onAccent }
              : { borderColor: style === "minimal" ? "#d1d5db" : accent }
          }
        >
          <span>Total</span>
          <span className="tabular-nums">{fmt(invoice.total_amount)}</span>
        </div>
        {invoice.paid_amount > 0 && (
          <>
            <div className="flex justify-between py-1 text-sm text-emerald-700">
              <span>Paid</span>
              <span className="tabular-nums">−{fmt(invoice.paid_amount)}</span>
            </div>
            <div className="flex justify-between text-base font-bold">
              <span>Balance</span>
              <span className="tabular-nums">{fmt(invoice.balance_amount)}</span>
            </div>
          </>
        )}
      </div>

      {/* ── Payment history ── */}
      {t.show_payment_history && payments.length > 0 && (
        <div className="mb-8">
          <SectionLabel>Payments</SectionLabel>
          <div className="space-y-1 text-xs">
            {payments.map((p) => (
              <div key={p.id} className="flex justify-between border-b border-gray-100 pb-1">
                <span>
                  {fmtDate(p.paid_at)} ·{" "}
                  <span className="capitalize">{p.method.replace("_", " ")}</span>
                  {p.reference && ` · ${p.reference}`}
                </span>
                <span className="tabular-nums">{fmt(p.amount)}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* ── Notes, terms, payment details ── */}
      <div className="mb-8 space-y-4 text-xs">
        {invoice.notes && (
          <div>
            <SectionLabel>Notes</SectionLabel>
            <p className="whitespace-pre-line">{invoice.notes}</p>
          </div>
        )}
        {terms && (
          <div>
            <SectionLabel>Terms and conditions</SectionLabel>
            <p className="whitespace-pre-line">{terms}</p>
          </div>
        )}
        {t.bank_details && (
          <div
            className={cn(style !== "minimal" && "rounded-md p-3")}
            style={style !== "minimal" ? { backgroundColor: t.accentTint } : undefined}
          >
            <SectionLabel>Payment details</SectionLabel>
            <p className="whitespace-pre-line">{t.bank_details}</p>
          </div>
        )}
      </div>

      {/* ── Signature ── */}
      {(t.signature_label || t.signature_url) && (
        <div className="mt-12 flex justify-end">
          <div className="text-right">
            {t.signature_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={t.signature_url} alt="Signature" className="mb-1 ml-auto h-14" />
            ) : (
              <div className="mb-1 h-14 w-48 border-b border-gray-400" />
            )}
            <p className="text-xs text-gray-600">
              {t.signature_label || "Authorised signatory"}
            </p>
          </div>
        </div>
      )}

      {/* ── Footer ── */}
      {footer && (
        <div className="mt-8 border-t pt-4 text-center text-xs text-gray-600">
          <p className="whitespace-pre-line">{footer}</p>
        </div>
      )}

      {t.show_powered_by && (
        <p className="mt-6 text-center text-[10px] text-gray-400">
          Generated by StorePilot · {new Date().toLocaleDateString("en-GH")}
        </p>
      )}
    </div>
  );
}

/** Logo, business name and contact details: the "from" side of the header. */
function Identity({ t, invert = false }: { t: ResolvedInvoiceTemplate; invert?: boolean }) {
  const contactLine = [t.business_phone, t.business_email, t.business_website]
    .filter(Boolean)
    .join(" · ");
  const sub = invert ? "opacity-80" : "text-gray-600";
  return (
    <div className="flex min-w-0 flex-1 items-start gap-4">
      {t.logo_url ? (
        // Plain img: next/image needs a configured loader for arbitrary
        // external URLs, and these are already org-controlled.
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={t.logo_url}
          alt={t.businessName}
          className={cn("shrink-0 object-contain", invert && "rounded bg-white p-1")}
          style={{ height: t.logoPx, maxWidth: t.logoPx * 2.5 }}
        />
      ) : (
        <div
          className="flex shrink-0 items-center justify-center rounded font-bold"
          style={{
            height: t.logoPx,
            width: t.logoPx,
            fontSize: t.logoPx * 0.4,
            backgroundColor: invert ? t.onAccent : t.primary_color,
            color: invert ? t.primary_color : t.onAccent,
          }}
        >
          {t.businessName.charAt(0).toUpperCase()}
        </div>
      )}
      <div className="min-w-0 space-y-0.5">
        {(t.show_business_name || !t.logo_url) && (
          <h1 className="text-2xl font-bold leading-tight">{t.businessName}</h1>
        )}
        {t.business_address && (
          <p className={cn("whitespace-pre-line text-xs", sub)}>{t.business_address}</p>
        )}
        {contactLine && <p className={cn("text-xs", sub)}>{contactLine}</p>}
        {t.show_tax_id && t.tax_id && <p className={cn("text-xs", sub)}>Tax ID: {t.tax_id}</p>}
      </div>
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="mb-1 text-xs uppercase tracking-wider text-gray-500">{children}</p>;
}

/** ~80mm till-roll version: monochrome, so only wording and details apply. */
function ThermalInvoice({
  invoice,
  items,
  t,
  title,
  badge,
  fmt,
  fmtDate,
  className,
}: {
  invoice: Invoice;
  items: InvoiceItem[];
  t: ResolvedInvoiceTemplate;
  title: string;
  badge?: string;
  fmt: (n: number) => string;
  fmtDate: (d: string) => string;
  className?: string;
}) {
  const footer = invoice.footer ?? (t.footer || null);
  return (
    <div
      className={cn(
        "light invoice-preview mx-auto max-w-[300px] bg-white p-4 font-mono text-xs text-black",
        className
      )}
    >
      <div className="mb-3 flex flex-col items-center border-b border-dashed border-black pb-3 text-center">
        {t.logo_url && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={t.logo_url} alt={t.businessName} className="mb-1 h-12 w-12 object-contain" />
        )}
        <h1 className="text-base font-bold leading-tight">{t.businessName}</h1>
        {t.business_address && (
          <p className="whitespace-pre-line text-[10px]">{t.business_address}</p>
        )}
        {t.business_phone && <p className="text-[10px]">{t.business_phone}</p>}
        {t.show_tax_id && t.tax_id && <p className="text-[10px]">Tax ID: {t.tax_id}</p>}
      </div>

      <div className="mb-3 text-center">
        <p className="font-bold">{invoice.invoice_number}</p>
        <p className="text-[10px] uppercase">
          {title}
          {badge ? ` · ${badge}` : ""} · Issued {fmtDate(invoice.issue_date)}
        </p>
        {invoice.due_date && <p className="text-[10px]">Due {fmtDate(invoice.due_date)}</p>}
      </div>

      <div className="mb-3 border-b border-dashed border-black/40 pb-3">
        <p className="font-semibold">{invoice.customer_name ?? "Walk-in customer"}</p>
        {invoice.customer_phone && <p className="text-[10px]">{invoice.customer_phone}</p>}
      </div>

      <div className="mb-3 space-y-1.5">
        {items.map((it) => (
          <div key={it.id}>
            <div className="flex justify-between gap-2">
              <span className="truncate">{it.name}</span>
              <span className="tabular-nums">{it.total_amount.toFixed(2)}</span>
            </div>
            <p className="text-[10px] text-gray-700">
              {it.quantity} × {it.unit_price.toFixed(2)}
              {it.discount_amount > 0 ? ` − ${it.discount_amount.toFixed(2)}` : ""}
            </p>
          </div>
        ))}
      </div>

      <div className="border-t border-dashed border-black pt-2">
        {[
          ["Subtotal", invoice.subtotal],
          ...(invoice.discount_amount > 0
            ? ([["Discount", -invoice.discount_amount]] as const)
            : []),
          ["Tax", invoice.tax_amount],
        ].map(([label, value]) => (
          <div key={String(label)} className="flex justify-between py-0.5">
            <span className="text-gray-600">{label}</span>
            <span className="tabular-nums">{fmt(value as number)}</span>
          </div>
        ))}
        <div className="mt-1 flex justify-between border-t-2 border-black pt-2 text-sm font-bold">
          <span>Total</span>
          <span className="tabular-nums">{fmt(invoice.total_amount)}</span>
        </div>
        {invoice.paid_amount > 0 && (
          <>
            <div className="flex justify-between py-0.5 text-emerald-700">
              <span>Paid</span>
              <span className="tabular-nums">−{fmt(invoice.paid_amount)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold">
              <span>Balance</span>
              <span className="tabular-nums">{fmt(invoice.balance_amount)}</span>
            </div>
          </>
        )}
      </div>

      {t.bank_details && (
        <div className="mt-3 border-t border-dashed border-black/40 pt-2 text-[10px]">
          <p className="font-bold">Payment details</p>
          <p className="whitespace-pre-line">{t.bank_details}</p>
        </div>
      )}

      {footer && (
        <div className="mt-3 border-t border-dashed pt-2 text-center text-[10px]">
          <p className="whitespace-pre-line">{footer}</p>
        </div>
      )}
    </div>
  );
}
