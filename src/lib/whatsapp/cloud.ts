import "server-only";

/**
 * WhatsApp Business Cloud API — sending a document straight to a number.
 * ─────────────────────────────────────────────────────────────────────────────
 * A `wa.me` link can only pre-type text, so a PDF that lands in the
 * customer's chat with no one picking a contact has to be sent by the shop's
 * own WhatsApp Business number, from the server:
 *
 *   1. Upload the PDF to WhatsApp's media store → a media id.
 *   2. Send an approved *template* message with that document as its header.
 *
 * A template is required because the shop is starting the conversation:
 * WhatsApp only allows free-form messages within 24 hours of the customer
 * writing in. The template is created once in WhatsApp Manager and must be
 * approved before the first send (see docs/whatsapp-receipts.md).
 *
 * Configuration (server-only env):
 *   WHATSAPP_API_TOKEN          permanent System User access token
 *   WHATSAPP_PHONE_NUMBER_ID    the sending number's id (not the number itself)
 *   WHATSAPP_RECEIPT_TEMPLATE   template name, default "order_receipt"
 *   WHATSAPP_TEMPLATE_LANGUAGE  template language code, default "en"
 *   WHATSAPP_GRAPH_VERSION      Graph API version, default "v23.0"
 *
 * Never throws: failures come back as { ok: false, error } with a message fit
 * for the cashier, and the raw Meta error goes to the server log.
 */

export type WhatsAppSendResult =
  | { ok: true; messageId: string }
  | { ok: false; error: string };

type Config = {
  token: string;
  phoneNumberId: string;
  template: string;
  language: string;
  base: string;
};

function config(): Config | null {
  const token = process.env.WHATSAPP_API_TOKEN?.trim();
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
  if (!token || !phoneNumberId) return null;
  const version = process.env.WHATSAPP_GRAPH_VERSION?.trim() || "v23.0";
  return {
    token,
    phoneNumberId,
    template: process.env.WHATSAPP_RECEIPT_TEMPLATE?.trim() || "order_receipt",
    language: process.env.WHATSAPP_TEMPLATE_LANGUAGE?.trim() || "en",
    base: `https://graph.facebook.com/${version}/${phoneNumberId}`,
  };
}

export function isWhatsAppConfigured(): boolean {
  return config() !== null;
}

type MetaError = { error?: { message?: string; code?: number; error_subcode?: number } };

/**
 * Meta's error codes, translated for the person at the till. Anything not
 * listed is a setup or platform problem the cashier can't fix.
 * https://developers.facebook.com/docs/whatsapp/cloud-api/support/error-codes
 */
function friendlyMetaError(body: MetaError, fallback: string): string {
  const code = body.error?.code;
  switch (code) {
    case 131026:
    case 131030:
      return "That number can't receive WhatsApp messages. Check it's the customer's WhatsApp number.";
    case 131049:
      return "WhatsApp held this message back. Please try again later.";
    case 130429:
    case 131056:
      return "Too many messages sent just now. Please wait a moment and try again.";
    case 132000:
    case 132001:
    case 132012:
      return "The WhatsApp receipt template isn't set up correctly. Contact your administrator.";
    case 190:
    case 10:
    case 200:
      return "WhatsApp sending isn't authorised. Contact your administrator.";
    default:
      return fallback;
  }
}

async function readJson(res: Response): Promise<Record<string, unknown> & MetaError> {
  try {
    return (await res.json()) as Record<string, unknown> & MetaError;
  } catch {
    return {};
  }
}

/**
 * Send a PDF to a WhatsApp number using the receipt template.
 *
 * @param to          international number, digits only (e.g. 233244123456)
 * @param bodyParams  values for the template body's {{1}}, {{2}}… in order
 */
export async function sendWhatsAppDocument(input: {
  to: string;
  pdf: Uint8Array;
  filename: string;
  bodyParams: string[];
}): Promise<WhatsAppSendResult> {
  const cfg = config();
  if (!cfg) {
    console.warn("[whatsapp] WHATSAPP_API_TOKEN or WHATSAPP_PHONE_NUMBER_ID missing — not sending");
    return { ok: false, error: "WhatsApp sending isn't set up yet. Contact your administrator." };
  }
  const auth = { Authorization: `Bearer ${cfg.token}` };

  try {
    // 1. Upload the PDF.
    const form = new FormData();
    form.append("messaging_product", "whatsapp");
    form.append("type", "application/pdf");
    form.append(
      "file",
      new Blob([input.pdf as BlobPart], { type: "application/pdf" }),
      input.filename
    );
    const upload = await fetch(`${cfg.base}/media`, { method: "POST", headers: auth, body: form });
    const uploaded = await readJson(upload);
    if (!upload.ok || typeof uploaded.id !== "string") {
      console.error("[whatsapp] media upload failed:", upload.status, JSON.stringify(uploaded));
      return { ok: false, error: friendlyMetaError(uploaded, "Couldn't upload the receipt to WhatsApp. Please try again.") };
    }

    // 2. Send the template with the PDF as its document header.
    const send = await fetch(`${cfg.base}/messages`, {
      method: "POST",
      headers: { ...auth, "Content-Type": "application/json" },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        recipient_type: "individual",
        to: input.to,
        type: "template",
        template: {
          name: cfg.template,
          language: { code: cfg.language },
          components: [
            {
              type: "header",
              parameters: [
                { type: "document", document: { id: uploaded.id, filename: input.filename } },
              ],
            },
            {
              type: "body",
              parameters: input.bodyParams.map((text) => ({ type: "text", text })),
            },
          ],
        },
      }),
    });
    const sent = await readJson(send);
    const messageId = (sent.messages as { id?: string }[] | undefined)?.[0]?.id;
    if (!send.ok || !messageId) {
      console.error("[whatsapp] send failed:", send.status, JSON.stringify(sent));
      return { ok: false, error: friendlyMetaError(sent, "Couldn't send the receipt on WhatsApp. Please try again.") };
    }
    return { ok: true, messageId };
  } catch (err) {
    console.error("[whatsapp] request failed:", err);
    return { ok: false, error: "Couldn't reach WhatsApp. Check the connection and try again." };
  }
}
