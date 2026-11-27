"use client";

import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  FileText,
  MessageCircle,
  Printer,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { loadReceiptLogo, receiptLogoUrl, type ReceiptLogo } from "@/lib/receipts/logo";
import { printReceipt } from "@/lib/receipts/print";
import { receiptPdfFilename } from "@/lib/receipts/pdf";
import { toast } from "@/lib/toast";
import { useAuthStore } from "@/stores/auth-store";
import {
  canShareFiles,
  downloadReceiptPdf,
  openWhatsAppChat,
  shareReceiptPdf,
} from "@/lib/receipts/deliver";
import {
  buildReceiptText,
  defaultDialCode,
  formatPhoneForDisplay,
  normalisePhone,
  type ReceiptPayload,
} from "@/lib/receipts/share";

/**
 * Send this receipt to the customer on WhatsApp, as a PDF.
 * ─────────────────────────────────────────────────────────────────────────────
 * One component behind both entry points — the till the moment a sale
 * completes, and any past order on the Sales records — so a receipt is the
 * same thing however it is sent.
 *
 * The customer gets the PDF file itself, never a link, and no paid WhatsApp
 * API is involved (see `src/lib/receipts/deliver.ts`):
 *
 *   Share sheet available (phones, tablets, most desktops): the PDF goes to
 *   the share sheet and the cashier picks WhatsApp and the chat.
 *
 *   No share sheet (Chrome on a Mac): the PDF downloads, the dialog shows
 *   how to attach it, then opens the customer's chat.
 *
 * Everything is built in the browser, so it all works while the sale is still
 * syncing or the connection is down.
 */

export function SendReceiptDialog({
  open,
  onOpenChange,
  payload,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  payload: ReceiptPayload;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {/* Remounted per sale so a fresh receipt never opens showing the last
            one's step or a previous customer's number. */}
        {open && <SendReceiptForm key={payload.ref} payload={payload} />}
      </DialogContent>
    </Dialog>
  );
}

function SendReceiptForm({ payload }: { payload: ReceiptPayload }) {
  const dialCode = defaultDialCode(payload.currency);
  const [phone, setPhone] = useState(payload.customerPhone ?? "");
  // Only for the phone number's format — it sits under the input it's about.
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  // Browsers with no share sheet (Chrome on a Mac) can't hand the file to
  // WhatsApp, so the cashier attaches it. The dialog is client-only (it
  // mounts on open), so reading navigator here is safe.
  const [shareable] = useState(() => canShareFiles());
  // Set once the PDF is saved on such a browser: the steps come BEFORE
  // WhatsApp opens, so the cashier knows the file still has to go in.
  const [attachStep, setAttachStep] = useState(false);

  // The shop's logo goes on every receipt. Loaded as the dialog opens rather
  // than on tap: the share sheet must open straight from the click, and a
  // fetch in between can cost the browser's permission to show it.
  const logoUrl = useAuthStore((s) => receiptLogoUrl(s.organisation?.settings));
  const [logo, setLogo] = useState<ReceiptLogo | null>(null);
  useEffect(() => {
    let live = true;
    void loadReceiptLogo(logoUrl).then((l) => live && setLogo(l));
    return () => {
      live = false;
    };
  }, [logoUrl]);

  const resolvedPhone = normalisePhone(phone, dialCode);
  const filename = receiptPdfFilename(payload);

  async function handleSendWhatsApp() {
    setError("");
    if (phone.trim() && !resolvedPhone) {
      setError(
        dialCode
          ? "That doesn't look like a complete phone number."
          : "Enter the number in full international format, e.g. +233 24 412 3456."
      );
      return;
    }

    if (shareable) {
      const outcome = await shareReceiptPdf(payload, logo);
      if (outcome.kind === "shared") {
        toast.success("Receipt PDF shared");
        return;
      }
      // Backing out of the sheet is a decision, not a failure.
      if (outcome.kind === "cancelled") return;
      // "unsupported" falls through to saving the PDF for attaching.
    }

    downloadReceiptPdf(payload, logo);
    setAttachStep(true);
  }

  async function handleCopy() {
    const text = buildReceiptText(payload);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      window.prompt("Copy the receipt", text);
    }
  }

  if (attachStep) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Receipt PDF saved</DialogTitle>
          <DialogDescription>
            This browser can&apos;t put the file into WhatsApp by itself, so
            attach it in the chat.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="flex items-center gap-3 rounded-md border bg-muted/40 px-3 py-2.5">
            <FileText className="h-5 w-5 shrink-0 text-destructive" />
            <div className="min-w-0">
              <p className="truncate text-sm font-medium">{filename}</p>
              <p className="text-xs text-muted-foreground">Saved to your Downloads</p>
            </div>
          </div>

          <ol className="list-decimal space-y-1.5 pl-5 text-sm text-muted-foreground">
            <li>
              Click <span className="font-medium text-foreground">Open WhatsApp chat</span>
              {resolvedPhone ? ` (${formatPhoneForDisplay(resolvedPhone)})` : ""}. If
              WhatsApp shows a page first, choose{" "}
              <span className="font-medium text-foreground">Open app</span>.
            </li>
            <li>
              In the chat, click <span className="font-medium text-foreground">+</span>{" "}
              then <span className="font-medium text-foreground">Document</span>.
            </li>
            <li>
              Choose <span className="font-medium text-foreground">{filename}</span>{" "}
              from Downloads. You can also drag it from Downloads into the chat.
            </li>
            <li>Press send. The customer gets the PDF document.</li>
          </ol>

          <Button className="w-full" onClick={() => openWhatsAppChat(payload, resolvedPhone)}>
            <MessageCircle className="mr-2 h-4 w-4" />
            Open WhatsApp chat
          </Button>

          <div className="grid grid-cols-2 gap-2">
            <Button variant="ghost" onClick={() => setAttachStep(false)}>
              <ArrowLeft className="mr-2 h-4 w-4" />
              Back
            </Button>
            <Button variant="outline" onClick={() => downloadReceiptPdf(payload, logo)}>
              <Download className="mr-2 h-4 w-4" />
              Save PDF again
            </Button>
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Send receipt</DialogTitle>
        <DialogDescription>
          {payload.ref} · {payload.currency} {payload.total.toFixed(2)}
        </DialogDescription>
      </DialogHeader>

      <div className="space-y-4">
        <div className="space-y-1.5">
          <Label htmlFor="receiptPhone">WhatsApp number</Label>
          <Input
            id="receiptPhone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder={dialCode ? "024 412 3456" : "+233 24 412 3456"}
            value={phone}
            onChange={(e) => {
              setPhone(e.target.value);
              setError("");
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") void handleSendWhatsApp();
            }}
          />
          {/* The resolved number is shown rather than assumed: the country
              code is inferred from the shop's currency, and a wrong guess
              has to be visible before the message goes anywhere. */}
          {error ? (
            <p className="text-xs text-destructive">{error}</p>
          ) : resolvedPhone ? (
            <p className="text-xs text-muted-foreground">
              Sending to {formatPhoneForDisplay(resolvedPhone)}
            </p>
          ) : (
            <p className="text-xs text-muted-foreground">
              The customer gets the receipt as a PDF file. Leave blank to pick
              the chat in WhatsApp.
            </p>
          )}
          {!shareable && (
            <p className="text-xs text-muted-foreground">
              On this browser you attach the PDF in WhatsApp yourself. On a
              phone, tablet or Safari it&apos;s attached for you.
            </p>
          )}
        </div>

        <Button className="w-full" onClick={handleSendWhatsApp}>
          <MessageCircle className="mr-2 h-4 w-4" />
          Send PDF on WhatsApp
        </Button>

        {/* Download builds the PDF locally, so it works with the connection
            down. */}
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" onClick={() => downloadReceiptPdf(payload, logo)}>
            <Download className="mr-2 h-4 w-4" />
            PDF
          </Button>
          <Button variant="outline" onClick={() => printReceipt(payload, logo)}>
            <Printer className="mr-2 h-4 w-4" />
            Print
          </Button>
          <Button variant="outline" onClick={handleCopy}>
            {copied ? (
              <Check className="mr-2 h-4 w-4 text-success" />
            ) : (
              <Copy className="mr-2 h-4 w-4" />
            )}
            {copied ? "Copied" : "Copy"}
          </Button>
        </div>
      </div>
    </>
  );
}
