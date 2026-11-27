"use client";

import { useEffect } from "react";
import { themeInitScript } from "@/lib/theme/config";

/**
 * Last-resort boundary. Catches errors thrown in the root layout itself, so it
 * must render its own <html>/<body> and can't rely on the app's CSS being
 * present — hence inline styles, with the few colours that change per theme as
 * variables in the <style> below. Never shows the raw error; the technical
 * detail is logged, not displayed.
 */
const PALETTE = `
  :root { color-scheme: light; --bg: #f6f9fc; --fg: #0f172a; --subtle: #475569; --action: #4b7d1a; --on-action: #ffffff; }
  .dark { color-scheme: dark; --bg: #0b0d0b; --fg: #eef2ec; --subtle: #8a9388; --action: #9cd14c; --on-action: #0b0d0b; }
`;

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("[global-error]", error);
  }, [error]);

  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
        <style dangerouslySetInnerHTML={{ __html: PALETTE }} />
      </head>
      <body
        style={{
          margin: 0,
          minHeight: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: "var(--bg)",
          fontFamily:
            '-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif',
          color: "var(--fg)",
          padding: "24px",
        }}
      >
        <div style={{ maxWidth: "440px", textAlign: "center" }}>
          <div
            style={{
              width: "56px",
              height: "56px",
              borderRadius: "50%",
              background: "rgba(150,202,45,0.15)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 20px",
              fontSize: "28px",
            }}
          >
            ⚠️
          </div>
          <h1 style={{ fontSize: "22px", fontWeight: 700, margin: "0 0 8px" }}>
            Something went wrong
          </h1>
          <p style={{ fontSize: "15px", lineHeight: 1.6, color: "var(--subtle)", margin: "0 0 24px" }}>
            We hit an unexpected problem. Please try again. If it keeps
            happening, contact our support team and we&apos;ll help you out.
          </p>
          <button
            type="button"
            onClick={() => reset()}
            style={{
              background: "var(--action)",
              color: "var(--on-action)",
              border: "none",
              borderRadius: "8px",
              padding: "11px 24px",
              fontSize: "15px",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Try again
          </button>
        </div>
      </body>
    </html>
  );
}
