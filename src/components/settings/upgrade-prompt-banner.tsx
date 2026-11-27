/**
 * Rendered when a capability page guard redirects the user here with
 * `?required=<capability_key>`. The label is looked up server-side so we
 * always show a human-readable name (e.g. "Stocktakes" rather than
 * "inventory.stocktake").
 */
export function UpgradePromptBanner({
  capabilityKey,
  capabilityLabel,
}: {
  capabilityKey: string;
  capabilityLabel: string;
}) {
  return (
    <div
      className="mb-4 rounded-lg border border-primary/30 bg-accent px-4 py-3"
      role="alert"
      aria-live="polite"
    >
      <div className="text-sm">
        <p className="font-medium text-foreground">
          {capabilityLabel} isn&apos;t included in your current plan.
        </p>
        <p className="mt-0.5 text-muted-foreground">
          Upgrade below to unlock {capabilityLabel.toLowerCase()} and the rest
          of the features bundled with the next tier.
        </p>
        {/* capabilityKey is intentionally rendered as a small dev affordance —
            it makes support tickets faster ("the banner showed key X"). */}
        <p className="mt-1 text-[11px] uppercase tracking-wide text-muted-foreground/70">
          Capability: {capabilityKey}
        </p>
      </div>
    </div>
  );
}
