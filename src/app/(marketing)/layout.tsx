import { SiteHeader } from "@/components/marketing/site-header";
import { SiteFooter } from "@/components/marketing/site-footer";

export default function MarketingLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-foreground focus:px-3 focus:py-2 focus:text-sm focus:text-background"
      >
        Skip to content
      </a>
      <SiteHeader />
      {/* sp-main lets the stylesheet reserve the floating nav's height on
          pages that have no hero for it to sit over. See the `Marketing site
          navigation` block in globals.css. */}
      {/* data-theme-lock: this site is designed for a light page, whatever
          theme the visitor's device or account prefers. See globals.css. */}
      <main id="main" data-theme-lock="light" className="sp-main flex-1">
        {children}
      </main>
      <SiteFooter />
    </>
  );
}
