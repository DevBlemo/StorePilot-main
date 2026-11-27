import type { OrgSettings } from "@/types/database";

/**
 * The shop's logo, ready to go on a receipt.
 * ─────────────────────────────────────────────────────────────────────────────
 * The brand logo from Appearance, falling back to the one set on Invoice
 * design, so a shop that only uploaded one still gets it on every receipt.
 *
 * The receipt PDF is written by hand (see ./pdf.ts) and can embed one kind of
 * image without a library: a JPEG, stored as-is under /DCTDecode. So whatever
 * the shop uploaded (PNG, SVG, WebP) is drawn onto a white canvas and
 * re-encoded as JPEG here. The result is cached in localStorage, so a till
 * that has sent one receipt keeps its logo when the connection drops.
 */

export type ReceiptLogo = {
  /** JPEG bytes, for the PDF. */
  jpeg: Uint8Array;
  /** The same image as a data URL, for printed and on-screen receipts. */
  dataUrl: string;
  width: number;
  height: number;
};

export function receiptLogoUrl(
  settings: Partial<Pick<OrgSettings, "theme" | "invoice_template">> | null | undefined
): string | null {
  return settings?.theme?.logo_url || settings?.invoice_template?.logo_url || null;
}

/** Big enough to stay sharp at receipt size, small enough to keep the PDF light. */
const MAX_PX = 480;
const CACHE_PREFIX = "sp-receipt-logo:";

const memory = new Map<string, ReceiptLogo>();

function fromDataUrl(dataUrl: string, width: number, height: number): ReceiptLogo {
  const binary = atob(dataUrl.slice(dataUrl.indexOf(",") + 1));
  const jpeg = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) jpeg[i] = binary.charCodeAt(i);
  return { jpeg, dataUrl, width, height };
}

function readCache(url: string): ReceiptLogo | null {
  try {
    const raw = localStorage.getItem(CACHE_PREFIX + url);
    if (!raw) return null;
    const { d, w, h } = JSON.parse(raw) as { d: string; w: number; h: number };
    return fromDataUrl(d, w, h);
  } catch {
    return null;
  }
}

function writeCache(url: string, logo: ReceiptLogo) {
  try {
    // One logo per shop: drop older entries so a logo change doesn't pile up.
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i);
      if (key?.startsWith(CACHE_PREFIX) && key !== CACHE_PREFIX + url) {
        localStorage.removeItem(key);
      }
    }
    localStorage.setItem(
      CACHE_PREFIX + url,
      JSON.stringify({ d: logo.dataUrl, w: logo.width, h: logo.height })
    );
  } catch {
    // Storage full or blocked: the logo still works for this session.
  }
}

/**
 * Load and convert the logo. Resolves to null rather than throwing when there
 * is no logo, it can't be fetched, or its host doesn't allow it to be read
 * (no CORS): a receipt without a logo beats no receipt.
 */
export async function loadReceiptLogo(url: string | null | undefined): Promise<ReceiptLogo | null> {
  if (!url || typeof document === "undefined") return null;
  const hit = memory.get(url);
  if (hit) return hit;

  const fresh = await new Promise<ReceiptLogo | null>((resolve) => {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.onload = () => {
      try {
        const w0 = img.naturalWidth || 200;
        const h0 = img.naturalHeight || 200;
        const scale = Math.min(1, MAX_PX / Math.max(w0, h0));
        const width = Math.max(1, Math.round(w0 * scale));
        const height = Math.max(1, Math.round(h0 * scale));
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) return resolve(null);
        // JPEG has no transparency: a transparent PNG would turn black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        resolve(fromDataUrl(canvas.toDataURL("image/jpeg", 0.92), width, height));
      } catch {
        // Tainted canvas: the image host doesn't send CORS headers.
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = url;
  });

  const logo = fresh ?? readCache(url);
  if (logo) {
    memory.set(url, logo);
    if (fresh) writeCache(url, fresh);
  }
  return logo;
}
