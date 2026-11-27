# WhatsApp receipts

> **Not in use.** The Send receipt dialog sends the PDF the free way, with no
> Meta account: the share sheet where the browser has one, otherwise the PDF is
> downloaded and WhatsApp opens on the customer's chat for the cashier to
> attach it (`src/lib/receipts/deliver.ts`). The Cloud API code below
> (`src/lib/whatsapp/cloud.ts`, `sendReceiptWhatsAppAction`) is kept but not
> called. The rest of this page only applies if that changes.

"Send PDF on WhatsApp" in the Send receipt dialog sends the receipt PDF from the
shop's WhatsApp Business number straight to the number the cashier types. The
customer gets the file in their chat; nobody has to open WhatsApp at the till.

A `wa.me` link can only pre-type text, so sending a file to a number needs the
WhatsApp Business Cloud API (Meta). Code: `src/lib/whatsapp/cloud.ts` and
`sendReceiptWhatsAppAction` in `src/lib/receipts/actions.ts`.

## One-time setup

1. **Meta Business account and app.** In Meta for Developers, create an app of
   type *Business* and add the **WhatsApp** product.
2. **Sending number.** Add and verify the shop's number in WhatsApp Manager. It
   must not be in use on the WhatsApp or WhatsApp Business phone app. Note its
   **Phone number ID** (shown under API Setup; it is not the number itself).
3. **Permanent token.** In Business Settings → System users, create a system
   user, give it the app and the WhatsApp account with
   `whatsapp_business_messaging` and `whatsapp_business_management`, and
   generate a token that does not expire. (The temporary token on the API Setup
   page stops working after 24 hours.)
4. **Payment method.** Add one in WhatsApp Manager. Meta charges per
   conversation; receipts are *Utility* messages.
5. **Message template.** In WhatsApp Manager → Message templates, create:
   - Name: `order_receipt` · Category: **Utility** · Language: English (`en`)
   - Header: **Document**
   - Body, with exactly three variables in this order:

     ```
     Thank you for shopping at {{1}}. Your receipt {{2}} for {{3}} is attached.
     ```

     (`{{1}}` shop name, `{{2}}` receipt number such as #2F01CF56,
     `{{3}}` total such as GHS 115.00.)

   Submit it and wait for approval (usually minutes).
6. **Environment variables** on the server (Vercel → Settings → Environment
   Variables, and `.env.local` for development):

   ```
   WHATSAPP_API_TOKEN=<permanent token>
   WHATSAPP_PHONE_NUMBER_ID=<phone number id>
   ```

   Only if you chose a different template name or language:
   `WHATSAPP_RECEIPT_TEMPLATE`, `WHATSAPP_TEMPLATE_LANGUAGE`.

Redeploy, then send a test receipt to your own number.

## What the cashier sees

- A number is required. Local numbers (`024 412 3456`) get the country code
  from the shop's currency, and the dialog shows the full number before sending.
- A sale still queued offline can't be sent until it syncs; PDF, Print and Copy
  still work.
- Errors are plain: not a WhatsApp number, too many messages, or "contact your
  administrator" for setup problems (bad token, missing template). The raw Meta
  error is in the server log, prefixed `[whatsapp]`.
- Each send is recorded in `audit_logs` as `receipt_sent` with channel
  `whatsapp` and WhatsApp's message id.
