"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  AlertCircle,
  Copy,
  Download,
  KeyRound,
  Loader2,
  ShieldCheck,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { verifyAdminEnrolmentAction } from "@/app/(admin-auth)/ops-66qt1zcntlbizv/setup-mfa/actions";
import { toast } from "@/lib/toast";
import { adminPath } from "@/lib/admin/paths";

type Step = "scan" | "save-codes";

interface Props {
  factorId: string;
  qrCodeDataUrl: string;
  secret: string;
}

export function AdminSetupMfaClient({ factorId, qrCodeDataUrl, secret }: Props) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("scan");
  const [code, setCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const [acknowledged, setAcknowledged] = useState(false);

  const onVerify = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    startTransition(async () => {
      const result = await verifyAdminEnrolmentAction(factorId, code);
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRecoveryCodes(result.recoveryCodes);
      setStep("save-codes");
    });
  };

  if (step === "scan") {
    return (
      <Card>
        <CardHeader>
          <CardTitle>Set up your authenticator</CardTitle>
          <p className="text-sm text-muted-foreground">
            Scan the QR with Google Authenticator, 1Password, Authy, or any
            TOTP app. Then enter the 6-digit code it shows.
          </p>
        </CardHeader>
        <CardContent className="space-y-5">
          <div className="flex justify-center rounded-lg border border-border bg-white p-4">
            {/*
              Plain <img> — Supabase returns the QR as an inline SVG data
              URL, which next/image can't handle. The file is tiny (~5KB)
              and rendered once during enrolment; lighthouse won't care.
            */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={qrCodeDataUrl}
              alt="MFA setup QR code"
              width={200}
              height={200}
            />
          </div>

          <details className="rounded-md border border-border bg-muted/30 p-3 text-xs">
            <summary className="cursor-pointer font-medium">
              Can&apos;t scan? Enter the key manually
            </summary>
            <div className="mt-2 flex items-center gap-2">
              <code className="flex-1 break-all rounded bg-background px-2 py-1 font-mono text-[11px]">
                {secret}
              </code>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => navigator.clipboard.writeText(secret)}
              >
                <Copy className="h-3 w-3" />
              </Button>
            </div>
          </details>

          <form onSubmit={onVerify} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="code">Code from your authenticator</Label>
              <Input
                id="code"
                inputMode="numeric"
                pattern="[0-9]*"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="123 456"
                value={code}
                onChange={(e) =>
                  setCode(e.target.value.replace(/\D/g, "").slice(0, 6))
                }
                autoFocus
                className="text-center text-lg tracking-widest"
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
              disabled={pending || code.length !== 6}
            >
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Verify and continue
            </Button>
          </form>
        </CardContent>
      </Card>
    );
  }

  // step === "save-codes"
  return (
    <Card>
      <CardHeader>
        <div className="flex items-center gap-2 text-warning">
          <ShieldCheck className="h-5 w-5" />
          <CardTitle>Save your recovery codes</CardTitle>
        </div>
        <p className="text-sm text-muted-foreground">
          These are one-time codes you can use to sign in if you lose your
          authenticator. <strong>Store them somewhere safe right now</strong>.
          They will not be shown again.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid grid-cols-1 gap-2 rounded-lg border border-warning/30 bg-warning-subtle p-4 font-mono text-sm sm:grid-cols-2">
          {recoveryCodes.map((c, i) => (
            <div key={c} className="flex items-center gap-2">
              <span className="w-5 text-right text-xs text-muted-foreground tabular-nums">
                {i + 1}.
              </span>
              <span>{c}</span>
            </div>
          ))}
        </div>

        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() =>
              navigator.clipboard.writeText(recoveryCodes.join("\n")).then(
                () => toast.success("Recovery codes copied"),
                () =>
                  toast.error("Couldn't copy the recovery codes", {
                    description: "Use Download instead, or copy them by hand.",
                  })
              )
            }
            className="flex-1"
          >
            <Copy className="mr-2 h-3 w-3" />
            Copy
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              const blob = new Blob(
                [
                  "StorePilot Admin recovery codes\n",
                  "Keep these somewhere safe. Each works once.\n\n",
                  ...recoveryCodes.map((c, i) => `${i + 1}. ${c}\n`),
                ],
                { type: "text/plain" }
              );
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "storepilot-admin-recovery-codes.txt";
              a.click();
              URL.revokeObjectURL(url);
            }}
            className="flex-1"
          >
            <Download className="mr-2 h-3 w-3" />
            Download
          </Button>
        </div>

        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={acknowledged}
            onChange={(e) => setAcknowledged(e.target.checked)}
          />
          <span>
            I&apos;ve saved these codes somewhere I can find them later.
          </span>
        </label>

        <Button
          type="button"
          className="w-full"
          disabled={!acknowledged}
          onClick={() => router.replace(adminPath())}
        >
          <KeyRound className="mr-2 h-4 w-4" />
          Continue to admin
        </Button>
      </CardContent>
    </Card>
  );
}

