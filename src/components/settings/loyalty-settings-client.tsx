"use client";

import { useActionState, useEffect, useState } from "react";
import { Gift, Award, Megaphone, Loader2 } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { SubmitButton } from "@/components/settings/submit-button";
import {
  updateLoyaltySettingsAction,
  runLoyaltyCampaignAction,
  type SettingsActionResult,
  type LoyaltyCampaignTarget,
} from "@/lib/settings/actions";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";

const TIERS: { value: string; label: string; hint: string }[] = [
  { value: "regular", label: "Regular", hint: "Active returning customers" },
  { value: "vip", label: "VIP", hint: "High-value loyal customers" },
  { value: "whale", label: "Whale", hint: "Top-tier spenders" },
  { value: "new", label: "New", hint: "Customers under 30 days" },
  { value: "at_risk", label: "At Risk", hint: "No purchase in 60+ days" },
];

export function LoyaltySettingsClient() {
  const org = useAuthStore((s) => s.organisation);
  const setOrganisation = useAuthStore((s) => s.setOrganisation);

  const [state, action] = useActionState<
    SettingsActionResult | null,
    FormData
  >(updateLoyaltySettingsAction, null);

  // Existing values (with sensible defaults).
  const enabledInitial = org?.features?.enable_loyalty_program ?? false;
  const earnInitial = org?.settings?.loyalty?.earn_points_per_unit ?? 1;
  const redeemInitial =
    org?.settings?.loyalty?.redeem_value_per_point ?? 0.01;
  const minInitial = org?.settings?.loyalty?.min_redeem_points ?? 0;

  const [enabled, setEnabled] = useState(enabledInitial);
  const [earn, setEarn] = useState(earnInitial.toString());
  const [redeem, setRedeem] = useState(redeemInitial.toString());
  const [minRedeem, setMinRedeem] = useState(minInitial.toString());

  // Mirror saved values back into the auth store so other pages see them
  // without a hard refresh. Each submit yields a fresh result object, so this
  // also fires exactly one toast per save.
  useEffect(() => {
    if (!state) return;
    if (state.ok) {
      toast.success("Loyalty settings saved", {
        description: state.message,
      });
    } else {
      toast.error("Couldn't save loyalty settings", {
        description: state.error,
      });
    }
    if (state.ok && org) {
      setOrganisation({
        ...org,
        features: {
          ...org.features,
          enable_loyalty_program: enabled,
        },
        settings: {
          ...org.settings,
          loyalty: {
            earn_points_per_unit: parseFloat(earn) || 0,
            redeem_value_per_point: parseFloat(redeem) || 0,
            min_redeem_points: parseInt(minRedeem || "0", 10) || undefined,
          },
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Live "what does N pts get the customer?" preview
  const earnNum = parseFloat(earn) || 0;
  const redeemNum = parseFloat(redeem) || 0;

  return (
    <div>
      <SettingsPageHeader
        title="Loyalty Program"
        description="Reward repeat customers with points on every sale, then let them redeem points as a discount at checkout."
      />

      <form action={action} className="space-y-4">
        {/* Enable toggle */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Gift className="h-4 w-4 text-primary" />
              Program status
            </CardTitle>
            <CardDescription>
              Turn the loyalty program on to start awarding points on POS
              sales. When off, no points are earned and the redeem button is
              hidden from the till.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex items-center justify-between gap-3 rounded-md border border-input p-3">
              <div className="min-w-0">
                <p className="text-sm font-medium">Loyalty program enabled</p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Mirrors the &quot;Loyalty Program&quot; feature flag. Toggling here keeps both in sync.
                </p>
              </div>
              {enabled && <input type="hidden" name="enabled" value="on" />}
              <Switch checked={enabled} onCheckedChange={setEnabled} />
            </div>
          </CardContent>
        </Card>

        {/* Rates */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Award className="h-4 w-4 text-primary" />
              Earn &amp; redeem rates
            </CardTitle>
            <CardDescription>
              Points are integers, and the rates below decide how quickly customers
              accumulate them and what they&apos;re worth at checkout.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="earn_points_per_unit">
                  Points per GH₵ spent
                </Label>
                <Input
                  id="earn_points_per_unit"
                  name="earn_points_per_unit"
                  type="number"
                  step="0.01"
                  min="0"
                  value={earn}
                  onChange={(e) => setEarn(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  e.g. 1 awards 1 point per cedi spent
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="redeem_value_per_point">
                  Cedi value of one point
                </Label>
                <Input
                  id="redeem_value_per_point"
                  name="redeem_value_per_point"
                  type="number"
                  step="0.0001"
                  min="0"
                  value={redeem}
                  onChange={(e) => setRedeem(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  e.g. 0.01 → 1 point = GH₵ 0.01 off
                </p>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="min_redeem_points">
                  Minimum redemption
                </Label>
                <Input
                  id="min_redeem_points"
                  name="min_redeem_points"
                  type="number"
                  step="1"
                  min="0"
                  value={minRedeem}
                  onChange={(e) => setMinRedeem(e.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Points required before redeem is allowed
                </p>
              </div>
            </div>

            {/* Live worked example */}
            <div className="rounded-md border bg-muted/40 p-3 text-xs">
              <p className="font-medium text-foreground mb-1">Worked example</p>
              <p className="text-muted-foreground">
                A GH₵ 100 sale earns{" "}
                <span className="font-semibold text-foreground">
                  {Math.floor(100 * earnNum)} points
                </span>
                . Redeeming 100 points later gives the customer{" "}
                <span className="font-semibold text-foreground">
                  GH₵ {(100 * redeemNum).toFixed(2)} off
                </span>
                .
              </p>
            </div>
          </CardContent>
        </Card>

        <Separator />

        <div className="flex justify-end pb-4">
          <SubmitButton label="Save Loyalty Settings" />
        </div>
      </form>

      {/* Campaign tool — separate from the rate form so a misclicked Save
          doesn't accidentally fire a points grant. */}
      <CampaignCard />
    </div>
  );
}

function CampaignCard() {
  const [targetKind, setTargetKind] =
    useState<"all" | "tier">("all");
  const [tier, setTier] = useState("vip");
  const [points, setPoints] = useState("");
  const [reason, setReason] = useState("");
  const [pending, setPending] = useState(false);

  async function handleRun() {
    const numPoints = parseInt(points, 10);
    if (!Number.isInteger(numPoints) || numPoints === 0) {
      toast.error("Bonus points must be a non-zero whole number");
      return;
    }
    if (!reason.trim()) {
      toast.error("A reason is required");
      return;
    }
    if (
      !confirm(
        targetKind === "all"
          ? `Grant ${numPoints} bonus points to every customer in this organisation?`
          : `Grant ${numPoints} bonus points to all "${tier}" customers?`
      )
    ) {
      return;
    }

    setPending(true);
    const target: LoyaltyCampaignTarget =
      targetKind === "all" ? { kind: "all" } : { kind: "tier", tier };
    const r = await runLoyaltyCampaignAction({
      target,
      points: numPoints,
      reason: reason.trim(),
    });
    setPending(false);
    if (r.ok) {
      toast.success("Campaign complete", {
        description: `${r.message} · ${r.total_points.toLocaleString()} points awarded`,
      });
      setPoints("");
      setReason("");
    } else {
      toast.error("Couldn't run the campaign", { description: r.error });
    }
  }

  return (
    <Card className="mt-6">
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Megaphone className="h-4 w-4 text-primary" />
          Run a campaign
        </CardTitle>
        <CardDescription>
          Grant bonus points to a group of customers in one shot. Each grant is
          recorded in the loyalty ledger with your reason as the audit note.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>Target</Label>
            <Select
              value={targetKind}
              onValueChange={(v) => setTargetKind(v as "all" | "tier")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All customers</SelectItem>
                <SelectItem value="tier">Specific tier</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {targetKind === "tier" && (
            <div className="space-y-1.5">
              <Label>Tier</Label>
              <Select value={tier} onValueChange={setTier}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TIERS.map((t) => (
                    <SelectItem key={t.value} value={t.value}>
                      <div className="flex items-center gap-2">
                        <Badge variant="outline" className="text-[10px]">
                          {t.label}
                        </Badge>
                        <span className="text-xs text-muted-foreground">
                          {t.hint}
                        </span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="campaignPoints">Bonus points</Label>
            <Input
              id="campaignPoints"
              type="number"
              step="1"
              value={points}
              onChange={(e) => setPoints(e.target.value)}
              placeholder="e.g. 250"
            />
            <p className="text-xs text-muted-foreground">
              Use a negative number to deduct points
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="campaignReason">Reason / note</Label>
            <Input
              id="campaignReason"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="e.g. Festive season bonus"
            />
          </div>
        </div>

        <div className="flex justify-end">
          <Button
            type="button"
            onClick={handleRun}
            disabled={pending || !points || !reason.trim()}
          >
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            <Megaphone className="mr-2 h-4 w-4" />
            Run campaign
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
