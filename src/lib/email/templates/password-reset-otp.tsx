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

export type PasswordResetOtpEmailProps = {
  firstName?: string | null;
  code: string;
  /** Minutes until the code stops working — surfaces in the email body. */
  expiresInMinutes: number;
};

export function PasswordResetOtpEmail({
  firstName,
  code,
  expiresInMinutes,
}: PasswordResetOtpEmailProps) {
  return (
    <Html>
      <Head />
      <Preview>Your StorePilot password reset code is {code}</Preview>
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

          <Heading style={h1}>Reset your password</Heading>
          <Text style={lead}>
            {firstName ? `Hi ${firstName}, ` : ""}we received a request to
            reset the password on your StorePilot account. Enter the code
            below to continue.
          </Text>

          <Section style={codeBox}>
            <Text style={codeText}>{code}</Text>
          </Section>

          <Text style={notice}>
            This code expires in {expiresInMinutes} minutes. If you
            didn&apos;t ask to reset your password, ignore this email and your
            password won&apos;t change.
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
