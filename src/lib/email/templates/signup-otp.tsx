import {
  Img,
  Body,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Preview,
  Section,
  Text,
} from "@react-email/components";

export type SignupOtpEmailProps = {
  firstName: string;
  businessName: string;
  code: string;
  /** Minutes until the code stops working — surfaced in the email body. */
  expiresInMinutes: number;
};

/**
 * Sent the moment a user completes /register. Confirms their email address
 * before we provision their tenant.
 */
export function SignupOtpEmail({
  firstName,
  businessName,
  code,
  expiresInMinutes,
}: SignupOtpEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>Your StorePilot verification code is {code}</Preview>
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

          <Heading style={h1}>Verify your email</Heading>
          <Text style={lead}>
            Welcome, {firstName}. We&apos;re setting up <strong>{businessName}</strong>{" "}
            on StorePilot. Enter the code below to confirm your email and
            finish creating your account.
          </Text>

          <Section style={codeBox}>
            <Text style={codeText}>{code}</Text>
          </Section>

          <Text style={notice}>
            This code expires in {expiresInMinutes} minutes. If you
            didn&apos;t try to sign up for StorePilot, ignore this email and
            no account will be created.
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

const LOGO_URL = "/logos/icon-192.png";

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

const codeBox = {
  backgroundColor: "#f1f5f9",
  border: "1px solid #e2e8f0",
  borderRadius: "10px",
  margin: "24px 0",
  padding: "24px",
  textAlign: "center" as const,
};

const codeText = {
  color: "#0f172a",
  fontFamily: "'SFMono-Regular',Consolas,Menlo,monospace",
  fontSize: "36px",
  fontWeight: 700,
  letterSpacing: "12px",
  margin: 0,
};

const notice = {
  color: "#64748b",
  fontSize: "14px",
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
