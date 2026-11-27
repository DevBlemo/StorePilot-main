"use client";

import { useState } from "react";
import {
  Share2,
  Copy,
  CheckCheck,
  MessageCircle,
  Mail,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/lib/toast";
import type { Invoice } from "@/types/database";

interface InvoiceShareMenuProps {
  invoice: Invoice;
}

/**
 * Share dropdown — WhatsApp / Email / Copy link.
 *
 * The "link" is the in-app URL to the invoice detail page; recipients still
 * need an account in the org to open it. A future iteration could add
 * truly-public read-only links via a signed token.
 */
export function InvoiceShareMenu({ invoice }: InvoiceShareMenuProps) {
  const [copied, setCopied] = useState(false);

  function buildLink() {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/invoices/${invoice.id}`;
  }

  function buildSummary() {
    const balance = invoice.balance_amount ?? 0;
    return [
      `Invoice ${invoice.invoice_number}`,
      `Total: ${invoice.currency === "GHS" ? "GH₵" : invoice.currency} ${invoice.total_amount.toFixed(2)}`,
      balance > 0
        ? `Balance: ${invoice.currency === "GHS" ? "GH₵" : invoice.currency} ${balance.toFixed(2)}`
        : "Status: Paid in full",
      invoice.due_date
        ? `Due: ${new Date(invoice.due_date).toLocaleDateString("en-GH")}`
        : "",
      buildLink(),
    ]
      .filter(Boolean)
      .join("\n");
  }

  function shareWhatsApp() {
    const text = encodeURIComponent(buildSummary());
    // Pre-fill the message; if the customer has a phone, deep-link directly.
    const phone = (invoice.customer_phone ?? "").replace(/[^\d+]/g, "");
    const url = phone
      ? `https://wa.me/${phone}?text=${text}`
      : `https://wa.me/?text=${text}`;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  function shareEmail() {
    const subject = encodeURIComponent(`Invoice ${invoice.invoice_number}`);
    const body = encodeURIComponent(buildSummary());
    const to = invoice.customer_email ?? "";
    window.location.href = `mailto:${to}?subject=${subject}&body=${body}`;
  }

  async function copyLink() {
    try {
      await navigator.clipboard.writeText(buildLink());
      toast.success("Link copied");
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Permission denied — fall back to a prompt.
      window.prompt("Copy this link", buildLink());
    }
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm">
          <Share2 className="mr-2 h-4 w-4" />
          Share
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuItem onSelect={shareWhatsApp}>
          <MessageCircle className="mr-2 h-4 w-4 text-success" />
          WhatsApp
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={shareEmail}>
          <Mail className="mr-2 h-4 w-4 text-info" />
          Email
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={copyLink}>
          {copied ? (
            <>
              <CheckCheck className="mr-2 h-4 w-4 text-success" />
              Copied!
            </>
          ) : (
            <>
              <Copy className="mr-2 h-4 w-4" />
              Copy link
            </>
          )}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
