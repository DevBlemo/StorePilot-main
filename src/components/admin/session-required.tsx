import Link from "next/link";
import { Card, CardContent } from "@/components/ui/card";
import { adminPath } from "@/lib/admin/paths";

/**
 * Placeholder shown by a tenant-data viewer when no support session is open
 * for the organisation.
 *
 * The gate is the point, not the copy: reading a customer's books is an act
 * that gets recorded against a named admin and a stated reason, so a viewer
 * shows this instead of data until one has been opened.
 */
export function SessionRequired({
  subscriptionId,
  /** What the viewer would have shown, e.g. "stock levels". */
  subject,
}: {
  subscriptionId: string;
  subject: string;
}) {
  return (
    <Card className="border-warning/30 bg-warning-subtle">
      <CardContent className="space-y-3 p-6 text-sm">
        <p>
          Tenant {subject} are customer data. Start a support session for this
          organisation to view them.
        </p>
        <Link
          href={adminPath(`/subscriptions/${subscriptionId}?support=required`)}
          className="inline-flex text-sm font-medium text-primary underline-offset-2 hover:underline"
        >
          Open support session →
        </Link>
      </CardContent>
    </Card>
  );
}
