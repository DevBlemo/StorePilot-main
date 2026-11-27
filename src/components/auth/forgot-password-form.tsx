"use client";

import { useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  requestPasswordResetOtp,
  type AuthActionResult,
} from "@/lib/auth/password-reset";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      Send code
    </Button>
  );
}

export function ForgotPasswordForm() {
  const router = useRouter();
  const [state, formAction] = useActionState<AuthActionResult | null, FormData>(
    requestPasswordResetOtp,
    null
  );

  // On success, hop forward to the verify step. The server already set
  // the cookie that authenticates the next page.
  useEffect(() => {
    if (state?.ok) router.push("/forgot-password/verify");
  }, [state, router]);

  return (
    <form action={formAction} className="space-y-4">
      {state && !state.ok && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          placeholder="you@business.com"
          required
          autoComplete="email"
        />
      </div>

      <SubmitButton />
    </form>
  );
}
