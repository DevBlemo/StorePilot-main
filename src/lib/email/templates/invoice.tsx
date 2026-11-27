import {
  Body,
  Button,
  Container,
  Head,
  Heading,
  Hr,
  Html,
  Img,
  Preview,
  Row,
  Column,
  Section,
  Text,
} from "@react-email/components";

export type InvoiceEmailLine = {
  description: string;
  quantity: number;
  unit_price: number;
  total: number;
};

export type InvoiceEmailProps = {
  customerName: string;
  businessName: string;
  invoiceNumber: string;
  issueDate: string;
  dueDate: string | null;
  currency: string;
  lines: InvoiceEmailLine[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  amountDue: number;
  notes?: string | null;
  viewUrl?: string;
  /** From the invoice design (src/lib/invoices/template.ts). */
  accentColor?: string;
  /** Text colour readable on accentColor. */
  onAccent?: string;
  logoUrl?: string | null;
  /** Contact lines under the business name. */
  contactLine?: string | null;
  bankDetails?: string | null;
  showPoweredBy?: boolean;
};

/**
 * Sent when an invoice transitions to "sent" status. Customer gets a
 * branded snapshot of the invoice and a CTA to view/pay it online.
 */
export function InvoiceEmail(props: InvoiceEmailProps) {
  const {
    customerName,
    businessName,
    invoiceNumber,
    issueDate,
    dueDate,
    currency,
    lines,
    subtotal,
    discount,
    tax,
    total,
    amountDue,
    notes,
    viewUrl,
    accentColor = "#96ca2d",
    onAccent = "#ffffff",
    logoUrl,
    contactLine,
    bankDetails,
    showPoweredBy = true,
  } = props;

  const fmt = (amount: number) =>
    `${currency} ${amount.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;

  return (
    <Html>
      <Head />
      <Preview>
        Invoice {invoiceNumber} from {businessName}: {fmt(amountDue)} due
      </Preview>
      <Body style={body}>
        <Container style={container}>
          <Section style={{ ...headerSection, borderTop: `4px solid ${accentColor}`, paddingTop: "16px" }}>
            {logoUrl && (
              <Img src={logoUrl} alt={businessName} height="48" style={{ marginBottom: "8px" }} />
            )}
            <Heading style={businessHeading}>{businessName}</Heading>
            {contactLine && <Text style={subline}>{contactLine}</Text>}
            <Text style={subline}>
              Invoice {invoiceNumber} · Issued {issueDate}
            </Text>
          </Section>

          <Hr style={hr} />

          <Text style={greeting}>Hi {customerName},</Text>
          <Text style={lead}>
            Your invoice from {businessName} is ready. The total due is{" "}
            <strong>{fmt(amountDue)}</strong>
            {dueDate ? <> by <strong>{dueDate}</strong></> : null}.
          </Text>

          {viewUrl && (
            <Section style={{ textAlign: "center", margin: "24px 0" }}>
              <Button style={{ ...button, backgroundColor: accentColor, color: onAccent }} href={viewUrl}>
                View &amp; pay invoice
              </Button>
            </Section>
          )}

          <Section style={itemsBox}>
            {lines.map((line, idx) => (
              <Row key={idx} style={itemRow}>
                <Column style={itemNameCol}>
                  <Text style={itemName}>{line.description}</Text>
                  <Text style={itemMeta}>
                    {line.quantity} × {fmt(line.unit_price)}
                  </Text>
                </Column>
                <Column style={itemAmountCol}>
                  <Text style={itemAmount}>{fmt(line.total)}</Text>
                </Column>
              </Row>
            ))}
          </Section>

          <Section style={totalsBox}>
            <Row>
              <Column style={totalLabelCol}>
                <Text style={totalLabel}>Subtotal</Text>
              </Column>
              <Column style={totalValueCol}>
                <Text style={totalValue}>{fmt(subtotal)}</Text>
              </Column>
            </Row>
            {discount > 0 && (
              <Row>
                <Column style={totalLabelCol}>
                  <Text style={totalLabel}>Discount</Text>
                </Column>
                <Column style={totalValueCol}>
                  <Text style={totalValue}>-{fmt(discount)}</Text>
                </Column>
              </Row>
            )}
            {tax > 0 && (
              <Row>
                <Column style={totalLabelCol}>
                  <Text style={totalLabel}>Tax</Text>
                </Column>
                <Column style={totalValueCol}>
                  <Text style={totalValue}>{fmt(tax)}</Text>
                </Column>
              </Row>
            )}
            <Row>
              <Column style={totalLabelCol}>
                <Text style={grandTotalLabel}>Total</Text>
              </Column>
              <Column style={totalValueCol}>
                <Text style={grandTotalValue}>{fmt(total)}</Text>
              </Column>
            </Row>
            {Math.abs(amountDue - total) > 0.01 && (
              <Row>
                <Column style={totalLabelCol}>
                  <Text style={dueLabel}>Amount due</Text>
                </Column>
                <Column style={totalValueCol}>
                  <Text style={dueValue}>{fmt(amountDue)}</Text>
                </Column>
              </Row>
            )}
          </Section>

          {bankDetails && (
            <Section style={notesBox}>
              <Text style={notesHeading}>How to pay</Text>
              <Text style={{ ...notesBody, whiteSpace: "pre-line" }}>{bankDetails}</Text>
            </Section>
          )}

          {notes && (
            <Section style={notesBox}>
              <Text style={notesHeading}>Notes</Text>
              <Text style={notesBody}>{notes}</Text>
            </Section>
          )}

          <Hr style={hr} />

          <Text style={footer}>
            Questions about this invoice? Just reply and we&apos;ll get back to you.
          </Text>
          {showPoweredBy && <Text style={footerSmall}>Powered by StorePilot</Text>}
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
  maxWidth: "600px",
};
const headerSection = { marginBottom: "16px" };
const businessHeading = {
  color: "#0f172a",
  fontSize: "20px",
  fontWeight: 700,
  margin: "0 0 4px",
};
const subline = { color: "#94a3b8", fontSize: "12px", margin: 0 };
const greeting = {
  color: "#0f172a",
  fontSize: "15px",
  fontWeight: 600,
  margin: "20px 0 8px",
};
const lead = {
  color: "#475569",
  fontSize: "14px",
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
const itemsBox = {
  borderTop: "1px solid #e2e8f0",
  borderBottom: "1px solid #e2e8f0",
  padding: "12px 0",
  margin: "16px 0",
};
const itemRow = { padding: "8px 0" };
const itemNameCol = { verticalAlign: "top" as const, paddingRight: "12px" };
const itemAmountCol = {
  verticalAlign: "top" as const,
  textAlign: "right" as const,
  width: "30%",
};
const itemName = {
  color: "#0f172a",
  fontSize: "14px",
  fontWeight: 500,
  margin: "0 0 2px",
};
const itemMeta = { color: "#64748b", fontSize: "12px", margin: 0 };
const itemAmount = {
  color: "#0f172a",
  fontSize: "14px",
  fontWeight: 500,
  margin: 0,
};
const totalsBox = { padding: "8px 0" };
const totalLabelCol = { width: "60%" };
const totalValueCol = { textAlign: "right" as const, width: "40%" };
const totalLabel = { color: "#475569", fontSize: "13px", margin: "4px 0" };
const totalValue = { color: "#0f172a", fontSize: "13px", margin: "4px 0" };
const grandTotalLabel = {
  color: "#0f172a",
  fontSize: "16px",
  fontWeight: 700,
  margin: "12px 0 4px",
  borderTop: "1px solid #e2e8f0",
  paddingTop: "12px",
};
const grandTotalValue = {
  color: "#0f172a",
  fontSize: "16px",
  fontWeight: 700,
  margin: "12px 0 4px",
  borderTop: "1px solid #e2e8f0",
  paddingTop: "12px",
};
const dueLabel = {
  color: "#dc2626",
  fontSize: "14px",
  fontWeight: 600,
  margin: "8px 0 0",
};
const dueValue = {
  color: "#dc2626",
  fontSize: "14px",
  fontWeight: 600,
  margin: "8px 0 0",
};
const notesBox = {
  backgroundColor: "#fef9c3",
  borderRadius: "8px",
  padding: "12px 16px",
  margin: "16px 0",
};
const notesHeading = {
  color: "#854d0e",
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.5px",
  margin: "0 0 4px",
  textTransform: "uppercase" as const,
};
const notesBody = {
  color: "#713f12",
  fontSize: "13px",
  lineHeight: "1.6",
  margin: 0,
};
const hr = { borderColor: "#e2e8f0", margin: "24px 0" };
const footer = {
  color: "#475569",
  fontSize: "13px",
  lineHeight: "1.6",
  margin: "0 0 8px",
};
const footerSmall = { color: "#94a3b8", fontSize: "11px", margin: 0 };
