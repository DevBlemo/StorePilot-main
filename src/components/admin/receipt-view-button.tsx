"use client";

import { useTransition } from "react";
import { FileText, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { adminExpenseReceiptUrlAction } from "@/lib/admin/expense-actions";
import { toast } from "@/lib/toast";

/**
 * Opens a tenant's expense receipt in a new tab.
 *
 * The URL is minted on demand rather than rendered into the page: receipts
 * live in a private bucket, every signed URL is short-lived and audited, and
 * pre-signing every row would both leak URLs for receipts nobody opened and
 * cost one storage call per row.
 */
export function ReceiptViewButton({
  expenseId,
  reference,
}: {
  expenseId: string;
  reference: string;
}) {
  const [pending, startTransition] = useTransition();

  function open() {
    startTransition(async () => {
      const result = await adminExpenseReceiptUrlAction(expenseId);
      if (!result.ok) {
        toast.error("Couldn't open the receipt", { description: result.error });
        return;
      }
      window.open(result.url, "_blank", "noopener,noreferrer");
    });
  }

  return (
    <Button
      variant="ghost"
      size="icon"
      className="h-9 w-9 sm:h-7 sm:w-7"
      onClick={open}
      disabled={pending}
      title={`View receipt for ${reference}`}
    >
      {pending ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <FileText className="h-4 w-4" />
      )}
      <span className="sr-only">View receipt for {reference}</span>
    </Button>
  );
}
