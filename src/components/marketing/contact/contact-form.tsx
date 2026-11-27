"use client";

import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  submitContactRequest,
  type ContactFormResult,
} from "@/lib/contact/actions";
import { toast } from "@/lib/toast";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" size="lg" disabled={pending}>
      {pending ? (
        <>
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Sending…
        </>
      ) : (
        "Send message"
      )}
    </Button>
  );
}

export function ContactForm({
  topic,
  planCode,
  defaultMessage,
}: {
  topic: string | null;
  planCode: string | null;
  defaultMessage: string;
}) {
  const [state, formAction] = useActionState<ContactFormResult | null, FormData>(
    submitContactRequest,
    null
  );

  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success("Message sent", {
        description: "Our sales team will get back to you within one business day.",
      });
    } else {
      toast.error("Couldn't send your message", { description: state.error });
    }
  }, [state]);

  if (state?.ok) {
    return (
      <div className="rounded-md border border-primary/30 bg-primary/5 p-6 text-center">
        <CheckCircle2 className="mx-auto h-10 w-10 text-primary" />
        <h3 className="mt-3 text-lg font-semibold text-foreground">
          Thanks, we&apos;re on it.
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">
          Our sales team will get back to you within one business day at the
          email you provided.
        </p>
      </div>
    );
  }

  return (
    <form action={formAction} className="space-y-4">
      {topic ? <input type="hidden" name="topic" value={topic} /> : null}
      {planCode ? <input type="hidden" name="planCode" value={planCode} /> : null}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="name">Your name</Label>
          <Input id="name" name="name" placeholder="Ama Mensah" required />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="email">Work email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            placeholder="ama@yourbusiness.com"
            required
            autoComplete="email"
          />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="businessName">Business name</Label>
          <Input
            id="businessName"
            name="businessName"
            placeholder="Mensah & Co Retail"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="phone">Phone (optional)</Label>
          <Input
            id="phone"
            name="phone"
            type="tel"
            placeholder="+233 24 000 0000"
            autoComplete="tel"
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <Label htmlFor="message">How can we help?</Label>
        <Textarea
          id="message"
          name="message"
          rows={5}
          required
          minLength={10}
          defaultValue={defaultMessage}
          placeholder="Tell us about your business: branches, monthly transactions, what you need."
        />
      </div>

      <SubmitButton />

      <p className="text-center text-xs text-muted-foreground">
        We&apos;ll only use this to reply to your inquiry.
      </p>
    </form>
  );
}
