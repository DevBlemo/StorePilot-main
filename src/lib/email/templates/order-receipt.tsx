import * as React from "react";
import {
  Body,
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

export type OrderReceiptItem = {
  name: string;
  quantity: number;
  unit_price: number;
  total: number;
  /** Pack the line was sold in ("Box"). Omitted for base-unit lines, where
      naming the unit on every row would just be noise. */
  unit_name?: string | null;
};

export type OrderReceiptPayment = {
  method: string;
  amount: number;
  /** Cash only — shown as extra receipt lines when change was given. */
  tendered?: number;
  change_due?: number;
};

export type OrderReceiptEmailProps = {
  customerName: string;
  businessName: string;
  orderRef: string;
  orderedAt: string; // formatted display string — formatting kept on the server
  currency: string;
  items: OrderReceiptItem[];
  subtotal: number;
  discount: number;
  tax: number;
  total: number;
  payments: OrderReceiptPayment[];
  branchName?: string;
  /** The shop's logo, shown above its name. */
  logoUrl?: string | null;
};

/**
 * Receipt emailed to a registered POS customer after their order
 * completes. Cash walk-ins with no customer-on-file don't trigger this.
 */
export function OrderReceiptEmail(props: OrderReceiptEmailProps) {
  const {
    customerName,
    businessName,
    orderRef,
    orderedAt,
    currency,
    items,
    subtotal,
    discount,
    tax,
    total,
    payments,
    branchName,
    logoUrl,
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
        Receipt from {businessName}: {fmt(total)} ({orderRef})
      </Preview>
      <Body style={body}>
        <Container style={container}>
          <Section style={headerSection}>
            {logoUrl && (
              <Img src={logoUrl} alt={businessName} height="48" style={{ marginBottom: "8px" }} />
            )}
            <Heading style={businessHeading}>{businessName}</Heading>
            {branchName && <Text style={branchLine}>{branchName}</Text>}
            <Text style={subline}>Receipt {orderRef} · {orderedAt}</Text>
          </Section>

          <Hr style={hr} />

          <Text style={greeting}>Hi {customerName},</Text>
          <Text style={lead}>
            Thanks for your purchase. Here&apos;s your receipt. Keep it for
            your records.
          </Text>

          <Section style={itemsBox}>
            {items.map((item, idx) => (
              <Row key={idx} style={itemRow}>
                <Column style={itemNameCol}>
                  <Text style={itemName}>{item.name}</Text>
                  <Text style={itemMeta}>
                    {item.quantity}
                    {item.unit_name ? ` ${item.unit_name}` : ""} ×{" "}
                    {fmt(item.unit_price)}
                  </Text>
                </Column>
                <Column style={itemAmountCol}>
                  <Text style={itemAmount}>{fmt(item.total)}</Text>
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
          </Section>

          <Section style={paymentsBox}>
            <Text style={paymentsHeading}>Payment</Text>
            {payments.map((p, idx) => {
              const label = p.method.replace(/_/g, " ");
              const showTender =
                typeof p.tendered === "number" &&
                typeof p.change_due === "number" &&
                p.change_due > 0;
              return (
                <React.Fragment key={idx}>
                  <Row>
                    <Column style={totalLabelCol}>
                      <Text style={totalLabel}>
                        {label.charAt(0).toUpperCase() + label.slice(1)}
                      </Text>
                    </Column>
                    <Column style={totalValueCol}>
                      <Text style={totalValue}>{fmt(p.amount)}</Text>
                    </Column>
                  </Row>
                  {showTender && (
                    <>
                      <Row>
                        <Column style={totalLabelCol}>
                          <Text style={totalLabel}>Total Cash Paid</Text>
                        </Column>
                        <Column style={totalValueCol}>
                          <Text style={totalValue}>{fmt(p.tendered!)}</Text>
                        </Column>
                      </Row>
                      <Row>
                        <Column style={totalLabelCol}>
                          <Text style={totalLabel}>Change</Text>
                        </Column>
                        <Column style={totalValueCol}>
                          <Text style={totalValue}>{fmt(p.change_due!)}</Text>
                        </Column>
                      </Row>
                    </>
                  )}
                </React.Fragment>
              );
            })}
          </Section>

          <Hr style={hr} />

          <Text style={footer}>
            Questions about this purchase? Just reply to this email and we&apos;ll
            help.
          </Text>
          <Text style={footerSmall}>
            Powered by StorePilot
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

const headerSection = { marginBottom: "16px" };

const businessHeading = {
  color: "#0f172a",
  fontSize: "20px",
  fontWeight: 700,
  margin: "0 0 4px",
};

const branchLine = {
  color: "#475569",
  fontSize: "13px",
  margin: "0 0 4px",
};

const subline = {
  color: "#94a3b8",
  fontSize: "12px",
  margin: 0,
};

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
  margin: "0 0 24px",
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
const itemMeta = {
  color: "#64748b",
  fontSize: "12px",
  margin: 0,
};
const itemAmount = {
  color: "#0f172a",
  fontSize: "14px",
  fontWeight: 500,
  margin: 0,
};

const totalsBox = { padding: "8px 0" };

const totalLabelCol = { width: "60%" };
const totalValueCol = { textAlign: "right" as const, width: "40%" };

const totalLabel = {
  color: "#475569",
  fontSize: "13px",
  margin: "4px 0",
};
const totalValue = {
  color: "#0f172a",
  fontSize: "13px",
  margin: "4px 0",
};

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

const paymentsBox = {
  backgroundColor: "#f8fafc",
  borderRadius: "8px",
  padding: "12px 16px",
  margin: "16px 0",
};

const paymentsHeading = {
  color: "#64748b",
  fontSize: "11px",
  fontWeight: 600,
  letterSpacing: "0.5px",
  margin: "0 0 4px",
  textTransform: "uppercase" as const,
};

const hr = {
  borderColor: "#e2e8f0",
  margin: "24px 0",
};

const footer = {
  color: "#475569",
  fontSize: "13px",
  lineHeight: "1.6",
  margin: "0 0 8px",
};

const footerSmall = {
  color: "#94a3b8",
  fontSize: "11px",
  margin: 0,
};
