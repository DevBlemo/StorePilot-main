"use client";

import { useState, useTransition } from "react";
import { Check, Loader2, MailOpen, Reply, Ban } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  setContactStatusAction,
  type ContactStatus,
} from "@/lib/admin/contact-actions";
import { toast } from "@/lib/toast";

/**
 * Triage controls for one enquiry.
 *
 * The four buttons are the states a message actually passes through, in
 * order, so the next step is always the obvious one rather than a dropdown to
 * be reasoned about. The current state is disabled rather than hidden — a
 * moving set of buttons is harder to use than a static one.
 */
const STEPS: { status: ContactStatus; label: string; icon: typeof Check }[] = [
  { status: "read", label: "Mark read", icon: MailOpen },
  { status: "responded", label: "Responded", icon: Reply },
  { status: "resolved", label: "Resolve", icon: Check },
  { status: "spam", label: "Spam", icon: Ban },
];

const SUCCESS_TITLE: Record<ContactStatus, string> = {
  new: "Enquiry marked new",
  read: "Enquiry marked read",
  responded: "Enquiry marked responded",
  resolved: "Enquiry resolved",
  spam: "Enquiry marked as spam",
};

export function ContactRowActions({
  id,
  status,
  notes,
}: {
  id: string;
  status: string;
  notes: string | null;
}) {
  const [pending, startTransition] = useTransition();
  const [draft, setDraft] = useState(notes ?? "");

  const move = (next: ContactStatus) => {
    startTransition(async () => {
      const result = await setContactStatusAction({
        id,
        status: next,
        notes: draft.trim() || undefined,
      });
      if (!result.ok) {
        toast.error("Couldn't update the enquiry", {
          description: result.error,
        });
        return;
      }
      toast.success(SUCCESS_TITLE[next]);
    });
  };

  return (
    <div className="space-y-3">
      <Textarea
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        placeholder="Internal note — what was said, who is handling it. Saved with the next status change."
        rows={2}
        className="text-sm"
      />

      <div className="flex flex-wrap gap-2">
        {STEPS.map(({ status: s, label, icon: Icon }) => (
          <Button
            key={s}
            type="button"
            size="sm"
            variant={s === "spam" ? "outline" : "secondary"}
            disabled={pending || status === s}
            onClick={() => move(s)}
          >
            {pending ? (
              <Loader2 className="mr-1 h-3.5 w-3.5 animate-spin" />
            ) : (
              <Icon className="mr-1 h-3.5 w-3.5" />
            )}
            {status === s ? `${label} ✓` : label}
          </Button>
        ))}
      </div>
    </div>
  );
}
