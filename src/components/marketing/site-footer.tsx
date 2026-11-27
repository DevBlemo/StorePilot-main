import Link from "next/link";
import { MapPin, Mail, Phone } from "lucide-react";
import { BrandMark } from "@/components/brand/logo";

/* Site footer — one brand-green field. Top: brand lockup, blurb, contact
   details and socials beside four columns of site navigation. Then the
   hairline rule, the meta row (copyright left, legal links right), and the
   wordmark set gigantic — wider than the viewport and bleeding off the
   bottom edge. Styles in globals.css (.mkt-footer). */

const groups: { title: string; links: { label: string; href: string }[] }[] = [
  {
    title: "Product",
    links: [
      { label: "Features", href: "/features" },
      { label: "Modules", href: "/modules" },
      { label: "Integrations", href: "/integrations" },
      { label: "Pricing", href: "/pricing" },
      { label: "What's new", href: "/changelog" },
    ],
  },
  {
    title: "Solutions",
    links: [
      { label: "Retail", href: "/industries/retail" },
      { label: "Pharmacy", href: "/industries/pharmacy" },
      { label: "Restaurant", href: "/industries/restaurant" },
      { label: "Supermarket", href: "/industries/supermarket" },
      { label: "Multi-branch", href: "/industries/multi-branch" },
    ],
  },
  {
    title: "Company",
    links: [
      { label: "About", href: "/about" },
      { label: "Customers", href: "/case-studies" },
      { label: "Blog", href: "/blog" },
      { label: "Careers", href: "/careers" },
      { label: "Contact", href: "/contact" },
    ],
  },
  {
    title: "Resources",
    links: [
      { label: "Documentation", href: "/docs" },
      { label: "Get started", href: "/get-started" },
      { label: "Help center", href: "/help" },
      { label: "Status", href: "/status" },
      { label: "FAQ", href: "/faq" },
    ],
  },
];

const socials: { label: string; href: string; icon: React.ReactNode }[] = [
  {
    label: "X",
    href: "https://x.com/storepilot",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
        <path d="M18.244 3H21l-6.52 7.45L22.5 21h-6.84l-5.36-6.97L4.2 21H1.44l6.97-7.96L1.5 3h6.92l4.83 6.36L18.244 3Zm-1.2 16.2h1.86L7.05 4.7H5.07l11.974 14.5Z" />
      </svg>
    ),
  },
  {
    label: "LinkedIn",
    href: "https://linkedin.com/company/storepilot",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
        <path d="M4.98 3.5C4.98 4.88 3.86 6 2.5 6S0 4.88 0 3.5 1.14 1 2.5 1s2.48 1.12 2.48 2.5ZM.25 8h4.5v15H.25V8Zm7.5 0h4.32v2.05h.06c.6-1.14 2.07-2.34 4.27-2.34 4.57 0 5.42 3 5.42 6.9V23h-4.5v-6.36c0-1.52-.03-3.48-2.12-3.48-2.13 0-2.46 1.66-2.46 3.37V23h-4.5V8Z" />
      </svg>
    ),
  },
  {
    label: "YouTube",
    href: "https://youtube.com/@storepilot",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
        <path d="M23.5 6.2a3 3 0 0 0-2.1-2.1C19.5 3.5 12 3.5 12 3.5s-7.5 0-9.4.6A3 3 0 0 0 .5 6.2 31.4 31.4 0 0 0 0 12a31.4 31.4 0 0 0 .5 5.8 3 3 0 0 0 2.1 2.1c1.9.6 9.4.6 9.4.6s7.5 0 9.4-.6a3 3 0 0 0 2.1-2.1A31.4 31.4 0 0 0 24 12a31.4 31.4 0 0 0-.5-5.8ZM9.6 15.6V8.4l6.3 3.6-6.3 3.6Z" />
      </svg>
    ),
  },
  {
    label: "Instagram",
    href: "https://instagram.com/storepilot",
    icon: (
      <svg viewBox="0 0 24 24" fill="currentColor" className="h-4 w-4">
        <path d="M12 2.2c3.2 0 3.6 0 4.85.07 1.17.05 1.8.25 2.23.41.56.22.96.48 1.38.9.42.42.68.82.9 1.38.16.42.36 1.06.41 2.23.06 1.26.07 1.64.07 4.85s0 3.6-.07 4.85c-.05 1.17-.25 1.8-.41 2.23a3.7 3.7 0 0 1-.9 1.38c-.42.42-.82.68-1.38.9-.42.16-1.06.36-2.23.41-1.26.06-1.64.07-4.85.07s-3.6 0-4.85-.07c-1.17-.05-1.8-.25-2.23-.41a3.7 3.7 0 0 1-1.38-.9 3.7 3.7 0 0 1-.9-1.38c-.16-.42-.36-1.06-.41-2.23C2.2 15.6 2.2 15.2 2.2 12s0-3.6.07-4.85c.05-1.17.25-1.8.41-2.23.22-.56.48-.96.9-1.38.42-.42.82-.68 1.38-.9.42-.16 1.06-.36 2.23-.41C8.4 2.2 8.8 2.2 12 2.2Zm0 1.8c-3.15 0-3.52 0-4.76.07-1.08.05-1.66.23-2.05.38-.51.2-.88.44-1.26.82-.38.38-.62.75-.82 1.26-.15.39-.33.97-.38 2.05C2.66 9.82 2.65 10.2 2.65 12s0 3.52.08 4.76c.05 1.08.23 1.66.38 2.05.2.51.44.88.82 1.26.38.38.75.62 1.26.82.39.15.97.33 2.05.38 1.24.07 1.61.08 4.76.08s3.52 0 4.76-.08c1.08-.05 1.66-.23 2.05-.38.51-.2.88-.44 1.26-.82.38-.38.62-.75.82-1.26.15-.39.33-.97.38-2.05.07-1.24.08-1.61.08-4.76s0-3.52-.08-4.76c-.05-1.08-.23-1.66-.38-2.05-.2-.51-.44-.88-.82-1.26a3.4 3.4 0 0 0-1.26-.82c-.39-.15-.97-.33-2.05-.38C15.52 4 15.15 4 12 4Zm0 3.1a4.9 4.9 0 1 1 0 9.8 4.9 4.9 0 0 1 0-9.8Zm0 1.8a3.1 3.1 0 1 0 0 6.2 3.1 3.1 0 0 0 0-6.2Zm5.1-2.98a1.14 1.14 0 1 1 0 2.28 1.14 1.14 0 0 1 0-2.28Z" />
      </svg>
    ),
  },
];

export function SiteFooter() {
  return (
    <footer className="mkt-footer">
      <div className="mkt-footer__inner">
        <div className="mkt-footer__top">
          <div className="mkt-footer__brand">
            <span className="mkt-footer__lockup">
              <BrandMark size={34} />
              StorePilot
            </span>
            <p className="mkt-footer__blurb">
              The enterprise-grade point of sale platform built for African
              businesses. Offline-first, multi-branch, and ready for the way
              your storefront actually runs.
            </p>
            <address className="mkt-footer__contact">
              {/* TODO: replace with the real support line before launch. */}
              <a href="tel:+233572055869">
                <Phone aria-hidden className="h-4 w-4" />
                +233 572 055 869
              </a>
              <a href="mailto:sales@storepilot.com">
                <Mail aria-hidden className="h-4 w-4" />
                sales@storepilot.com
              </a>
              <span>
                <MapPin aria-hidden className="h-4 w-4" />
                Accra, Ghana
              </span>
            </address>
            <div className="mkt-footer__socials">
              {socials.map((s) => (
                <a
                  key={s.label}
                  href={s.href}
                  aria-label={s.label}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {s.icon}
                </a>
              ))}
            </div>
          </div>

          <nav aria-label="Footer" className="mkt-footer__nav">
            {groups.map((g) => (
              <div key={g.title}>
                <h3>{g.title}</h3>
                <ul>
                  {g.links.map((l) => (
                    <li key={l.href}>
                      <Link href={l.href}>{l.label}</Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
        </div>

        <div className="mkt-footer__meta">
          <p>
            &copy; {new Date().getFullYear()} StorePilot. All rights reserved.
          </p>
          <nav aria-label="Legal" className="mkt-footer__links">
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
            <Link href="/security">Security</Link>
          </nav>
        </div>
      </div>
      <div className="mkt-footer__word-wrap" aria-hidden="true">
        <span className="mkt-footer__word">storepilot</span>
      </div>
    </footer>
  );
}
