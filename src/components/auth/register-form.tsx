"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import { useRouter } from "next/navigation";
import { Loader2, AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { PasswordInput } from "@/components/ui/password-input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  requestSignupOtp,
  type AuthActionResult,
} from "@/lib/auth/signup-otp";

const industryOptions = [
  { value: "retail", label: "Retail Shop" },
  { value: "supermarket", label: "Supermarket / Grocery" },
  { value: "pharmacy", label: "Pharmacy / Clinic" },
  { value: "restaurant", label: "Restaurant / Cafe" },
  { value: "wholesale", label: "Wholesale / B2B" },
  { value: "custom", label: "Other" },
] as const;

/** sessionStorage key for the in-progress signup draft. */
const DRAFT_KEY = "sp_signup_draft";

/**
 * Non-sensitive fields that are safe to persist across a page refresh.
 * Passwords are deliberately excluded — they live in React state only, so
 * they survive a validation error (in-memory) but never touch storage.
 */
type Draft = {
  businessName: string;
  industry: string;
  firstName: string;
  lastName: string;
  email: string;
};

const EMPTY_DRAFT: Draft = {
  businessName: "",
  industry: "",
  firstName: "",
  lastName: "",
  email: "",
};

/**
 * Lazy state initializer — reads any saved draft from sessionStorage. Returns
 * EMPTY_DRAFT on the server (no window), so the SSR markup and the first client
 * render stay in sync. Runs once, so there's no setState-in-effect.
 */
function readStoredDraft(): Draft {
  if (typeof window === "undefined") return EMPTY_DRAFT;
  try {
    const raw = window.sessionStorage.getItem(DRAFT_KEY);
    return raw
      ? { ...EMPTY_DRAFT, ...(JSON.parse(raw) as Partial<Draft>) }
      : EMPTY_DRAFT;
  } catch {
    return EMPTY_DRAFT;
  }
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" className="w-full" disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      Create account
    </Button>
  );
}

export function RegisterForm({
  selectedPlanCode,
  selectedCycle,
}: {
  selectedPlanCode?: string | null;
  selectedCycle?: "monthly" | "yearly";
} = {}) {
  const router = useRouter();
  const [state, formAction] = useActionState<AuthActionResult | null, FormData>(
    requestSignupOtp,
    null
  );

  // Controlled fields. Making them controlled is what preserves the user's
  // input when a server-action submit returns a validation error — React 19
  // otherwise resets uncontrolled fields once the action completes.
  const [draft, setDraft] = useState<Draft>(readStoredDraft);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Persist the draft (non-sensitive fields only) as the user types, so an
  // accidental refresh doesn't lose it. Pure write-out — no setState here.
  useEffect(() => {
    try {
      sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* storage full/blocked — non-fatal */
    }
  }, [draft]);

  // On success the server has everything it needs (stored against the signup
  // OTP). Drop the local draft and advance to the verify step.
  useEffect(() => {
    if (state?.ok) {
      try {
        sessionStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      router.push("/verify-otp");
    }
  }, [state, router]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setDraft((d) => ({ ...d, [key]: value }));

  const passwordsMismatch =
    password.length > 0 &&
    confirmPassword.length > 0 &&
    password !== confirmPassword;

  const hasInput =
    Object.values(draft).some(Boolean) || password !== "" || confirmPassword !== "";

  const clearForm = () => {
    setDraft(EMPTY_DRAFT);
    setPassword("");
    setConfirmPassword("");
    try {
      sessionStorage.removeItem(DRAFT_KEY);
    } catch {
      /* ignore */
    }
  };

  return (
    <form action={formAction} className="space-y-4">
      {selectedPlanCode ? (
        <input type="hidden" name="planCode" value={selectedPlanCode} />
      ) : null}
      {selectedCycle ? (
        <input type="hidden" name="billingCycle" value={selectedCycle} />
      ) : null}

      {state && !state.ok && (
        <div className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
          <span>{state.error}</span>
        </div>
      )}

      <div className="space-y-2">
        <Label htmlFor="businessName">Business name</Label>
        <Input
          id="businessName"
          name="businessName"
          placeholder="Your Business name"
          value={draft.businessName}
          onChange={(e) => set("businessName", e.target.value)}
          required
        />
      </div>

      <div className="space-y-2">
        <Label htmlFor="industry">Industry</Label>
        {/* Hidden input ensures the value is submitted with the form,
            since Radix Select uses controlled state */}
        <input type="hidden" name="industry" value={draft.industry} />
        <Select
          value={draft.industry}
          onValueChange={(v) => set("industry", v)}
          required
        >
          <SelectTrigger id="industry">
            <SelectValue placeholder="Select your industry" />
          </SelectTrigger>
          <SelectContent>
            {industryOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-2">
          <Label htmlFor="firstName">First name</Label>
          <Input
            id="firstName"
            name="firstName"
            placeholder="Blemo"
            value={draft.firstName}
            onChange={(e) => set("firstName", e.target.value)}
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="lastName">Last name</Label>
          <Input
            id="lastName"
            name="lastName"
            placeholder="Hans"
            value={draft.lastName}
            onChange={(e) => set("lastName", e.target.value)}
            required
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="registerEmail">Email</Label>
        <Input
          id="registerEmail"
          name="email"
          type="email"
          placeholder="you@business.com"
          value={draft.email}
          onChange={(e) => set("email", e.target.value)}
          required
          autoComplete="email"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="registerPassword">Password</Label>
          <PasswordInput
            id="registerPassword"
            name="password"
            placeholder="Min. 8 characters"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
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
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            required
            autoComplete="new-password"
            minLength={8}
            aria-invalid={passwordsMismatch || undefined}
          />
          {passwordsMismatch ? (
            <p className="text-xs text-destructive">Passwords don&apos;t match.</p>
          ) : null}
        </div>
      </div>

      <SubmitButton />

      {hasInput ? (
        <button
          type="button"
          onClick={clearForm}
          className="mx-auto block text-xs text-muted-foreground hover:text-foreground hover:underline"
        >
          Clear form
        </button>
      ) : null}
    </form>
  );
}
