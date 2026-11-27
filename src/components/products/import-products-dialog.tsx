"use client";

import { useState } from "react";
import {
  Loader2,
  FileUp,
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter,
} from "@/components/ui/dialog";
import {
  checkProductImportAction,
  importProductsAction,
  type ImportNameCheck,
  type ImportProductsResult,
} from "@/lib/products/actions";
import { productNameKey } from "@/lib/products/identity";
import { cn } from "@/lib/utils/cn";
import { parseCsv } from "@/lib/utils/csv";
import {
  parseProducts,
  parseUnits,
  type Cell,
  type ProductDraft,
  type RowProblem,
  type UnitDraft,
} from "@/lib/products/import/parse";
import { isExampleRow } from "@/lib/products/import/template";
import { useQueryClient } from "@tanstack/react-query";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

interface ImportProductsDialogProps {
  open: boolean;
  onOpenChange: (o: boolean) => void;
}

/**
 * Import a catalogue.
 *
 * The file is parsed and fully validated in the browser, and only clean rows
 * are sent. A half-built catalogue is expensive to unpick — far more so than a
 * sale, which stands alone — so every problem is named with its sheet and row
 * before anything is written.
 */
export function ImportProductsDialog({ open, onOpenChange }: ImportProductsDialogProps) {
  const [fileName, setFileName] = useState("");
  const [products, setProducts] = useState<ProductDraft[]>([]);
  const [units, setUnits] = useState<UnitDraft[]>([]);
  const [problems, setProblems] = useState<RowProblem[]>([]);
  const [pending, setPending] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportProductsResult | null>(null);
  // What each row will do against the products already in the branch, and
  // the user's answer for every near-match (product id, or "new").
  const [checks, setChecks] = useState<ImportNameCheck[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [decisions, setDecisions] = useState<Record<string, string>>({});
  const queryClient = useQueryClient();
  // Imports target the user's currently-active branch. Products are
  // branch-scoped (00041), so the upload only populates one branch's
  // catalog. Admins can re-run per branch to mirror imports.
  const branchId = useAuthStore((s) => s.currentBranch?.id);
  const currency = useAuthStore((s) => s.organisation?.settings?.currency ?? "GHS");
  const orgName = useAuthStore((s) => s.organisation?.name ?? null);

  async function handleDownloadTemplate() {
    setBusy(true);
    try {
      const { downloadProductTemplate } = await import(
        "@/lib/products/import/template"
      );
      await downloadProductTemplate({ currency, businessName: orgName });
    } catch {
      toast.error("Couldn't build the template", {
        description: "Please try again.",
      });
    }
    setBusy(false);
  }

  function ingest(
    productRows: Cell[][],
    productHeaders: string[],
    unitRows: Cell[][],
    unitHeaders: string[]
  ): ProductDraft[] {
    const parsed = parseProducts(productRows, productHeaders);
    const allProblems: RowProblem[] = [...parsed.errors];

    // The template ships a filled-in example so the shape is obvious. Left in
    // by mistake it would become a real product in a real catalogue, so it is
    // skipped by name rather than quietly created.
    const kept: ProductDraft[] = [];
    for (const draft of parsed.products) {
      if (isExampleRow(draft)) {
        allProblems.push({
          sheet: "Products",
          row: draft.row,
          severity: "warning",
          message: "The template's example row — skipped.",
        });
        continue;
      }
      kept.push(draft);
    }

    const parsedUnits = parseUnits(unitRows, unitHeaders, kept);
    allProblems.push(...parsedUnits.errors);

    setProducts(kept);
    setUnits(parsedUnits.units);
    setProblems(allProblems);
    // The row-by-row list stays in the dialog; this just says it's there.
    const errorCount = allProblems.filter((p) => p.severity === "error").length;
    if (errorCount > 0) {
      toast.error("This file can't be imported", {
        description: allProblems.find((p) => p.severity === "error")?.message,
      });
    } else if (allProblems.length > 0) {
      toast.warning("Some details are missing", {
        description: `You can still import — ${allProblems.length} ${
          allProblems.length === 1 ? "gap is" : "gaps are"
        } listed in the dialog to finish later.`,
      });
    }
    return errorCount > 0 ? [] : kept;
  }

  /** Compare the file's names with the branch's products before importing. */
  async function runCheck(drafts: ProductDraft[]) {
    if (!branchId || drafts.length === 0) return;
    setChecking(true);
    const res = await checkProductImportAction(
      drafts.map((d) => d.name),
      branchId
    );
    if (res.ok) setChecks(res.rows);
    else setCheckError(res.error);
    setChecking(false);
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0] ?? null;
    setResult(null);
    setProducts([]);
    setUnits([]);
    setProblems([]);
    setChecks(null);
    setCheckError(null);
    setDecisions({});
    setFileName(f?.name ?? "");
    if (!f) return;

    setBusy(true);
    try {
      if (/\.csv$/i.test(f.name)) {
        // The catalogue's own Export CSV still lands here, as do files saved
        // from the previous template. Same parser, one sheet, no pack units.
        const rows = parseCsv(await f.text());
        if (rows.length === 0) {
          toast.error("Couldn't read the file", {
            description: "That file has no rows in it.",
          });
          setBusy(false);
          return;
        }
        const headers = Object.keys(rows[0]);
        await runCheck(ingest(
          rows.map((r) => headers.map((h) => r[h] as Cell)),
          headers,
          [],
          []
        ));
      } else {
        // Loaded on demand — most sessions never open this dialog.
        const { default: readXlsxFile } = await import("read-excel-file/browser");
        const sheets = (await readXlsxFile(f, { getSheets: true } as never)) as unknown as {
          sheet: string;
          data: Cell[][];
        }[];

        const find = (name: string) =>
          sheets.find((s) => s.sheet.trim().toLowerCase() === name)?.data ?? [];
        // Fall back to the first sheet so a workbook that was renamed, or one
        // a shop built themselves, still imports.
        const productSheet = find("products").length
          ? find("products")
          : sheets[0]?.data ?? [];
        const unitSheet = find("units");

        if (productSheet.length < 2) {
          toast.error("Couldn't read the file", {
            description:
              "The Products sheet has no rows filled in. Add your products and upload again.",
          });
          setBusy(false);
          return;
        }

        await runCheck(ingest(
          productSheet.slice(1),
          (productSheet[0] ?? []).map((c) => String(c ?? "")),
          unitSheet.slice(1),
          (unitSheet[0] ?? []).map((c) => String(c ?? ""))
        ));
      }
    } catch {
      toast.error("Couldn't read the file", {
        description:
          "Please upload the .xlsx template, or a .csv, and try again.",
      });
    }
    setBusy(false);
  }

  async function handleImport() {
    if (!branchId) {
      toast.error("Select an active branch before importing.");
      return;
    }
    setPending(true);
    setResult(null);
    const importResult = await importProductsAction(
      products.map((p) => ({
        name: p.name,
        category: p.category,
        description: p.description,
        base_price: p.base_price,
        cost_price: p.cost_price,
        tax_rate: p.tax_rate,
        unit: p.unit,
        track_inventory: p.track_inventory,
        track_expiry: p.track_expiry,
        opening_stock: p.opening_stock,
        reorder_point: p.reorder_point,
        reorder_qty: p.reorder_qty,
      })),
      branchId,
      units.map((u) => ({
        product_ref: u.product_ref,
        name: u.name,
        factor: u.factor,
        price: u.price,
        is_stock_unit: u.is_stock_unit,
        is_default_sale_unit: u.is_default_sale_unit,
        is_sellable: u.is_sellable,
      })),
      decisions
    );
    setPending(false);
    setResult(importResult);

    // The full breakdown stays in the dialog; the toast is the headline.
    const written = importResult.inserted + importResult.updated;
    const summary = `${importResult.inserted} added · ${importResult.updated} updated${
      importResult.failed > 0 ? ` · ${importResult.failed} failed` : ""
    }`;
    if (written === 0 && !importResult.ok) {
      toast.error("Couldn't import products", {
        description: importResult.errors[0]?.message ?? summary,
      });
    } else if (!importResult.ok || importResult.failed > 0 || importResult.stock_skipped > 0) {
      toast.warning("Products imported with issues", {
        description: `${summary}. See the dialog for details.`,
      });
    } else {
      toast.success("Products imported", { description: summary });
    }
    if (importResult.inserted > 0 || importResult.updated > 0) {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["categories"] });
      queryClient.invalidateQueries({ queryKey: ["inventory"] });
      queryClient.invalidateQueries({ queryKey: ["product_units"] });
    }
  }

  function reset() {
    setFileName("");
    setProducts([]);
    setUnits([]);
    setProblems([]);
    setResult(null);
    setChecks(null);
    setCheckError(null);
    setDecisions({});
  }

  // Only a file that isn't a product sheet at all blocks the import. Gaps in
  // individual rows are warnings: the rows go in and get finished later.
  const errors = problems.filter((p) => p.severity === "error");
  const warnings = problems.filter((p) => p.severity === "warning");
  const blocked = errors.length > 0;
  const noPrice = products.filter((p) => p.base_price === null).length;
  const count = (status: ImportNameCheck["status"]) =>
    checks?.filter((c) => c.status === status).length ?? 0;
  const similarRows = checks?.filter((c) => c.status === "similar") ?? [];
  const undecided = similarRows.filter(
    (c) => !decisions[productNameKey(c.name)]
  ).length;
  const decideAll = (pick: (c: ImportNameCheck) => string) =>
    setDecisions((prev) => {
      const next = { ...prev };
      for (const c of similarRows) next[productNameKey(c.name)] = pick(c);
      return next;
    });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => {
        if (!o) reset();
        onOpenChange(o);
      }}
    >
      <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileUp className="h-5 w-5" />
            Import products
          </DialogTitle>
          <DialogDescription>
            Products, prices, stock and pack sizes in one file. Rows are matched
            by product name, so re-importing updates instead of duplicating.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-md border border-primary/30 bg-accent p-3">
            <p className="text-xs font-medium text-foreground">
              Start from the template
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Three sheets: your products, an optional one for pack sizes, and
              instructions. It comes with one filled-in example — delete that
              row before you upload.
            </p>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-2.5"
              disabled={busy}
              onClick={handleDownloadTemplate}
            >
              {busy ? (
                <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
              ) : (
                <Download className="mr-1.5 h-3.5 w-3.5" />
              )}
              Download Excel template
            </Button>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="importFile">Excel file (.xlsx) or CSV</Label>
            <input
              id="importFile"
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={handleFileChange}
              disabled={pending}
              className="block w-full text-sm file:mr-3 file:rounded-md file:border-0 file:bg-primary file:px-3 file:py-1.5 file:text-primary-foreground"
            />
          </div>

          {errors.length > 0 && !result && (
            <div className="rounded-md border border-destructive/40 bg-danger-subtle p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-destructive">
                <AlertCircle className="h-4 w-4" />
                This file can&apos;t be imported
              </p>
              <ul className="mt-2 space-y-1 text-xs text-muted-foreground">
                {errors.map((p, i) => (
                  <li key={i}>{p.message}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Gaps don't stop the import. They're listed so the shop knows
              exactly what to finish afterwards. */}
          {!blocked && warnings.length > 0 && !result && (
            <div className="rounded-md border border-warning/30 bg-warning-subtle p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
                {warnings.length} {warnings.length === 1 ? "detail is" : "details are"} missing
                or couldn&apos;t be read
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                You can still import. Blank fields are left blank — fill them in
                from Products afterwards.
              </p>
              <ul className="mt-2 max-h-52 space-y-1 overflow-y-auto text-xs text-muted-foreground">
                {warnings.slice(0, 100).map((p, i) => (
                  <li key={i}>
                    <span className="font-medium text-foreground">
                      {p.sheet} row {p.row}:
                    </span>{" "}
                    {p.message}
                  </li>
                ))}
              </ul>
              {warnings.length > 100 && (
                <p className="mt-2 text-xs text-muted-foreground">
                  …and {warnings.length - 100} more.
                </p>
              )}
            </div>
          )}

          {products.length > 0 && !blocked && !result && (
            <div className="rounded-md border bg-muted/30 p-3 text-xs">
              <p className="mb-1 font-medium text-foreground">Ready to import</p>
              <p className="text-muted-foreground">
                <span className="font-semibold">{products.length}</span>{" "}
                {products.length === 1 ? "product" : "products"}
                {units.length > 0 && (
                  <>
                    {" "}
                    and <span className="font-semibold">{units.length}</span> pack{" "}
                    {units.length === 1 ? "size" : "sizes"}
                  </>
                )}{" "}
                from <span className="font-mono">{fileName}</span>.
              </p>
              {noPrice > 0 && (
                <p className="mt-1 text-warning">
                  {noPrice} {noPrice === 1 ? "has" : "have"} no selling price yet
                  and can&apos;t be sold at the till until one is set.
                </p>
              )}
              {checking && (
                <p className="mt-2 flex items-center gap-1.5 text-muted-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking against
                  your products…
                </p>
              )}
              {checks && (
                <ul className="mt-2 space-y-0.5 text-muted-foreground">
                  <li>
                    <span className="font-semibold text-foreground">{count("new")}</span> new
                  </li>
                  {count("update") > 0 && (
                    <li>
                      <span className="font-semibold text-foreground">{count("update")}</span>{" "}
                      already in your products: their details are updated, their stock
                      is left as it is
                    </li>
                  )}
                  {count("restore") > 0 && (
                    <li>
                      <span className="font-semibold text-foreground">{count("restore")}</span>{" "}
                      removed earlier: they come back with their history
                    </li>
                  )}
                  {similarRows.length > 0 && (
                    <li>
                      <span className="font-semibold text-foreground">{similarRows.length}</span>{" "}
                      look like products you already have: choose below
                    </li>
                  )}
                </ul>
              )}
              {checkError && (
                <p className="mt-2 text-warning">
                  Couldn&apos;t check the file against your products ({checkError}).
                  Products with the same name are still updated, not added twice.
                </p>
              )}
            </div>
          )}

          {/* Near-matches are never guessed. A wrong "same" overwrites the
              wrong product's details; a wrong "new" is a duplicate. */}
          {similarRows.length > 0 && !blocked && !result && (
            <div className="rounded-md border border-warning/30 bg-warning-subtle p-3">
              <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <AlertTriangle className="h-4 w-4 shrink-0 text-warning" />
                Are these the same products?
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                These names are very close to products you already have. Pick the
                existing product to update it, or New product if it&apos;s different.
              </p>
              {similarRows.length > 1 && (
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => decideAll((c) => c.similar?.[0]?.id ?? "new")}
                  >
                    All are the same product
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => decideAll(() => "new")}
                  >
                    All are new products
                  </Button>
                </div>
              )}
              <ul className="mt-3 max-h-72 space-y-2.5 overflow-y-auto">
                {similarRows.map((c) => {
                  const key = productNameKey(c.name);
                  const options = [
                    ...(c.similar ?? []).map((m) => ({
                      value: m.id,
                      label: `Same as ${m.name}`,
                    })),
                    { value: "new", label: "New product" },
                  ];
                  return (
                    <li key={key} className="rounded-md border bg-card p-2.5">
                      <p className="break-words text-sm font-medium">{c.name}</p>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {options.map((o) => (
                          <button
                            key={o.value}
                            type="button"
                            aria-pressed={decisions[key] === o.value}
                            onClick={() =>
                              setDecisions((prev) => ({ ...prev, [key]: o.value }))
                            }
                            className={cn(
                              "rounded-md border px-2.5 py-1 text-left text-xs transition-colors",
                              decisions[key] === o.value
                                ? "border-primary bg-primary text-primary-foreground"
                                : "hover:bg-muted"
                            )}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          {result && (
            <div
              className={`rounded-md border p-3 text-sm ${
                result.ok
                  ? "border-success/30 bg-success-subtle"
                  : "border-warning/30 bg-warning-subtle"
              }`}
            >
              <div className="flex items-center gap-2 mb-1">
                {result.ok ? (
                  <CheckCircle2 className="h-4 w-4 text-success" />
                ) : (
                  <AlertCircle className="h-4 w-4 text-warning" />
                )}
                <span className="font-semibold">
                  {result.inserted} added · {result.updated} updated
                  {result.units_written > 0 &&
                    ` · ${result.units_written} pack sizes`}
                  {result.failed > 0 && ` · ${result.failed} failed`}
                </span>
              </div>
              {result.stock_skipped > 0 && (
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {result.stock_skipped}{" "}
                  {result.stock_skipped === 1 ? "product" : "products"} already
                  existed, so the opening stock in your file was not applied —
                  their current stock is whatever your sales and stock takes have
                  made it. Adjust those from Inventory.
                </p>
              )}
              {result.errors.length > 0 && (
                <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto text-xs">
                  {result.errors.map((e, idx) => (
                    <li key={idx}>
                      {e.row > 0 ? `Row ${e.row}: ` : ""}
                      {e.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={pending}
          >
            Close
          </Button>
          <Button
            type="button"
            onClick={handleImport}
            disabled={
              pending || checking || undecided > 0 || products.length === 0 || blocked || !!result
            }
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Import {products.length > 0 ? `${products.length} ` : ""}
            {products.length === 1 ? "product" : "products"}
            {!blocked && warnings.length > 0 ? " anyway" : ""}
          </Button>
        </DialogFooter>
        {undecided > 0 && !result && (
          <p className="text-right text-xs text-muted-foreground">
            Choose for {undecided} {undecided === 1 ? "product" : "products"} above to import.
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}
