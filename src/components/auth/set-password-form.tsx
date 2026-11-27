"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { AlertCircle, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { PasswordInput } from "@/components/ui/password-input";
import {
  setOwnPasswordAction,
  type SetPasswordResult,
} from "@/lib/profile/set-password-action";

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      Save and continue
    </Button>
  );
}

export function SetPasswordForm() {
  const [state, formAction] = useActionState<SetPasswordResult | null, FormData>(
    setOwnPasswordAction,
    null
  );

  return (
    <form action={formAction} className="space-y-4">
      {state && !state.ok && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="newPassword">New password</Label>
        <PasswordInput
          id="newPassword"
          name="newPassword"
          placeholder="Min. 8 characters"
          required
          autoComplete="new-password"
          minLength={8}
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="confirmPassword">Confirm password</Label>
        <PasswordInput
          id="confirmPassword"
          name="confirmPassword"
          placeholder="Re-enter password"
          required
          autoComplete="new-password"
          minLength={8}
        />
      </div>

      <SubmitButton />
    </form>
  );
}
