"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, Eraser, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import { cn } from "@/lib/utils/cn";
import {
  previewOrgDataWipeAction,
  wipeOrgDataAction,
} from "@/lib/admin/org-data-actions";
import {
  ORG_DATA_GROUPS,
  type OrgDataGroup,
  type OrgDataPreview,
} from "@/lib/admin/org-data-groups";
import { toast } from "@/lib/toast";

/**
 * Clear a tenant's data, module by module, without deleting the tenant.
 * ─────────────────────────────────────────────────────────────────────────────
 * Built around one idea: nothing is destroyed until the operator has been
 * shown, in rows, exactly what will go. Tick the modules, press Check, read
 * the table, then confirm by typing the org's name. The preview and the wipe
 * count the same way — both call the same SQL — so the table cannot promise
 * something different from what happens.
 *
 * The catalogue implication is surfaced rather than hidden. Products cascade
 * into order lines and stock rows, so ticking Products silently means ticking
 * Sales and Stock too; the preview says so in as many words and shows those
 * rows in the count.
 */
export function OrgDataWipeControls({
  orgId,
  orgName,
}: {
  orgId: string;
  orgName: string;
}) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<OrgDataGroup>>(new Set());
  const [preview, setPreview] = useState<OrgDataPreview | null>(null);
  const [checking, startChecking] = useTransition();
  const [confirmOpen, setConfirmOpen] = useState(false);

  const groups = [...selected];

  function toggle(id: OrgDataGroup) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    // Any change invalidates the numbers on screen. Leaving a stale preview
    // up is how someone confirms a wipe against a count for a different
    // selection.
    setPreview(null);
  }

  function selectAll() {
    setSelected(new Set(ORG_DATA_GROUPS.map((g) => g.id)));
    setPreview(null);
  }

  function clearSelection() {
    setSelected(new Set());
    setPreview(null);
  }

  function runPreview() {
    startChecking(async () => {
      const result = await previewOrgDataWipeAction({ orgId, groups });
      if (!result.ok) {
        toast.error("Couldn't check what will be removed", {
          description: result.error,
        });
        setPreview(null);
        return;
      }
      setPreview(result.data);
    });
  }

  const counts = preview ? Object.entries(preview.counts) : [];
  const nothingToDelete = preview !== null && preview.total_rows === 0;

  return (
    <Card className="border-destructive/40">
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <Eraser className="h-4 w-4 text-destructive" />
          Clear tenant data
        </CardTitle>
        <p className="text-xs text-muted-foreground">
          Removes the selected records for{" "}
          <span className="font-medium text-foreground">{orgName}</span> and
          nothing else. The organisation, its branches, staff logins, roles and
          subscription are never touched, and no other tenant is affected.
        </p>
      </CardHeader>

      <CardContent className="space-y-4">
        {/* Modules */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <p className="text-xs font-medium">What to clear</p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={selectAll}
                className="py-2 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:py-0"
              >
                Everything
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="py-2 text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline sm:py-0"
              >
                None
              </button>
            </div>
          </div>

          <div className="grid gap-2 sm:grid-cols-2">
            {ORG_DATA_GROUPS.map((g) => {
              const on = selected.has(g.id);
              // Pulled in by the catalogue cascade rather than chosen. Shown
              // as implied so the operator can see why it's going.
              const implied =
                !on && preview?.effective_groups.includes(g.id) === true;
              return (
                <label
                  key={g.id}
                  className={cn(
                    "flex cursor-pointer items-start gap-2 rounded-md border p-3 transition-colors",
                    on
                      ? "border-destructive/50 bg-destructive/5"
                      : implied
                        ? "border-warning/30 bg-warning-subtle"
                        : "border-border hover:border-primary/40"
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 shrink-0"
                    checked={on}
                    onChange={() => toggle(g.id)}
                  />
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5 text-sm font-medium">
                      {g.label}
                      {implied && (
                        <Badge
                          variant="outline"
                          className="border-transparent text-[10px] bg-warning-subtle text-warning"
                        >
                          also cleared
                        </Badge>
                      )}
                    </span>
                    <span className="block text-xs text-muted-foreground">
                      {g.detail}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={runPreview}
            disabled={groups.length === 0 || checking}
          >
            {checking ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RefreshCw className="mr-2 h-4 w-4" />
            )}
            {checking ? "Counting…" : "Check what will be removed"}
          </Button>
          <Button
            variant="destructive"
            size="sm"
            // Deliberately gated on a fresh preview: the confirm dialog quotes
            // a row count, and it must be a number this selection produced.
            disabled={!preview || nothingToDelete}
            onClick={() => setConfirmOpen(true)}
          >
            <Eraser className="mr-2 h-4 w-4" />
            Clear data
          </Button>
        </div>

        {/* Preview */}
        {preview && (
          <div className="space-y-2 rounded-md border bg-muted/30 p-3">
            {preview.added_groups.length > 0 && (
              <p className="flex items-start gap-2 rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  Clearing products also clears{" "}
                  <span className="font-medium">
                    {preview.added_groups
                      .map(
                        (id) =>
                          ORG_DATA_GROUPS.find((g) => g.id === id)?.label ?? id
                      )
                      .join(" and ")}
                  </span>
                  . Deleting a product removes its order lines and stock rows
                  with it, so keeping those would leave orders with no items on
                  them.
                </span>
              </p>
            )}

            {nothingToDelete ? (
              <p className="py-2 text-center text-xs text-muted-foreground">
                Nothing to remove. This organisation holds no data in the
                selected modules.
              </p>
            ) : (
              <>
                <p className="text-xs font-medium">
                  {preview.total_rows.toLocaleString()} rows across{" "}
                  {counts.length} table{counts.length === 1 ? "" : "s"}
                </p>
                <div className="max-h-56 overflow-auto rounded border bg-background">
                  <table className="w-full text-xs">
                    <tbody className="divide-y">
                      {counts
                        .sort((a, b) => b[1] - a[1])
                        .map(([table, count]) => (
                          <tr key={table}>
                            <td className="break-all px-3 py-1.5 font-mono text-[11px]">
                              {table}
                            </td>
                            <td className="px-3 py-1.5 text-right tabular-nums">
                              {count.toLocaleString()}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </CardContent>

      <DestructiveConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Clear data for ${orgName}`}
        description={
          <>
            This permanently removes{" "}
            <span className="font-semibold">
              {preview?.total_rows.toLocaleString() ?? 0} rows
            </span>{" "}
            from{" "}
            {preview?.effective_groups
              .map((id) => ORG_DATA_GROUPS.find((g) => g.id === id)?.label ?? id)
              .join(", ")}
            . It cannot be undone. The organisation, its branches, staff logins
            and subscription remain.
          </>
        }
        confirmationText={orgName}
        confirmationLabel="Type the organisation name to confirm"
        confirmLabel="Clear data"
        successTitle="Tenant data cleared"
        errorTitle="Couldn't clear the data"
        onConfirm={async ({ reason }) => {
          const result = await wipeOrgDataAction({
            orgId,
            groups,
            confirmName: orgName,
            reason,
          });
          if (!result.ok) return { ok: false, error: result.error };
          setPreview(null);
          setSelected(new Set());
          router.refresh();
          return {
            ok: true,
            message:
              result.message ??
              `Cleared ${result.data.total_rows.toLocaleString()} rows.`,
          };
        }}
      />
    </Card>
  );
}
