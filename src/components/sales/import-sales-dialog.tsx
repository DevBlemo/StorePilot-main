"use client";

import { useMemo, useState } from "react";
import {
  ArrowLeft,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Wand2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import { useQueryClient } from "@tanstack/react-query";
import {
  autoDetectMapping,
  detectHeaderRow,
  hasAmountSource,
  missingRequiredFields,
  SALE_FIELDS,
  SALE_FIELD_BY_KEY,
  type ColumnMapping,
  type SaleFieldKey,
} from "@/lib/sales/import/fields";
import { batchSales, buildDraftSales, type BuildResult } from "@/lib/sales/import/build";
import { isTemplateSheet } from "@/lib/sales/import/template";
import type { Cell } from "@/lib/sales/import/coerce";
import {
  importSalesAction,
  preflightSalesImportAction,
} from "@/lib/sales/import/actions";
import type { PaymentMethod } from "@/types/database";

/**
 * Import historical sales from a spreadsheet.
 *
 * Four steps, and the user can go back through all of them before anything is
 * written: pick the file, confirm how its columns map onto system fields,
 * review what will be created, then import.
 *
 * The file never leaves the browser. It is parsed here and only the resulting
 * draft sales are posted, which keeps a migration of thousands of rows off the
 * upload path entirely and means a mis-mapped column costs nothing to fix.
 */

/** Sales per request. The server caps this too; see MAX_SALES_PER_BATCH. */
const BATCH_SIZE = 50;

const PAYMENT_METHODS: { value: PaymentMethod; label: string }[] = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "Card" },
  { value: "mobile_money", label: "Mobile money" },
  { value: "bank_transfer", label: "Bank transfer" },
  { value: "store_credit", label: "Store credit" },
];

const IGNORE = "__ignore__";

type Step = "upload" | "map" | "review" | "done";

type SheetChoice = { name: string; rows: Cell[][] };

type Unmatched = { ref: string; suggested_price: number };

type Summary = {
  imported: number;
  failed: { ref: string; rows: number[]; message: string }[];
  /** Sales already in the books from an earlier run of the same rows. */
  duplicates: number;
  createdProducts: number;
  totalValue: number;
};

export function ImportSalesDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}) {
  const branchId = useAuthStore((s) => s.currentBranch?.id);
  const currency = useAuthStore((s) => s.organisation?.settings?.currency ?? "GHS");
  const orgName = useAuthStore((s) => s.organisation?.name ?? null);
  const queryClient = useQueryClient();

  const [step, setStep] = useState<Step>("upload");
  const [busy, setBusy] = useState(false);

  const [fileName, setFileName] = useState("");
  const [sheets, setSheets] = useState<SheetChoice[]>([]);
  const [sheetIndex, setSheetIndex] = useState(0);
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState<ColumnMapping>({});
  const [fillDown, setFillDown] = useState(true);
  /** Set when the uploaded sheet carries our template's columns. */
  const [isTemplate, setIsTemplate] = useState(false);
  const [templateBusy, setTemplateBusy] = useState(false);

  const [unmatched, setUnmatched] = useState<Unmatched[]>([]);
  const [createRefs, setCreateRefs] = useState<Record<string, boolean>>({});
  const [createPrices, setCreatePrices] = useState<Record<string, string>>({});
  /** Cost per product implied by the sheet's profit column, where it had one. */
  const [costByRef, setCostByRef] = useState<Map<string, number>>(new Map());
  const [defaultMethod, setDefaultMethod] = useState<PaymentMethod>("cash");

  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [summary, setSummary] = useState<Summary | null>(null);

  const sheet = sheets[sheetIndex];

  /** Header row and body, derived from the chosen sheet and header offset. */
  const { headers, body } = useMemo(() => {
    if (!sheet) return { headers: [] as string[], body: [] as Cell[][] };
    const idx = Math.max(0, headerRow - 1);
    const headerCells = sheet.rows[idx] ?? [];
    return {
      headers: headerCells.map((c, i) =>
        c === null || String(c).trim() === "" ? `Column ${i + 1}` : String(c).trim()
      ),
      body: sheet.rows.slice(idx + 1),
    };
  }, [sheet, headerRow]);

  const build: BuildResult | null = useMemo(() => {
    if (!headers.length || !body.length) return null;
    return buildDraftSales(body, mapping, headerRow + 1, { fillDown });
  }, [headers.length, body, mapping, headerRow, fillDown]);

  const missing = missingRequiredFields(mapping);
  const canProceedFromMapping =
    missing.length === 0 && hasAmountSource(mapping) && (build?.sales.length ?? 0) > 0;

  async function handleDownloadTemplate() {
    setTemplateBusy(true);
    try {
      const { downloadSalesTemplate } = await import(
        "@/lib/sales/import/template"
      );
      await downloadSalesTemplate({ currency, businessName: orgName });
    } catch {
      toast.error("Couldn't build the template", {
        description: "Please try again.",
      });
    }
    setTemplateBusy(false);
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setBusy(true);
    setSummary(null);
    try {
      // Loaded on demand so the parser is not in the dashboard's initial
      // bundle — most sessions never open this dialog.
      const { default: readXlsxFile } = await import("read-excel-file/browser");
      const parsed = await readXlsxFile(f);
      const all: SheetChoice[] = parsed.map((s) => ({
        name: s.sheet,
        rows: s.data as unknown as Cell[][],
      }));
      const usable = all.filter((s) => s.rows.length > 1);

      // Our own template ships a second sheet of instructions, and that sheet
      // carries a worked example — headers and three plausible sales. It has
      // more than one row, so it qualifies as "usable"; landing on it would
      // offer to import Coca-Cola and a loaf of bread. Say what actually went
      // wrong instead.
      const templateSalesSheet = all.find((s) => /^sales$/i.test(s.name));
      if (templateSalesSheet && templateSalesSheet.rows.length <= 1) {
        toast.error("Couldn't read the file", {
          description:
            "The Sales sheet in that template is still empty. Add your rows to it and upload again.",
        });
        setBusy(false);
        return;
      }

      if (!usable.length) {
        toast.error("Couldn't read the file", {
          description: "That workbook has no sheet with data in it.",
        });
        setBusy(false);
        return;
      }

      // Prefer the template's own data sheet by name; otherwise the first
      // sheet carrying data, as before.
      const preferred = Math.max(
        0,
        usable.findIndex((s) => /^sales$/i.test(s.name))
      );
      const chosen = usable[preferred];
      // Sheets people keep rarely start with their headings — there is a
      // title, often a month banner, then the headers.
      const detected = detectHeaderRow(chosen.rows);
      const headerCells = (chosen.rows[detected - 1] ?? []).map((c) => String(c ?? ""));

      // A template file is explicit on every row by construction, so carrying
      // values down blank cells has nothing to do — and doing it anyway is
      // actively harmful: a blank Receipt No would inherit the row above,
      // silently folding a separate sale into the previous receipt and
      // re-dating it to that receipt's day.
      const looksLikeTemplate = isTemplateSheet(headerCells);
      setFillDown(!looksLikeTemplate);
      setIsTemplate(looksLikeTemplate);

      setFileName(f.name);
      setSheets(usable);
      setSheetIndex(preferred);
      setHeaderRow(detected);
      setMapping(autoDetectMapping(headerCells));
      setStep("map");
    } catch {
      toast.error("Couldn't read the file", {
        description: "Please make sure it's a .xlsx workbook and try again.",
      });
    }
    setBusy(false);
  }

  function reMap(nextSheet: number, nextHeaderRow: number) {
    const s = sheets[nextSheet];
    if (!s) return;
    const cells = s.rows[Math.max(0, nextHeaderRow - 1)] ?? [];
    setMapping(autoDetectMapping(cells.map((c) => String(c ?? ""))));
  }

  /** Re-detect the header row when the user switches sheet. */
  function switchSheet(nextIndex: number) {
    const s = sheets[nextIndex];
    if (!s) return;
    const detected = detectHeaderRow(s.rows);
    setSheetIndex(nextIndex);
    setHeaderRow(detected);
    reMap(nextIndex, detected);
  }

  async function goToReview() {
    if (!build || !branchId) {
      toast.error("Select an active branch before importing.");
      return;
    }
    setBusy(true);

    // Ask the server which product names it already knows, so unknowns are
    // listed for approval rather than created behind the user's back.
    const priceByRef = new Map<string, number | null>();
    const costs = new Map<string, number>();
    for (const sale of build.sales) {
      for (const line of sale.lines) {
        if (!priceByRef.has(line.product_ref)) {
          priceByRef.set(line.product_ref, line.unit_price);
        }
        // Selling price less profit per unit is the cost the book was working
        // to, so a product created here starts with a real cost basis rather
        // than a zero that would report every sale as pure margin.
        if (
          !costs.has(line.product_ref) &&
          line.profit !== null &&
          line.unit_price !== null &&
          line.quantity > 0
        ) {
          const cost = line.unit_price - line.profit / line.quantity;
          if (cost >= 0) costs.set(line.product_ref, Math.round(cost * 100) / 100);
        }
      }
    }
    setCostByRef(costs);

    const res = await preflightSalesImportAction({
      branch_id: branchId,
      refs: [...priceByRef].map(([ref, price]) => ({ ref, price })),
    });
    setBusy(false);

    if (!res.ok) {
      toast.error("Couldn't check the products in your file", {
        description: res.error,
      });
      return;
    }

    setUnmatched(res.unmatched);
    setCreateRefs(Object.fromEntries(res.unmatched.map((u) => [u.ref, true])));
    setCreatePrices(
      Object.fromEntries(
        res.unmatched.map((u) => [u.ref, u.suggested_price ? String(u.suggested_price) : ""])
      )
    );
    setStep("review");
  }

  async function runImport() {
    if (!build || !branchId) return;
    setBusy(true);

    // Sales whose products are unknown and not being created cannot be
    // written, so they are dropped here rather than failing one by one.
    const skipRefs = new Set(
      unmatched.filter((u) => !createRefs[u.ref]).map((u) => u.ref.toLowerCase())
    );
    const importable = build.sales.filter(
      (s) => !s.lines.some((l) => skipRefs.has(l.product_ref.toLowerCase()))
    );

    const toCreate = unmatched
      .filter((u) => createRefs[u.ref])
      .map((u) => ({
        ref: u.ref,
        price: Number(createPrices[u.ref] || 0) || 0,
        cost: costByRef.get(u.ref),
      }));

    const batches = batchSales(importable, BATCH_SIZE);
    setProgress({ done: 0, total: importable.length });

    const totals: Summary = {
      imported: 0,
      failed: [],
      duplicates: 0,
      createdProducts: 0,
      totalValue: 0,
    };

    // One id for the whole import, shared by every batch, so the orders it
    // creates can later be found as a group.
    const importBatchId = crypto.randomUUID();

    for (let i = 0; i < batches.length; i += 1) {
      const res = await importSalesAction({
        branch_id: branchId,
        sales: batches[i],
        // Only the first batch creates products; later ones would duplicate.
        create_products: i === 0 ? toCreate : undefined,
        default_payment_method: defaultMethod,
        import_batch_id: importBatchId,
      });

      if (!res.ok) {
        toast.error("Couldn't import sales", {
          description:
            totals.imported > 0
              ? `${res.error} ${totals.imported} ${
                  totals.imported === 1 ? "sale was" : "sales were"
                } imported before this.`
              : res.error,
        });
        setBusy(false);
        return;
      }

      totals.imported += res.imported;
      totals.failed.push(...res.failed);
      totals.duplicates += res.duplicates.length;
      totals.createdProducts += res.created_products;
      totals.totalValue += res.total_value;
      setProgress({ done: Math.min(importable.length, (i + 1) * BATCH_SIZE), total: importable.length });
    }

    setSummary(totals);
    setStep("done");
    setBusy(false);

    // The full breakdown stays on the done step; the toast is the headline.
    const headline = `${totals.imported} ${
      totals.imported === 1 ? "sale" : "sales"
    } imported${
      totals.createdProducts > 0
        ? ` · ${totals.createdProducts} products created`
        : ""
    }`;
    if (totals.failed.length > 0) {
      toast.warning("Sales imported with issues", {
        description: `${headline}. ${totals.failed.length} couldn't be imported — see the list in the dialog.`,
      });
    } else {
      toast.success("Sales imported", { description: headline });
    }

    if (totals.imported > 0) {
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["sales-reports"] });
    }
  }

  function reset() {
    setStep("upload");
    setBusy(false);
    setFileName("");
    setSheets([]);
    setSheetIndex(0);
    setHeaderRow(1);
    setMapping({});
    setUnmatched([]);
    setCreateRefs({});
    setCreatePrices({});
    setCostByRef(new Map());
    setProgress({ done: 0, total: 0 });
    setSummary(null);
  }

  const willCreate = unmatched.filter((u) => createRefs[u.ref]).length;
  const willSkip = unmatched.length - willCreate;
  // Sales the sheet left undated. The server refuses these rather than
  // stamping them with today, so they are worth naming here — before the
  // import runs — while the fix is still one tick of the carry-down box.
  const undated = build?.sales.filter((sale) => !sale.occurred_at) ?? [];

  /**
   * The sales that will actually land.
   *
   * One filter rather than subtracting each exclusion from the total: a sale
   * can be both undated AND reference a product being left out, and counting
   * it twice drove the headline figure negative.
   */
  const importable = useMemo(() => {
    if (!build) return [];
    const leftOut = new Set(
      unmatched
        .filter((u) => !createRefs[u.ref])
        .map((u) => u.ref.toLowerCase())
    );
    return build.sales.filter(
      (sale) =>
        sale.occurred_at &&
        !sale.lines.some((l) => leftOut.has(l.product_ref.toLowerCase()))
    );
  }, [build, unmatched, createRefs]);

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet className="h-5 w-5" />
            Import sales from Excel
          </DialogTitle>
          <DialogDescription>
            {step === "upload" &&
              "Bring existing sales history in from a spreadsheet instead of typing it back in."}
            {step === "map" &&
              `Check each column of ${fileName || "your file"} is going to the right field.`}
            {step === "review" && "Last look before anything is written."}
            {step === "done" && "Import finished."}
          </DialogDescription>
        </DialogHeader>

        {/* ── Step 1: file ── */}
        {step === "upload" && (
          <div className="space-y-4">
            {/* Two ways in. The template is the quick path for anyone happy to
                reshape their data; the mapper below it is what handles a book
                that already exists in its own shape. Neither is the "proper"
                one, so they are presented as equals. */}
            <div className="rounded-md border border-primary/30 bg-accent p-3">
              <p className="text-xs font-medium text-foreground">
                Start from our template
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                A ready-made sheet with the right columns and instructions.
                Fill it in, upload it, and there is nothing to map.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="mt-2.5"
                disabled={templateBusy}
                onClick={handleDownloadTemplate}
              >
                {templateBusy ? (
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                )}
                Download Excel template
              </Button>
            </div>

            <div className="rounded-md border bg-muted/30 p-3 text-xs text-muted-foreground">
              <p className="mb-1 font-medium text-foreground">
                Or upload the sheet you already keep
              </p>
              <p>
                Columns are matched by name where we can recognise them, and
                anything we can&apos;t, you map yourself on the next step. A
                product column is required, plus either a unit price or a total.
              </p>
              <p className="mt-1.5">
                Rows sharing a receipt or invoice number are imported as one
                sale with several items.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="salesFile">Excel file (.xlsx)</Label>
              <input
                id="salesFile"
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={handleFile}
                disabled={busy}
                className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-primary-foreground"
              />
              {busy && (
                <p className="flex items-center gap-2 text-xs text-muted-foreground">
                  <Loader2 className="h-3 w-3 animate-spin" /> Reading the file…
                </p>
              )}
            </div>
          </div>
        )}

        {/* ── Step 2: mapping ── */}
        {step === "map" && sheet && (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              {sheets.length > 1 && (
                <div className="space-y-1.5">
                  <Label>Sheet</Label>
                  <Select
                    value={String(sheetIndex)}
                    onValueChange={(v) => switchSheet(Number(v))}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {sheets.map((s, i) => (
                        <SelectItem key={s.name} value={String(i)}>
                          {s.name} ({s.rows.length} rows)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="headerRow">Header row</Label>
                <Input
                  id="headerRow"
                  type="number"
                  min={1}
                  max={Math.max(1, (sheet.rows.length || 1) - 1)}
                  value={headerRow}
                  onChange={(e) => {
                    const n = Math.max(1, Number(e.target.value) || 1);
                    setHeaderRow(n);
                    reMap(sheetIndex, n);
                  }}
                />
                <p className="text-xs text-muted-foreground">
                  Move this down if the sheet starts with a title.
                </p>
              </div>
            </div>

            <div className="rounded-md border">
              <div className="grid grid-cols-2 gap-2 border-b bg-muted/40 px-3 py-2 text-xs font-medium">
                <span>Column in your file</span>
                <span>Import as</span>
              </div>
              <div className="divide-y">
                {headers.map((header, col) => {
                  const sample = body.find(
                    (r) => r[col] !== null && String(r[col] ?? "").trim() !== ""
                  )?.[col];
                  const chosen = mapping[col]
                    ? SALE_FIELD_BY_KEY.get(mapping[col] as SaleFieldKey)
                    : undefined;
                  return (
                    <div key={col} className="px-3 py-2">
                    <div
                      className="grid grid-cols-2 items-center gap-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{header}</p>
                        <p className="truncate text-xs text-muted-foreground">
                          {sample === undefined || sample === null
                            ? "—"
                            : String(sample instanceof Date ? sample.toDateString() : sample)}
                        </p>
                      </div>
                      <Select
                        value={mapping[col] ?? IGNORE}
                        onValueChange={(v) =>
                          setMapping((m) => {
                            const key = v === IGNORE ? null : (v as SaleFieldKey);
                            const next: ColumnMapping = { ...m };
                            // One field, one column: taking a field frees it
                            // from whichever column held it before.
                            if (key) {
                              for (const k of Object.keys(next)) {
                                if (next[Number(k)] === key) next[Number(k)] = null;
                              }
                            }
                            next[col] = key;
                            return next;
                          })
                        }
                      >
                        <SelectTrigger className="h-9">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={IGNORE}>Ignore this column</SelectItem>
                          {SALE_FIELDS.map((f) => (
                            <SelectItem key={f.key} value={f.key}>
                              {f.label}
                              {f.required ? " (required)" : ""}
                              {f.kind === "reference" && " — kept, not counted"}
                              {f.kind === "summary" && " — read, not imported"}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>

                    {/* Only the two non-core kinds get an explanation: what
                        "Product" does is obvious, what "Profit" does is not. */}
                    {chosen && chosen.kind !== "core" && (
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {chosen.hint}
                      </p>
                    )}
                    </div>
                  );
                })}
              </div>
            </div>

            {missing.length > 0 && (
              <p className="text-xs text-destructive">
                Still needed: {missing.map((f) => f.label).join(", ")}
              </p>
            )}
            {missing.length === 0 && !hasAmountSource(mapping) && (
              <p className="text-xs text-destructive">
                Map either a unit price or a total amount so the sale has a
                value.
              </p>
            )}
            {isTemplate && (
              <p className="flex items-start gap-2 rounded-md border border-primary/30 bg-accent p-3 text-xs">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                <span>
                  <span className="font-medium text-foreground">
                    Recognised as the StorePilot template.
                  </span>{" "}
                  <span className="text-muted-foreground">
                    Every column is already mapped and carrying values down is
                    switched off, because a template row is complete on its own.
                    Check the mapping below and continue.
                  </span>
                </span>
              </p>
            )}
            <label className="flex items-start gap-2 rounded-md border bg-muted/30 p-3">
              <input
                type="checkbox"
                className="mt-0.5 h-4 w-4 shrink-0"
                checked={fillDown}
                onChange={(e) => setFillDown(e.target.checked)}
              />
              <span className="text-xs">
                <span className="font-medium text-foreground">
                  Carry dates, receipts and customers down blank rows
                </span>
                <span className="block text-muted-foreground">
                  For sheets that write the date once per day and leave it
                  blank on the item lines underneath. Turn off if a blank
                  really means &ldquo;no date&rdquo;.
                </span>
              </span>
            </label>

            {build && (
              <p className="text-xs text-muted-foreground">
                <Wand2 className="mr-1 inline h-3 w-3" />
                {build.sales.length} sales from {body.length} rows
                {build.skipped.length > 0 && ` · ${build.skipped.length} rows skipped`}
                {build.ignored > 0 && ` · ${build.ignored} heading/total rows passed over`}
                {" · dates read as "}
                {build.dateOrder === "day-first" ? "day/month" : "month/day"}
              </p>
            )}
          </div>
        )}

        {/* ── Step 3: review ── */}
        {step === "review" && build && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 text-center">
              <Stat label="Sales" value={importable.length} />
              <Stat label="New products" value={willCreate} />
              <Stat label="Rows skipped" value={build.skipped.length} />
            </div>

            {/* Undated sales are refused, so say so up front. The date comes
                from the sheet as written; where the sheet never wrote one,
                inventing today's would put a months-old sale in this week's
                takings. */}
            {undated.length > 0 && (
              <div className="rounded-md border border-warning/40 bg-warning-subtle px-3 py-2">
                <p className="text-xs font-medium text-warning">
                  {undated.length} sale{undated.length === 1 ? "" : "s"} with no
                  date — {undated.length === 1 ? "it" : "they"} won&apos;t be
                  imported
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {fillDown
                    ? "No date appears on these rows or anywhere above them. Add one in the sheet and import again."
                    : "Tick “Carry dates down blank rows” above if your sheet writes the date once per day, or add a date in the sheet."}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Row
                  {undated.length === 1 ? " " : "s "}
                  {undated
                    .flatMap((sale) => sale.rows)
                    .slice(0, 20)
                    .join(", ")}
                  {undated.flatMap((sale) => sale.rows).length > 20 && "…"}
                </p>
              </div>
            )}

            <div className="space-y-1.5">
              <Label>Payment method for rows that don&apos;t name one</Label>
              <Select
                value={defaultMethod}
                onValueChange={(v) => setDefaultMethod(v as PaymentMethod)}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {PAYMENT_METHODS.map((m) => (
                    <SelectItem key={m.value} value={m.value}>
                      {m.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {unmatched.length > 0 && (
              <div className="rounded-md border">
                <div className="border-b bg-muted/40 px-3 py-2 text-xs font-medium">
                  {unmatched.length} product
                  {unmatched.length === 1 ? "" : "s"} not in your catalogue
                  {willSkip > 0 && ` · ${willSkip} will be left out`}
                </div>
                <div className="max-h-56 divide-y overflow-y-auto">
                  {unmatched.map((u) => (
                    <div key={u.ref} className="flex items-center gap-3 px-3 py-2">
                      <input
                        type="checkbox"
                        className="h-4 w-4 shrink-0"
                        checked={!!createRefs[u.ref]}
                        onChange={(e) =>
                          setCreateRefs((s) => ({ ...s, [u.ref]: e.target.checked }))
                        }
                        aria-label={`Create ${u.ref}`}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm">{u.ref}</span>
                      <Input
                        type="number"
                        step="0.01"
                        min="0"
                        className="h-8 w-28"
                        value={createPrices[u.ref] ?? ""}
                        placeholder="Price"
                        disabled={!createRefs[u.ref]}
                        onChange={(e) =>
                          setCreatePrices((s) => ({ ...s, [u.ref]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                </div>
                <p className="border-t px-3 py-2 text-xs text-muted-foreground">
                  Created products have stock tracking on, starting at zero —
                  record a Stock Adjustment to set real counts. This import
                  doesn&apos;t change stock. Unticked products are left out
                  along with the sales that reference them.
                </p>
              </div>
            )}

            {build.skipped.length > 0 && (
              <details className="rounded-md border px-3 py-2">
                <summary className="cursor-pointer text-xs font-medium">
                  {build.skipped.length} rows we couldn&apos;t read
                </summary>
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                  {build.skipped.slice(0, 100).map((s, i) => (
                    <li key={i}>
                      Row {s.row}: {s.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}

            <p className="rounded-md bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
              These are recorded as completed sales dated when they happened, so
              they appear in sales history, reports and customer totals. Stock
              counts are left untouched — the goods left the shelf when the sale
              did.
            </p>

            {busy && progress.total > 0 && (
              <div className="space-y-1">
                <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary transition-all"
                    style={{
                      width: `${Math.round((progress.done / progress.total) * 100)}%`,
                    }}
                  />
                </div>
                <p className="text-xs text-muted-foreground">
                  Imported {progress.done} of {progress.total}…
                </p>
              </div>
            )}
          </div>
        )}

        {/* ── Step 4: done ── */}
        {step === "done" && summary && (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-md border border-success/30 bg-success-subtle px-3 py-2 text-sm">
              <CheckCircle2 className="h-4 w-4 text-success" />
              <span className="font-semibold">
                {summary.imported} sales imported
                {summary.createdProducts > 0 &&
                  ` · ${summary.createdProducts} products created`}
              </span>
            </div>

            {/* Not a failure, and worth saying so plainly: this is what the
                user sees after correcting a few rows and re-uploading the
                whole sheet, and silence here would read as data lost. */}
            {summary.duplicates > 0 && (
              <p className="rounded-md border bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
                <span className="font-medium text-foreground">
                  {summary.duplicates}{" "}
                  {summary.duplicates === 1 ? "sale was" : "sales were"} already
                  imported
                </span>{" "}
                and {summary.duplicates === 1 ? "was" : "were"} skipped, so
                nothing has been counted twice.
              </p>
            )}

            {summary.failed.length > 0 && (
              <details className="rounded-md border px-3 py-2" open>
                <summary className="cursor-pointer text-xs font-medium">
                  {summary.failed.length} sales couldn&apos;t be imported
                </summary>
                <ul className="mt-2 max-h-48 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                  {summary.failed.slice(0, 100).map((f, i) => (
                    <li key={i}>
                      Rows {f.rows.join(", ")}: {f.message}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-2">
          {step === "map" && (
            <Button variant="outline" onClick={() => setStep("upload")} disabled={busy}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              Back
            </Button>
          )}
          {step === "review" && (
            <Button variant="outline" onClick={() => setStep("map")} disabled={busy}>
              <ArrowLeft className="mr-1 h-4 w-4" />
              Back
            </Button>
          )}

          {step === "upload" && (
            <Button variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          )}

          {step === "map" && (
            <Button onClick={goToReview} disabled={busy || !canProceedFromMapping}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Continue
            </Button>
          )}

          {step === "review" && (
            <Button onClick={runImport} disabled={busy}>
              {busy && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Import sales
            </Button>
          )}

          {step === "done" && (
            <>
              <Button variant="outline" onClick={reset}>
                Import another
              </Button>
              <Button onClick={() => onOpenChange(false)}>Done</Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-md border bg-muted/30 px-2 py-2">
      <p className="text-lg font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

/** Sales that reference a product the user chose not to create. */
