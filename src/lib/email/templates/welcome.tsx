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

export type WelcomeEmailProps = {
  firstName: string;
  businessName: string;
  /** Absolute URL the CTA button links to — usually the dashboard. */
  ctaUrl: string;
};

/**
 * Sent right after a new user verifies their signup OTP. Friendly
 * onboarding nudge; non-critical (a delivery failure should NOT block
 * the signup itself).
 */
export function WelcomeEmail({
  firstName,
  businessName,
  ctaUrl,
}: WelcomeEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>
        Welcome to StorePilot, {firstName}. Your {businessName} account is ready.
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

          <Heading style={h1}>Welcome, {firstName} 👋</Heading>
          <Text style={lead}>
            Your business <strong>{businessName}</strong> is set up on
            StorePilot. You can start taking sales, adding products, and
            inviting your team straight away.
          </Text>

          <Section style={{ textAlign: "center", margin: "32px 0" }}>
            <Button style={button} href={ctaUrl}>
              Open StorePilot
            </Button>
          </Section>

          <Heading style={h2}>First steps</Heading>
          <Text style={listItem}>
            <strong>1. Add your products</strong>: Inventory → Products → New.
            We&apos;ve already seeded categories for your industry.
          </Text>
          <Text style={listItem}>
            <strong>2. Invite your team</strong>: Employees → Invite. Each
            person gets their own login with the right permissions.
          </Text>
          <Text style={listItem}>
            <strong>3. Open the till</strong>: POS → Open Shift. Start ringing
            up sales the moment your first customer walks in.
          </Text>

          <Hr style={hr} />
          <Text style={footer}>
            Questions? Just reply to this email. We read every message.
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
  fontSize: "26px",
  fontWeight: 700,
  margin: "32px 0 12px",
};

const h2 = {
  color: "#0f172a",
  fontSize: "16px",
  fontWeight: 700,
  margin: "32px 0 12px",
};

const lead = {
  color: "#475569",
  fontSize: "15px",
  lineHeight: "1.6",
  margin: "0 0 24px",
};

const listItem = {
  color: "#334155",
  fontSize: "14px",
  lineHeight: "1.6",
  margin: "0 0 12px",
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
