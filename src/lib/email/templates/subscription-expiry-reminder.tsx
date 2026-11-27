import {
  Img,
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";

export type SubscriptionExpiryReminderProps = {
  firstName: string;
  businessName: string;
  planLabel: string;
  /** Human-readable expiry date, e.g. "5 August 2026". */
  expiryDate: string;
  /** Absolute URL to the renew/checkout page. */
  renewUrl: string;
};

/**
 * Sent exactly 7 days before a subscription's billing period ends. Nudges the
 * owner to renew before access is interrupted. Non-critical — a delivery
 * failure must never affect the subscription itself.
 */
export function SubscriptionExpiryReminderEmail({
  firstName,
  businessName,
  planLabel,
  expiryDate,
  renewUrl,
}: SubscriptionExpiryReminderProps) {
  return (
    <Html>
      <Head />
      <Preview>
        Your StorePilot {planLabel} plan renews on {expiryDate}
      </Preview>
      <Body style={body}>
        <Container style={container}>
          <Section>
            <table style={{ borderCollapse: "collapse" }}>
              <tbody>
                <tr>
                  <td><Img src={LOGO_URL} width="48" height="48" alt="StorePilot" style={{ borderRadius: "8px", display: "block" }} /></td>
                  <td style={logoLabel}>StorePilot</td>
                </tr>
              </tbody>
            </table>
          </Section>

          <Heading style={h1}>Your subscription expires in 7 days</Heading>
          <Text style={lead}>
            Hi {firstName}, this is a friendly reminder that the{" "}
            <strong>{planLabel}</strong> subscription for{" "}
            <strong>{businessName}</strong> will expire on{" "}
            <strong>{expiryDate}</strong>.
          </Text>
          <Text style={lead}>
            Renew before then to keep uninterrupted access to your POS
            terminal, inventory, sales reports and everything else. After it
            expires you&apos;ll have a short 3-day grace period, then access is
            paused until you renew.
          </Text>

          <Section style={{ textAlign: "center", margin: "32px 0" }}>
            <Button style={button} href={renewUrl}>
              Renew subscription
            </Button>
          </Section>

          <Hr style={hr} />
          <Text style={footer}>
            Questions about billing? Just reply to this email. We read every
            message.
          </Text>
          <Text style={footerSmall}>
            StorePilot. Enterprise Point of Sale, built for Africa and beyond.
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

const body = {
  backgroundColor: "#f6f9fc",
  fontFamily:
    '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif',
  margin: 0,
  padding: "40px 0",
};

const container = {
  backgroundColor: "#ffffff",
  borderRadius: "12px",
  margin: "0 auto",
  padding: "40px",
  maxWidth: "560px",
};

const LOGO_URL =
  (process.env.NEXT_PUBLIC_APP_URL ?? "https://storepilot.app") +
  "/logos/icon-192.png";

const logoLabel = {
  color: "#0f172a",
  fontSize: "18px",
  fontWeight: 700,
  paddingLeft: "12px",
  verticalAlign: "middle" as const,
};

const h1 = {
  color: "#0f172a",
  fontSize: "24px",
  fontWeight: 700,
  margin: "32px 0 12px",
};

const lead = {
  color: "#475569",
  fontSize: "15px",
  lineHeight: "1.6",
  margin: "0 0 16px",
};

const button = {
  backgroundColor: "#96ca2d",
  borderRadius: "8px",
  color: "#ffffff",
  display: "inline-block",
  fontSize: "15px",
  fontWeight: 600,
  padding: "12px 28px",
  textDecoration: "none",
};

const hr = {
  borderColor: "#e2e8f0",
  margin: "32px 0",
};

const footer = {
  color: "#64748b",
  fontSize: "13px",
  lineHeight: "1.6",
  margin: "0 0 8px",
};

const footerSmall = {
  color: "#94a3b8",
  fontSize: "12px",
  margin: 0,
};
