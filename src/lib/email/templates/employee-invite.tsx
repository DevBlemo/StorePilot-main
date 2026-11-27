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

export type EmployeeInviteEmailProps = {
  employeeFirstName: string;
  businessName: string;
  inviterName: string;
  role: string;
  email: string;
  tempPassword: string;
  loginUrl: string;
};

/**
 * Sent when an admin invites a new employee. Carries their temporary
 * password (used once, forced-change on first login via the
 * must_change_password flag in profiles).
 */
export function EmployeeInviteEmail({
  employeeFirstName,
  businessName,
  inviterName,
  role,
  email,
  tempPassword,
  loginUrl,
}: EmployeeInviteEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>
        {inviterName} added you to {businessName} on StorePilot.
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

          <Heading style={h1}>You&apos;re invited, {employeeFirstName}</Heading>
          <Text style={lead}>
            <strong>{inviterName}</strong> added you to{" "}
            <strong>{businessName}</strong> on StorePilot as{" "}
            <strong>{role}</strong>. Use the credentials below to sign in.
            You&apos;ll be asked to choose your own password right after.
          </Text>

          <Section style={credBox}>
            <Text style={credLabel}>Email</Text>
            <Text style={credValue}>{email}</Text>
            <Text style={credLabel}>Temporary password</Text>
            <Text style={credValueMono}>{tempPassword}</Text>
          </Section>

          <Section style={{ textAlign: "center", margin: "32px 0" }}>
            <Button style={button} href={loginUrl}>
              Sign in to StorePilot
            </Button>
          </Section>

          <Text style={notice}>
            For your security, treat the temporary password like a one-time
            code. Change it the moment you log in. If you weren&apos;t
            expecting this invitation, ignore this email.
          </Text>

          <Hr style={hr} />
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
  margin: "0 0 24px",
};

const credBox = {
  backgroundColor: "#f1f5f9",
  borderRadius: "10px",
  border: "1px solid #e2e8f0",
  padding: "20px 24px",
  margin: "24px 0",
};

const credLabel = {
  color: "#64748b",
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.5px",
  margin: "0 0 4px",
  textTransform: "uppercase" as const,
};

const credValue = {
  color: "#0f172a",
  fontSize: "15px",
  fontWeight: 500,
  margin: "0 0 16px",
};

const credValueMono = {
  color: "#0f172a",
  fontFamily: "'SFMono-Regular',Consolas,Menlo,monospace",
  fontSize: "16px",
  fontWeight: 600,
  letterSpacing: "1px",
  margin: 0,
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

const notice = {
  color: "#64748b",
  fontSize: "13px",
  lineHeight: "1.6",
  margin: "16px 0",
};

const hr = {
  borderColor: "#e2e8f0",
  margin: "32px 0",
};

const footerSmall = {
  color: "#94a3b8",
  fontSize: "12px",
  margin: 0,
};
