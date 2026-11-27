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
import {
  STOCK_ALERT_ACTIONS,
  STOCK_ALERT_LABELS,
} from "@/lib/notifications/stock-alerts";
import type { StockAlertLevel } from "@/types/database";

export type StockAlertLine = {
  productName: string;
  /** Appended to the product name: "Paracetamol — 500mg". */
  variantName?: string | null;
  /** Pre-formatted for the shop's own units: "4 Boxes 1 Packet (17 Packets)". */
  stockDisplay: string;
  /** Reorder point in the same units as stockDisplay. */
  reorderDisplay: string;
  status: StockAlertLevel;
};

export type StockAlertEmailProps = {
  level: StockAlertLevel;
  businessName: string;
  /** Null when the org runs a single branch — the row is then just noise. */
  branchName?: string | null;
  lines: StockAlertLine[];
  /** Products beyond the ones listed, when the episode is a large one. */
  overflowCount: number;
  /** Human-readable send time, already localised by the caller. */
  sentAt: string;
  /** Absolute URL to the inventory page, pre-filtered to this status. */
  inventoryUrl: string;
  /** Absolute URL to notification settings, for the unsubscribe line. */
  settingsUrl: string;
};

/**
 * One email per (organisation, branch, level) drain batch — not one per
 * product. A delivery that empties six lines off the shelf at once should
 * produce a single "6 products need reordering" mail, which is both what a
 * manager wants to read and what keeps the sending domain's reputation
 * intact.
 */
export function StockAlertEmail({
  level,
  businessName,
  branchName,
  lines,
  overflowCount,
  sentAt,
  inventoryUrl,
  settingsUrl,
}: StockAlertEmailProps) {
  const isOut = level === "out_of_stock";
  const accent = isOut ? "#b91c1c" : "#b45309";
  const accentBg = isOut ? "#fef2f2" : "#fffbeb";
  const count = lines.length + overflowCount;
  const noun = count === 1 ? "product" : "products";

  const headline = isOut
    ? `${count} ${noun} out of stock`
    : `${count} ${noun} reached the reorder point`;

  return (
    <Html>
      <Head />
      <Preview>
        {headline} at {branchName ? `${branchName}, ` : ""}
        {businessName}
      </Preview>
      <Body style={body}>
        <Container style={container}>
          <Section>
            <table style={{ borderCollapse: "collapse" }}>
              <tbody>
                <tr>
                  <td>
                    <Img
                      src={LOGO_URL}
                      width="48"
                      height="48"
                      alt="StorePilot"
                      style={{ borderRadius: "8px", display: "block" }}
                    />
                  </td>
                  <td style={logoLabel}>StorePilot</td>
                </tr>
              </tbody>
            </table>
          </Section>

          <Section
            style={{
              ...banner,
              backgroundColor: accentBg,
              borderLeft: `4px solid ${accent}`,
            }}
          >
            <Text style={{ ...bannerLabel, color: accent }}>
              {STOCK_ALERT_LABELS[level].toUpperCase()}
            </Text>
          </Section>

          <Heading style={h1}>{headline}</Heading>

          <Text style={lead}>
            <strong>{businessName}</strong>
            {branchName ? (
              <>
                {" — "}
                {branchName}
              </>
            ) : null}
          </Text>
          <Text style={lead}>{STOCK_ALERT_ACTIONS[level]}</Text>

          <table style={tableStyle}>
            <thead>
              <tr>
                <th style={th}>Product</th>
                <th style={thRight}>In stock</th>
                <th style={thRight}>Reorder point</th>
                <th style={thRight}>Status</th>
              </tr>
            </thead>
            <tbody>
              {lines.map((line, i) => (
                <tr key={`${line.productName}-${i}`}>
                  <td style={td}>
                    <span style={productName}>
                      {line.productName}
                      {line.variantName ? ` — ${line.variantName}` : ""}
                    </span>
                  </td>
                  <td style={tdRight}>{line.stockDisplay}</td>
                  <td style={tdRight}>{line.reorderDisplay}</td>
                  <td style={tdRight}>
                    <span
                      style={{
                        ...pill,
                        color: line.status === "out_of_stock" ? "#b91c1c" : "#b45309",
                        backgroundColor:
                          line.status === "out_of_stock" ? "#fef2f2" : "#fffbeb",
                      }}
                    >
                      {STOCK_ALERT_LABELS[line.status]}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {overflowCount > 0 ? (
            <Text style={overflowText}>
              …and {overflowCount} more{" "}
              {overflowCount === 1 ? "product" : "products"}. Open the
              inventory page to see the full list.
            </Text>
          ) : null}

          <Section style={{ textAlign: "center", margin: "32px 0" }}>
            <Button style={{ ...button, backgroundColor: accent }} href={inventoryUrl}>
              Review inventory
            </Button>
          </Section>

          <Hr style={hr} />
          <Text style={footer}>Sent {sentAt}.</Text>
          <Text style={footerSmall}>
            You are receiving this because your address is on the stock alert
            list for {businessName}. Manage recipients and alert types in{" "}
            <a href={settingsUrl} style={link}>
              notification settings
            </a>
            .
          </Text>
        </Container>
      </Body>
    </Html>
  );
}

const LOGO_URL =
  (process.env.NEXT_PUBLIC_APP_URL ?? "https://storepilot.app") +
  "/logos/icon-192.png";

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
  maxWidth: "640px",
};

const logoLabel = {
  color: "#0f172a",
  fontSize: "18px",
  fontWeight: 700,
  paddingLeft: "12px",
  verticalAlign: "middle" as const,
};

const banner = {
  borderRadius: "6px",
  margin: "28px 0 0",
  padding: "8px 12px",
};

const bannerLabel = {
  fontSize: "11px",
  fontWeight: 700,
  letterSpacing: "0.08em",
  margin: 0,
};

const h1 = {
  color: "#0f172a",
  fontSize: "22px",
  fontWeight: 700,
  margin: "16px 0 12px",
};

const lead = {
  color: "#475569",
  fontSize: "15px",
  lineHeight: "1.6",
  margin: "0 0 12px",
};

const tableStyle = {
  borderCollapse: "collapse" as const,
  marginTop: "20px",
  width: "100%",
};

const th = {
  borderBottom: "1px solid #e2e8f0",
  color: "#64748b",
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.04em",
  padding: "0 8px 8px 0",
  textAlign: "left" as const,
  textTransform: "uppercase" as const,
};

const thRight = { ...th, textAlign: "right" as const, padding: "0 0 8px 8px" };

const td = {
  borderBottom: "1px solid #f1f5f9",
  color: "#0f172a",
  fontSize: "14px",
  padding: "10px 8px 10px 0",
  verticalAlign: "top" as const,
};

const tdRight = {
  ...td,
  padding: "10px 0 10px 8px",
  textAlign: "right" as const,
  whiteSpace: "nowrap" as const,
};

const productName = { fontWeight: 600 };


const pill = {
  borderRadius: "4px",
  display: "inline-block",
  fontSize: "11px",
  fontWeight: 600,
  padding: "2px 8px",
};

const overflowText = {
  color: "#64748b",
  fontSize: "13px",
  margin: "12px 0 0",
};

const button = {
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
  lineHeight: "1.6",
  margin: 0,
};

const link = { color: "#64748b", textDecoration: "underline" };
