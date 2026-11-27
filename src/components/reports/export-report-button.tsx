"use client";

import { useState } from "react";
import { CalendarRange, Download, FileSpreadsheet, FileText, Loader2, Table2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { useCapabilityAllowed } from "@/lib/capabilities/hooks";
import { loadReceiptLogo, receiptLogoUrl } from "@/lib/receipts/logo";
import {
  fmtDay,
  reportFilename,
  type ReportDocument,
  type ReportFormat,
  type ReportScope,
} from "@/lib/reports/export/types";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils/cn";
import { useAuthStore } from "@/stores/auth-store";

/**
 * The one Export button every module uses.
 * ─────────────────────────────────────────────────────────────────────────────
 * Opens a small window: pick Excel or PDF, see (or pick) the period, press
 * Download. Pages with their own dates (Sales, Expenses, Reports) export
 * exactly that range; pages without (Products, Customers) offer a period for
 * the sales figures. The module only supplies `build`, which fetches its data
 * and describes the report; everything about the file is shared.
 */

export type PeriodChoice = { key: string; label: string; from?: string; to?: string };

const iso = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export function periodChoices(): PeriodChoice[] {
  const today = new Date();
  const ago = (n: number) => {
    const d = new Date(today);
    d.setDate(d.getDate() - (n - 1));
    return iso(d);
  };
  return [
    { key: "30", label: "Last 30 days", from: ago(30), to: iso(today) },
    { key: "90", label: "Last 90 days", from: ago(90), to: iso(today) },
    { key: "year", label: "This year", from: `${today.getFullYear()}-01-01`, to: iso(today) },
    { key: "all", label: "All time" },
  ];
}

export type BuiltReport = {
  doc: ReportDocument;
  /** Printed on the heading, e.g. "1 Nov 2026 to 3 Nov 2026". */
  period: string;
  filters?: string[];
  from?: string;
  to?: string;
  /** For the success message: "42 expenses included." */
  summary?: string;
  /** Set when a limit cut the data short. */
  warning?: string;
};

export function ExportReportButton({
  label = "Export report",
  what,
  build,
  fixedPeriod,
  periodHint = "Sales figures cover",
  extras,
  disabled,
  periods,
  defaultPeriod,
  allowCustomDay,
  generatedBy,
}: {
  label?: string;
  /** "sales", "expenses"… for the window's wording. */
  what: string;
  build: (period: PeriodChoice | null) => Promise<BuiltReport | null>;
  /** The page's own date range, when it has one. */
  fixedPeriod?: string;
  periodHint?: string;
  extras?: { label: string; description: string; onSelect: () => void }[];
  disabled?: boolean;
  /** Period options in place of the defaults (30 days, 90 days, …). */
  periods?: PeriodChoice[];
  defaultPeriod?: string;
  /** Offer a date box for any single day. */
  allowCustomDay?: boolean;
  /** Who the report says generated it, e.g. the cashier punched in at the till. */
  generatedBy?: string;
}) {
  const canExport = useCapabilityAllowed("reports.full_export");
  const org = useAuthStore((s) => s.organisation);
  const branch = useAuthStore((s) => s.currentBranch);
  const user = useAuthStore((s) => s.user);
  const [open, setOpen] = useState(false);
  const [format, setFormat] = useState<ReportFormat>("excel");
  const choices = periods ?? periodChoices();
  const [periodKey, setPeriodKey] = useState(defaultPeriod ?? (periods ? periods[0].key : "90"));
  const [customDay, setCustomDay] = useState("");
  const [busy, setBusy] = useState(false);

  async function download() {
    setBusy(true);
    try {
      const period = fixedPeriod
        ? null
        : periodKey === "custom" && customDay
          ? { key: "custom", label: fmtDay(customDay), from: customDay, to: customDay }
          : choices.find((c) => c.key === periodKey) ?? null;
      const built = await build(period);
      if (!built) {
        toast.info(`No ${what} to export`, { description: "Nothing matches what this page is showing." });
        return;
      }
      const logo = await loadReceiptLogo(receiptLogoUrl(org?.settings));
      const businessName = org?.settings?.theme?.business_name_display?.trim() || org?.name || "StorePilot";
      const scope: ReportScope = {
        businessName,
        branchName: branch?.name ?? "All branches",
        period: built.period,
        filters: built.filters ?? [],
        generatedAt: new Date(),
        generatedBy: generatedBy || [user?.first_name, user?.last_name].filter(Boolean).join(" ") || "StorePilot",
        currency: org?.settings?.currency ?? "GHS",
        logoDataUrl: logo?.dataUrl ?? null,
        logoSize: logo ? { width: logo.width, height: logo.height } : null,
        accent: org?.settings?.theme?.primary_color ?? null,
      };
      const filename = reportFilename(built.doc, scope, format, built.from, built.to);
      if (format === "excel") {
        const { downloadReportExcel } = await import("@/lib/reports/export/excel");
        await downloadReportExcel(built.doc, scope, filename);
      } else {
        const { downloadReportPdf } = await import("@/lib/reports/export/pdf");
        await downloadReportPdf(built.doc, scope, filename);
      }
      toast.success(format === "pdf" ? "PDF report downloaded" : "Excel report downloaded", {
        description: built.warning ?? built.summary,
      });
      setOpen(false);
    } catch (err) {
      toast.error("Couldn't create the report", {
        description: err instanceof Error ? err.message : "Please try again.",
      });
    } finally {
      setBusy(false);
    }
  }

  const trigger = (
    <Button variant="outline" size="sm" disabled={disabled || !canExport} onClick={() => setOpen(true)}>
      <Download className="mr-1.5 h-3.5 w-3.5" />
      {label}
    </Button>
  );

  if (!canExport) {
    return (
      <TooltipProvider>
        <Tooltip>
          <TooltipTrigger asChild>
            <span tabIndex={0}>{trigger}</span>
          </TooltipTrigger>
          <TooltipContent>Report export is available on higher plans</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    );
  }

  return (
    <>
      {trigger}
      <Dialog open={open} onOpenChange={(o) => !busy && setOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Export {what} report</DialogTitle>
            <DialogDescription>Choose a format. The report uses what this page is showing.</DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  { key: "excel", icon: FileSpreadsheet, tint: "text-success", title: "Excel", body: "Every detail on its own sheet, ready to sort and filter" },
                  { key: "pdf", icon: FileText, tint: "text-destructive", title: "PDF", body: "Formatted with your logo, to read, print or share" },
                ] as const
              ).map((f) => (
                <button
                  key={f.key}
                  type="button"
                  aria-pressed={format === f.key}
                  onClick={() => setFormat(f.key)}
                  className={cn(
                    "flex flex-col items-start gap-1 rounded-lg border p-3 text-left transition-colors",
                    format === f.key ? "border-primary bg-accent" : "border-border hover:bg-muted"
                  )}
                >
                  <f.icon className={cn("h-5 w-5", f.tint)} />
                  <span className="text-sm font-semibold">{f.title}</span>
                  <span className="text-xs text-muted-foreground">{f.body}</span>
                </button>
              ))}
            </div>

            <div className="space-y-2">
              <p className="flex items-center gap-1.5 text-sm font-medium">
                <CalendarRange className="h-4 w-4 text-muted-foreground" />
                Period
              </p>
              {fixedPeriod ? (
                <p className="rounded-md bg-muted px-3 py-2 text-sm">
                  {fixedPeriod}
                  <span className="block text-xs text-muted-foreground">
                    From the dates on this page. Change them there to export a different period.
                  </span>
                </p>
              ) : (
                <>
                  <div className="flex flex-wrap gap-2">
                    {choices.map((c) => (
                      <button
                        key={c.key}
                        type="button"
                        aria-pressed={periodKey === c.key}
                        onClick={() => setPeriodKey(c.key)}
                        className={cn(
                          "h-8 rounded-full border px-3 text-xs font-medium transition-colors",
                          periodKey === c.key
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-border hover:bg-muted"
                        )}
                      >
                        {c.label}
                      </button>
                    ))}
                    {allowCustomDay && (
                      <input
                        type="date"
                        aria-label="Pick a day"
                        value={customDay}
                        max={new Date().toISOString().slice(0, 10)}
                        onChange={(e) => {
                          setCustomDay(e.target.value);
                          if (e.target.value) setPeriodKey("custom");
                        }}
                        className={cn(
                          "h-8 rounded-full border px-3 text-xs",
                          periodKey === "custom" ? "border-primary" : "border-border"
                        )}
                      />
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground">{periodHint} this period.</p>
                </>
              )}
            </div>

            {extras && extras.length > 0 && (
              <div className="space-y-1 border-t pt-3">
                {extras.map((x) => (
                  <button
                    key={x.label}
                    type="button"
                    onClick={() => {
                      x.onSelect();
                      setOpen(false);
                    }}
                    className="flex w-full items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-muted"
                  >
                    <Table2 className="mt-0.5 h-4 w-4 text-muted-foreground" />
                    <span>
                      <span className="block text-sm font-medium">{x.label}</span>
                      <span className="block text-xs text-muted-foreground">{x.description}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={download} disabled={busy || (periodKey === "custom" && !customDay)}>
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Download className="mr-2 h-4 w-4" />}
              {busy ? "Preparing…" : `Download ${format === "pdf" ? "PDF" : "Excel"}`}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
