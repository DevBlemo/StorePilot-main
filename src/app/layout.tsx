import type { Metadata, Viewport } from "next";
import { Geist_Mono, Playfair_Display } from "next/font/google";
import localFont from "next/font/local";
import { QueryProvider } from "@/components/providers/query-provider";
import { Toaster } from "@/components/ui/sonner";
import { themeInitScript } from "@/lib/theme/config";
import "./globals.css";

/* Urbanist — the house face, shared with ReelsFrame: one variable file per
   style (weights 100–900), served from the app itself. Interface text at
   400, labels and emphasis at 600, titles at 600 with tight tracking. */
const urbanist = localFont({
  variable: "--font-urbanist",
  display: "swap",
  src: [
    { path: "./fonts/Urbanist-Variable.woff2", weight: "100 900", style: "normal" },
    { path: "./fonts/Urbanist-Variable-Italic.woff2", weight: "100 900", style: "italic" },
  ],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

/* Display face for marketing headlines — Playfair Display Black, italic.
   Pinned to the one instance the headline actually uses, so the other six
   weights and the whole roman set never reach the browser. Exposed as
   --font-playfair and consumed through the `font-display` theme token in
   globals.css; anything using it must ask for 900 italic, since that is the
   only face in the family here. */
const displayFont = Playfair_Display({
  variable: "--font-playfair",
  subsets: ["latin"],
  weight: "900",
  style: "italic",
});

export const metadata: Metadata = {
  title: {
    default: "StorePilot",
    template: "%s | StorePilot",
  },
  description:
    "Point of sale, inventory and reports for growing businesses.",
  manifest: "/manifest.json",
  icons: {
    icon: [
      { url: "/logos/mark.svg", type: "image/svg+xml" },
      { url: "/logos/icon-32.png", sizes: "32x32", type: "image/png" },
    ],
    apple: [{ url: "/logos/icon-192.png", sizes: "192x192" }],
  },
  openGraph: {
    title: "StorePilot",
    description: "Point of sale, inventory and reports for growing businesses.",
    images: [{ url: "/logos/og-image.png", width: 1200, height: 630 }],
    type: "website",
  },
  twitter: {
    card: "summary_large_image",
    title: "StorePilot",
    description: "Point of sale, inventory and reports for growing businesses.",
    images: ["/logos/og-image.png"],
  },
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "StorePilot",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  // The canvas in each theme. Follows the device until the page loads, then
  // useTheme keeps it matched to the user's own choice.
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6faf2" },
    { media: "(prefers-color-scheme: dark)", color: "#0b0d0b" },
  ],
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    // suppressHydrationWarning: the script below adds the theme class to this
    // element before React hydrates it. Applies to this element only.
    <html
      lang="en"
      className={`${urbanist.variable} ${geistMono.variable} ${displayFont.variable} h-full antialiased`}
      suppressHydrationWarning
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-full flex flex-col bg-background text-foreground">
        <QueryProvider>{children}</QueryProvider>
        <Toaster />
      </body>
    </html>
  );
}
