"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  verifyTotpAction,
  consumeRecoveryCodeAction,
} from "@/app/(admin-auth)/ops-66qt1zcntlbizv/verify-mfa/actions";
import { adminPath } from "@/lib/admin/paths";

interface Props {
  factorId: string;
  recoveryCodesLeft: number;
}

type Mode = "totp" | "recovery";

export function AdminVerifyMfaClient({ factorId, recoveryCodesLeft }: Props) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("totp");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result =
        mode === "totp"
          ? await verifyTotpAction(factorId, code)
          : await consumeRecoveryCodeAction(code);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      router.replace(adminPath());
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <div className="space-y-1.5">
        <Label htmlFor="code">
          {mode === "totp" ? "6-digit code" : "Recovery code"}
        </Label>
        <Input
          id="code"
          inputMode={mode === "totp" ? "numeric" : "text"}
          pattern={mode === "totp" ? "[0-9]*" : undefined}
          autoComplete={mode === "totp" ? "one-time-code" : "off"}
          maxLength={mode === "totp" ? 6 : 16}
          placeholder={mode === "totp" ? "123 456" : "XXXX-XXXX-XXXX"}
          value={code}
          onChange={(e) => {
            const v =
              mode === "totp"
                ? e.target.value.replace(/\D/g, "").slice(0, 6)
                : e.target.value.toUpperCase();
            setCode(v);
          }}
          autoFocus
          className={
            mode === "totp"
              ? "text-center text-lg tracking-widest"
              : "text-center font-mono tracking-wide"
          }
        />
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <Button
        type="submit"
        className="w-full"
        disabled={
          pending ||
          code.length === 0 ||
          (mode === "totp" && code.length !== 6)
        }
      >
        {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        <KeyRound className="mr-2 h-4 w-4" />
        Verify
      </Button>

      <div className="border-t border-border pt-3 text-center text-xs">
        {mode === "totp" ? (
          <>
            <button
              type="button"
              onClick={() => {
                setMode("recovery");
                setCode("");
                setError(null);
              }}
              className="text-muted-foreground hover:text-foreground hover:underline"
            >
              Lost your authenticator? Use a recovery code
            </button>
            {recoveryCodesLeft <= 3 && recoveryCodesLeft > 0 && (
              <p className="mt-1 text-warning">
                You have {recoveryCodesLeft} recovery code
                {recoveryCodesLeft === 1 ? "" : "s"} left. Re-enrol soon.
              </p>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={() => {
              setMode("totp");
              setCode("");
              setError(null);
            }}
            className="text-muted-foreground hover:text-foreground hover:underline"
          >
            Back to authenticator code
          </button>
        )}
      </div>
    </form>
  );
}
