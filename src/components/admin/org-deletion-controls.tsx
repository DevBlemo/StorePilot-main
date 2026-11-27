"use client";

import { useState, useTransition } from "react";
import { AlertTriangle, RotateCcw, Trash2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import {
  DeletionPreviewBlock,
  type PreviewState,
} from "@/components/admin/deletion-preview-block";
import {
  adminSoftDeleteOrgAction,
  adminRestoreOrgAction,
  adminHardDeleteOrgAction,
  previewOrgDeletionAction,
} from "@/lib/admin/actions";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { adminPath } from "@/lib/admin/paths";

const GRACE_DAYS = 30;

interface Props {
  orgId: string;
  orgName: string;
  deletedAt: string | null;
}

export function OrgDeletionControls({ orgId, orgName, deletedAt }: Props) {
  const router = useRouter();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [hardConfirmOpen, setHardConfirmOpen] = useState(false);
  const [hardPreview, setHardPreview] = useState<PreviewState>({ status: "idle" });
  const [pending, startTransition] = useTransition();

  const handleHardOpenChange = (next: boolean) => {
    setHardConfirmOpen(next);
    if (next && hardPreview.status === "idle") {
      setHardPreview({ status: "loading" });
      previewOrgDeletionAction(orgId).then((res) => {
        if (res.ok && res.data) {
          setHardPreview({ status: "loaded", data: res.data });
        } else if (res.ok) {
          setHardPreview({ status: "error", error: "Empty preview result" });
        } else {
          setHardPreview({ status: "error", error: res.error });
        }
      });
    }
    if (!next) {
      setHardPreview({ status: "idle" });
    }
  };

  // Anchor "now" at mount-time so the daysLeft countdown doesn't shift
  // during re-renders (React purity rule — Date.now() can't be called
  // mid-render). Slight staleness is fine for a 30-day countdown.
  const [nowAtMount] = useState(() => Date.now());

  if (deletedAt) {
    const deletedDate = new Date(deletedAt);
    const purgeDate = new Date(
      deletedDate.getTime() + GRACE_DAYS * 24 * 60 * 60 * 1000
    );
    const daysLeft = Math.max(
      0,
      Math.ceil((purgeDate.getTime() - nowAtMount) / (24 * 60 * 60 * 1000))
    );

    const restore = () => {
      startTransition(async () => {
        const res = await adminRestoreOrgAction(orgId, null);
        if (!res.ok) {
          toast.error("Couldn't restore the organisation", {
            description: res.error,
          });
          return;
        }
        toast.success("Organisation restored", { description: res.message });
      });
    };

    return (
      <Card className="border-destructive/40 bg-destructive/5">
        <CardHeader>
          <div className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-5 w-5" />
            <CardTitle className="text-base">Organisation is soft-deleted</CardTitle>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          <div>
            Deleted on{" "}
            <span className="font-medium">
              {deletedDate.toLocaleString()}
            </span>
            . Will be{" "}
            <span className="font-medium text-destructive">
              permanently purged
            </span>{" "}
            on{" "}
            <span className="font-medium">{purgeDate.toLocaleDateString()}</span>{" "}
            <Badge variant="outline" className="ml-1 text-xs">
              {daysLeft} day{daysLeft === 1 ? "" : "s"} left
            </Badge>
          </div>
          <p className="text-muted-foreground">
            Subscription is paused, profiles are deactivated. Restoring here
            re-enables the org row only. Re-activate profiles + resume the
            subscription separately.
          </p>
          <Button
            type="button"
            variant="outline"
            onClick={restore}
            disabled={pending}
          >
            {pending ? (
              <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            ) : (
              <RotateCcw className="mr-2 h-4 w-4" />
            )}
            Restore organisation
          </Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <>
      <Card className="border-destructive/40">
        <CardHeader>
          <CardTitle className="text-base">Danger zone</CardTitle>
          <p className="text-xs text-muted-foreground">
            Soft-deleting an organisation pauses billing, deactivates every
            staff profile, and hides the tenant data from its users. The org
            is recoverable for {GRACE_DAYS} days, then hard-deleted with all
            its data.
          </p>
        </CardHeader>
        <CardContent className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="destructive"
              onClick={() => setConfirmOpen(true)}
            >
              <Trash2 className="mr-2 h-4 w-4" />
              Soft-delete organisation
            </Button>
            <Button
              type="button"
              variant="outline"
              className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
              onClick={() => handleHardOpenChange(true)}
            >
              Hard delete now
            </Button>
          </div>
          <p className="text-[11px] text-muted-foreground">
            Hard delete skips the {GRACE_DAYS}-day grace window. Use only for
            dev cleanup, GDPR erasure requests, or stuck signups.
          </p>
        </CardContent>
      </Card>

      <DestructiveConfirmDialog
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title={`Delete "${orgName}"?`}
        description={
          <>
            <p>
              This pauses billing, deactivates every staff profile, and
              removes the tenant from view for its users immediately.
            </p>
            <p>
              All data stays intact for {GRACE_DAYS} days so you can restore
              if needed. After that the entire tenant (branches, products,
              orders, customers, everything) is hard-deleted and cannot be
              recovered.
            </p>
          </>
        }
        confirmationText={orgName}
        confirmationLabel="Type the organisation name to confirm"
        confirmLabel="Soft-delete organisation"
        successTitle="Organisation soft-deleted"
        errorTitle="Couldn't delete the organisation"
        onConfirm={async ({ typedConfirmation, reason }) =>
          adminSoftDeleteOrgAction(orgId, reason, typedConfirmation)
        }
      />

      <DestructiveConfirmDialog
        open={hardConfirmOpen}
        onOpenChange={handleHardOpenChange}
        title={`Hard delete "${orgName}" (irreversible)`}
        description={
          <>
            <p className="font-medium text-destructive">
              This cannot be undone. There is no grace period and no restore.
            </p>
            <p>
              Every tenant-scoped row is removed by FK cascade: branches,
              products, customers, orders, payments, invoices, shifts,
              inventory, audit logs, subscriptions, the lot. The auth user
              rows for every staff member are also deleted so their emails
              can be reused. Platform admins among the staff are preserved.
            </p>

            <DeletionPreviewBlock preview={hardPreview} />

            <p>
              If you might want this tenant back, use{" "}
              <strong>Soft-delete</strong> instead.
            </p>
          </>
        }
        confirmationText={orgName}
        confirmationLabel="Type the organisation name to confirm hard delete"
        confirmLabel="Hard delete forever"
        successTitle="Organisation permanently deleted"
        errorTitle="Couldn't delete the organisation"
        onConfirm={async ({ typedConfirmation, reason }) => {
          const res = await adminHardDeleteOrgAction(
            orgId,
            reason,
            typedConfirmation
          );
          if (res.ok) {
            // The org is gone — bounce back to the list, where it will no
            // longer appear at all.
            router.push(adminPath("/organisations"));
          }
          return res;
        }}
      />
    </>
  );
}
