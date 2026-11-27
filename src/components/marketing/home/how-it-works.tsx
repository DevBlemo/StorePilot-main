import Image from "next/image";
import {
  Package,
  QrCode,
  ReceiptText,
  Store,
  TrendingUp,
  Wallet,
  WifiOff,
} from "lucide-react";
import { BrandMark } from "@/components/brand/logo";
import {
  HorizontalCards,
  type HorizontalCard,
} from "@/components/marketing/horizontal-cards";

/* Illustration panels. Each fills its card's panel absolutely and is built
   from markup rather than artwork, so it themes with the page and costs one
   image at most. */

/* Animated source. `unoptimized` is load-bearing: the image optimizer
   re-encodes a GIF to a still frame, so routing these through it would
   silently drop the animation. */
function MediaPanel({ src }: { src: string }) {
  return (
    <>
      {/* These GIFs set a transparency flag but still paint an opaque white
          ground, so on a tinted panel they read as a white box. Filling the
          panel white first makes that ground disappear instead. */}
      <div aria-hidden className="absolute inset-0 bg-card" />
      <div className="absolute inset-0 flex items-center justify-center p-5 sm:p-8">
        <div className="relative aspect-square w-full max-w-105">
          <Image
            src={src}
            alt=""
            fill
            unoptimized
            sizes="(max-width: 768px) 320px, 487px"
            className="object-contain"
          />
        </div>
      </div>
    </>
  );
}

/* Queued sales, stacked so the two behind peek out from under the front one. */
function OfflineQueuePanel() {
  return (
    <div className="absolute inset-0 flex flex-col justify-center gap-2.5 p-6 sm:p-8">
      {["Sale · GH₵ 82.50", "Sale · GH₵ 1,420.00"].map((label) => (
        <div
          key={label}
          className="rounded-xl bg-foreground px-4 pt-3 text-background"
          style={{ height: 44 }}
        >
          <p className="truncate text-[13px] font-semibold">{label}</p>
        </div>
      ))}

      <div className="rounded-xl bg-foreground p-4 text-background">
        <p className="text-[13px] font-semibold">Sale · GH₵ 247.00</p>
        <p className="mt-2 text-[11px] leading-snug text-background/70">
          Osu branch · 3 items · MoMo. Held on the terminal until the network
          comes back.
        </p>

        <div className="mt-4 flex items-center gap-2 text-background/60">
          <ReceiptText className="h-3.5 w-3.5" />
          <Package className="h-3.5 w-3.5" />
          <TrendingUp className="h-3.5 w-3.5" />
          <QrCode className="h-3.5 w-3.5" />
        </div>

        <div className="mt-3 h-1 overflow-hidden rounded-full bg-background/20">
          <div className="h-full w-1/4 rounded-full bg-primary" />
        </div>
      </div>
    </div>
  );
}

/* Stock grid: the top rows are counted, the bottom rows still to go. */
const STOCK_CELLS = [
  "dot", "mark", "mark", "dot", "dot",
  "mark", "dot", "dot", "dot", "mark",
  "dot", "mark", "dot", "dot", "dot",
  "mark", "off", "off", "off", "off",
  "off", "off", "off", "off", "off",
] as const;

function StockGridPanel() {
  return (
    <div className="absolute inset-0 grid grid-cols-5 grid-rows-5 place-items-center p-7 sm:p-10">
      {STOCK_CELLS.map((cell, i) =>
        cell === "mark" ? (
          <BrandMark key={i} size={26} />
        ) : (
          <span
            key={i}
            className={
              "h-2 w-2 rounded-full " +
              (cell === "dot" ? "bg-primary" : "bg-foreground/20")
            }
          />
        )
      )}
    </div>
  );
}

/* One price: a single mark, held plainly. */
function FlatPricePanel() {
  return (
    <div className="absolute inset-0 flex items-center justify-center">
      <div
        aria-hidden
        className="absolute h-[46%] w-[46%] rounded-full bg-primary/10"
      />
      <BrandMark size={112} className="relative" />
    </div>
  );
}

const CARDS: readonly HorizontalCard[] = [
  {
    id: "terminal",
    icon: <Store className="h-5 w-5" />,
    title: "One terminal, every branch",
    description:
      "Checkout, stock and reports on the same device your staff already hold. Add a branch and it is on the same books the same day.",
    panel: <MediaPanel src="/images/videos/pos-1.png" />,
  },
  {
    id: "offline",
    icon: <WifiOff className="h-5 w-5" />,
    title: "Sells with the network down",
    description:
      "Sales are taken on the terminal and queued locally. When the connection returns they sync themselves, in order, with nothing retyped.",
      panel: <MediaPanel src="/images/videos/pos-screen.png" />,

  },
  {
    id: "stock",
    icon: <Package className="h-5 w-5" />,
    title: "Stock that counts itself",
    description:
      "Every sale moves the count. Low stock surfaces before it runs out, per branch, without anyone walking the shelves to check.",
    panel: <MediaPanel src="/images/videos/tablet.png" />,
    
    tint: "brand",
  },
  {
    id: "payments",
    icon: <Wallet className="h-5 w-5" />,
    title: "Takes what your customers carry",
    description:
      "Mobile money, cash and card settle into one ledger, so the day reconciles by payment method instead of by guesswork.",
    panel: <MediaPanel src="/images/videos/vftNlbdISO.gif" />,
    tint: "brand",
  },
  {
    id: "pricing",
    icon: <ReceiptText className="h-5 w-5" />,
    title: "One flat monthly price",
    description:
      "No setup fee and no per-terminal billing. Start on a plan that fits the shop you run now and move up when it grows.",
    panel: <FlatPricePanel />,
    tint: "brand",
  },
];

export function HowItWorks() {
  return (
    <HorizontalCards
      id="how-it-works"
      ariaLabel="How StorePilot works"
      cards={CARDS}
    />
  );
}
