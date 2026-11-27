"use client";

import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DestructiveConfirmDialog } from "@/components/admin/destructive-confirm-dialog";
import {
  DeletionPreviewBlock,
  type PreviewState,
} from "@/components/admin/deletion-preview-block";
import {
  adminDeleteUserAction,
  previewUserDeletionAction,
} from "@/lib/admin/actions";

interface Props {
  userId: string;
  email: string;
  displayName: string | null;
  orgName: string | null;
  isPlatformAdmin: boolean;
  /** "tenant" → user owns an org and the delete cascades the whole tenant.
   *  "orphan" → only the auth.users row is removed. */
  scope: "tenant" | "orphan";
}

export function UserRowActions({
  userId,
  email,
  displayName,
  orgName,
  isPlatformAdmin,
  scope,
}: Props) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<PreviewState>({ status: "idle" });

  if (isPlatformAdmin) {
    return (
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled
        title="Platform admins can't be deleted from here. Use the platform-admin tools."
      >
        <Trash2 className="mr-2 h-3.5 w-3.5" />
        Protected
      </Button>
    );
  }

  const handleOpenChange = (next: boolean) => {
    setOpen(next);
    // Kick off the preview fetch the moment the dialog opens. It'll race
    // the user's typing — usually finishes in well under a second.
    if (next && preview.status === "idle") {
      setPreview({ status: "loading" });
      previewUserDeletionAction(userId).then((res) => {
        if (res.ok && res.data) {
          setPreview({ status: "loaded", data: res.data });
        } else if (res.ok) {
          // Shouldn't happen — the action always returns data on ok — but
          // guards the type narrowing for the union.
          setPreview({ status: "error", error: "Empty preview result" });
        } else {
          setPreview({ status: "error", error: res.error });
        }
      });
    }
    if (!next) {
      // Reset so the next open re-fetches fresh counts.
      setPreview({ status: "idle" });
    }
  };

  return (
    <>
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="border-destructive/40 text-destructive hover:bg-destructive/10 hover:text-destructive"
        onClick={() => handleOpenChange(true)}
      >
        <Trash2 className="mr-2 h-3.5 w-3.5" />
        Delete
      </Button>

      <DestructiveConfirmDialog
        open={open}
        onOpenChange={handleOpenChange}
        title={
          scope === "tenant"
            ? `Delete ${displayName ?? email} and their entire organisation?`
            : `Delete orphan auth user ${email}?`
        }
        description={
          scope === "tenant" ? (
            <>
              <p className="font-medium text-destructive">
                This cannot be undone. There is no grace period.
              </p>
              <p>
                <strong>{displayName ?? email}</strong> owns{" "}
                <strong>{orgName ?? "an organisation"}</strong>. Deleting them
                here will cascade-remove the whole tenant: every branch,
                product, customer, order, invoice, payment, shift, every
                staff member&apos;s account, every audit log. Platform
                admins among the staff are preserved.
              </p>

              <DeletionPreviewBlock preview={preview} />

              <p>
                If you might want any of this back later, soft-delete the
                organisation from{" "}
                the <strong>Organisations</strong> page instead.
              </p>
            </>
          ) : (
            <>
              <p>
                This user has no profile or organisation, likely a signup
                that crashed mid-flow. Deleting them only removes the
                <strong> auth.users</strong> row so the email becomes
                reusable.
              </p>
              <p>No tenant data is affected.</p>
            </>
          )
        }
        confirmationText={email}
        confirmationLabel="Type the user's email to confirm"
        confirmLabel={scope === "tenant" ? "Delete user + tenant" : "Delete user"}
        successTitle={scope === "tenant" ? "User and tenant deleted" : "User deleted"}
        errorTitle="Couldn't delete the user"
        onConfirm={async ({ typedConfirmation, reason }) => {
          const res = await adminDeleteUserAction(userId, reason, typedConfirmation);
          return res.ok
            ? { ok: true, message: res.message }
            : { ok: false, error: res.error };
        }}
      />
    </>
  );
}

