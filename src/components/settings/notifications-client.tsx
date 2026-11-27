"use client";

import { useActionState, useEffect, useState } from "react";
import {
  Bell,
  Mail,
  Package,
  PackageX,
  RotateCcw,
  ShoppingCart,
  WifiOff,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Separator } from "@/components/ui/separator";
import { SettingsPageHeader } from "@/components/settings/settings-page-header";
import { StockAlertHistoryCard } from "@/components/settings/stock-alert-history-card";
import { StockRecipientsCard } from "@/components/settings/stock-recipients-card";
import { SubmitButton } from "@/components/settings/submit-button";
import { REPEAT_DAY_OPTIONS } from "@/lib/notifications/stock-alerts";
import {
  updateNotificationsAction,
  type SettingsActionResult,
} from "@/lib/settings/actions";
import { useAuthStore } from "@/stores/auth-store";
import { toast } from "@/lib/toast";
import type { NotificationPrefs } from "@/types/database";

/** Only the boolean switches — the email and the repeat window are not toggles. */
type AlertKey = Exclude<
  keyof NotificationPrefs,
  "notification_email" | "stock_alert_repeat_days"
>;

const ALERTS: { key: AlertKey; title: string; description: string; icon: LucideIcon }[] = [
  {
    key: "low_stock_alert",
    title: "Reorder Point / Low Stock",
    description:
      "Email when a product drops to or below its reorder point at any branch, so it can be restocked before it runs out.",
    icon: Package,
  },
  {
    key: "out_of_stock_alert",
    title: "Out of Stock",
    description:
      "Email the moment a product hits zero and can no longer be sold.",
    icon: PackageX,
  },
  {
    key: "daily_summary_email",
    title: "Daily Summary",
    description:
      "Yesterday's sales, top products, and closing cash, delivered each morning.",
    icon: Mail,
  },
  {
    key: "new_order_email",
    title: "New Order Notification",
    description:
      "Get an email every time a new POS sale is completed.",
    icon: ShoppingCart,
  },
  {
    key: "refund_approval_email",
    title: "Refund Approvals",
    description:
      "Alert when a refund is issued so a manager can audit it promptly.",
    icon: RotateCcw,
  },
  {
    key: "failed_sync_alert",
    title: "Sync Failures",
    description:
      "Notify when offline POS data fails to sync back to the cloud.",
    icon: WifiOff,
  },
];

export function NotificationsClient() {
  const org = useAuthStore((s) => s.organisation);
  const setOrganisation = useAuthStore((s) => s.setOrganisation);
  const [state, action] = useActionState<
    SettingsActionResult | null,
    FormData
  >(updateNotificationsAction, null);

  const existing = org?.settings?.notifications;
  const [email, setEmail] = useState(existing?.notification_email ?? "");
  const [repeatDays, setRepeatDays] = useState(
    String(existing?.stock_alert_repeat_days ?? 0)
  );
  const [alerts, setAlerts] = useState<Record<AlertKey, boolean>>({
    low_stock_alert: existing?.low_stock_alert ?? true,
    // Absent reads as on: orgs that saved preferences before out-of-stock
    // alerts existed should still be told when a shelf empties.
    out_of_stock_alert: existing?.out_of_stock_alert ?? true,
    daily_summary_email: existing?.daily_summary_email ?? false,
    new_order_email: existing?.new_order_email ?? false,
    refund_approval_email: existing?.refund_approval_email ?? true,
    failed_sync_alert: existing?.failed_sync_alert ?? true,
  });

  // Re-sync local form state to server-side notification settings when they
  // change (initial load or refetch after save). Previous-prop tracker —
  // setState during render, gated on a stable identity, so it fires once
  // per real change with no useEffect.
  const existingIdentity = existing ? JSON.stringify(existing) : null;
  const [prevExistingIdentity, setPrevExistingIdentity] = useState<string | null>(
    existingIdentity
  );
  if (existing && existingIdentity !== prevExistingIdentity) {
    setPrevExistingIdentity(existingIdentity);
    setEmail(existing.notification_email ?? "");
    setRepeatDays(String(existing.stock_alert_repeat_days ?? 0));
    setAlerts({
      low_stock_alert: existing.low_stock_alert,
      out_of_stock_alert: existing.out_of_stock_alert ?? true,
      daily_summary_email: existing.daily_summary_email,
      new_order_email: existing.new_order_email,
      refund_approval_email: existing.refund_approval_email,
      failed_sync_alert: existing.failed_sync_alert,
    });
  }

  useEffect(() => {
    if (!state) return;
    if (!state.ok) {
      toast.error("Couldn't save notification preferences", { description: state.error });
      return;
    }
    toast.success(state.message ?? "Notification preferences saved");
    if (org) {
      setOrganisation({
        ...org,
        settings: {
          ...org.settings,
          notifications: {
            notification_email: email,
            stock_alert_repeat_days: Number(repeatDays) || 0,
            ...alerts,
          },
        },
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  return (
    <div>
      <SettingsPageHeader
        title="Notifications"
        description="Choose which events trigger an email, and who receives them."
      />

      <form action={action} className="space-y-4">

        {/* Destination */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Mail className="h-4 w-4 text-primary" />
              Delivery
            </CardTitle>
            <CardDescription>
              The fallback address for alerts. Stock alerts go to the recipient
              list further down; this address is used only when that list is
              empty, and the account owner&apos;s email when this is empty too.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-1.5 max-w-md">
              <Label htmlFor="notification_email">Notification Email</Label>
              <Input
                id="notification_email"
                name="notification_email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="alerts@yourbusiness.com"
              />
            </div>
          </CardContent>
        </Card>

        {/* Alerts */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Bell className="h-4 w-4 text-primary" />
              Alert Types
            </CardTitle>
            <CardDescription>
              Toggle which events you want to hear about.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {ALERTS.map((a) => {
              const checked = alerts[a.key];
              return (
                <div
                  key={a.key}
                  className="flex items-start justify-between gap-3 rounded-md border border-input p-3 hover:bg-accent/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
                      <a.icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-sm font-medium">{a.title}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {a.description}
                      </p>
                    </div>
                  </div>
                  {checked && <input type="hidden" name={a.key} value="on" />}
                  <Switch
                    checked={checked}
                    onCheckedChange={(v) =>
                      setAlerts((prev) => ({ ...prev, [a.key]: v }))
                    }
                  />
                </div>
              );
            })}
          </CardContent>
        </Card>

        {/* Repeat window */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base">
              <Package className="h-4 w-4 text-primary" />
              Stock Alert Frequency
            </CardTitle>
            <CardDescription>
              A product is announced once when it crosses its reorder point,
              and once more if it later hits zero — never repeatedly for the
              same episode. Use this if you also want chasing while it stays
              unresolved.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-1.5 max-w-md">
              <Label>Remind me again</Label>
              <Select value={repeatDays} onValueChange={setRepeatDays}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REPEAT_DAY_OPTIONS.map((o) => (
                    <SelectItem key={o.value} value={String(o.value)}>
                      {o.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <input
                type="hidden"
                name="stock_alert_repeat_days"
                value={repeatDays}
              />
              <p className="text-xs text-muted-foreground">
                Reminders stop as soon as the product is restocked above its
                reorder point.
              </p>
            </div>
          </CardContent>
        </Card>

        <Separator />

        <div className="flex justify-end">
          <SubmitButton label="Save Preferences" />
        </div>
      </form>

      {/* Recipients and history save themselves, so they sit outside the
          preferences form rather than inside it. */}
      <div className="mt-4 space-y-4 pb-4">
        <StockRecipientsCard />
        <StockAlertHistoryCard />
      </div>
    </div>
  );
}
