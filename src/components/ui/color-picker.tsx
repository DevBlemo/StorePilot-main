"use client";

import * as React from "react";
import { Pipette } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils/cn";

/**
 * A colour wheel for picking any colour.
 * ─────────────────────────────────────────────────────────────────────────────
 * The swatch opens a wheel: around the edge is hue, from the centre outwards
 * is strength (white in the middle, full colour at the rim), and the slider
 * under it sets brightness. Drag anywhere on the wheel or slider; the colour
 * updates live, so whatever preview sits beside it moves with the pointer.
 *
 * Drawn with CSS gradients rather than a canvas: a conic gradient for hue, a
 * radial white-to-clear for strength, and a black layer whose opacity is the
 * brightness. Each layer is exactly the HSV maths, so the dot sits on the
 * colour you see under it.
 *
 * The working colour is kept as HSV, not hex: at white or black the hue is
 * lost in hex, and rebuilding it from hex would snap the dot back to red
 * every time someone dragged through grey.
 */

type Hsv = { h: number; s: number; v: number };

const HEX_RE = /^#[0-9a-f]{6}$/i;

function clamp(n: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, n));
}

export function hexToHsv(hex: string): Hsv {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
    if (h < 0) h += 360;
  }
  return { h, s: max ? d / max : 0, v: max };
}

export function hsvToHex({ h, s, v }: Hsv): string {
  const f = (n: number) => {
    const k = (n + h / 60) % 6;
    return v - v * s * Math.max(0, Math.min(k, 4 - k, 1));
  };
  return (
    "#" +
    [f(5), f(3), f(1)]
      .map((c) => Math.round(c * 255).toString(16).padStart(2, "0"))
      .join("")
  );
}

/* ── The wheel and slider, usable on their own ───────────────────────────── */

export function ColorWheel({
  value,
  onChange,
  size = 208,
}: {
  value: string;
  onChange: (hex: string) => void;
  size?: number;
}) {
  const valid = HEX_RE.test(value);
  const [hsv, setHsv] = React.useState<Hsv>(() => hexToHsv(valid ? value : "#96ca2d"));
  // Follow the value when it changes from outside (a preset, the hex box),
  // but not when it is just our own last output coming back.
  const [lastOut, setLastOut] = React.useState(value.toLowerCase());
  if (valid && value.toLowerCase() !== lastOut) {
    setLastOut(value.toLowerCase());
    setHsv(hexToHsv(value));
  }

  function commit(next: Hsv) {
    setHsv(next);
    const hex = hsvToHex(next);
    setLastOut(hex);
    onChange(hex);
  }

  const wheelRef = React.useRef<HTMLDivElement>(null);
  function fromPointer(e: React.PointerEvent) {
    const box = wheelRef.current?.getBoundingClientRect();
    if (!box) return;
    const dx = e.clientX - (box.left + box.width / 2);
    const dy = e.clientY - (box.top + box.height / 2);
    // Clockwise from the top, which is where the conic gradient starts.
    let h = (Math.atan2(dx, -dy) * 180) / Math.PI;
    if (h < 0) h += 360;
    const s = clamp(Math.hypot(dx, dy) / (box.width / 2), 0, 1);
    commit({ ...hsv, h, s });
  }

  const radius = size / 2;
  const angle = (hsv.h * Math.PI) / 180;
  const dotX = radius + Math.sin(angle) * hsv.s * radius;
  const dotY = radius - Math.cos(angle) * hsv.s * radius;
  const current = hsvToHex(hsv);
  const fullBright = hsvToHex({ ...hsv, v: 1 });

  return (
    <div className="space-y-4">
      <div
        ref={wheelRef}
        role="slider"
        tabIndex={0}
        aria-label="Colour wheel. Left and right change the colour, up and down change its strength."
        aria-valuetext={current}
        aria-valuenow={Math.round(hsv.h)}
        aria-valuemin={0}
        aria-valuemax={360}
        className="relative mx-auto cursor-crosshair touch-none select-none rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        style={{ width: size, height: size }}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          fromPointer(e);
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) fromPointer(e);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 10 : 2;
          const map: Record<string, Hsv> = {
            ArrowLeft: { ...hsv, h: (hsv.h - step + 360) % 360 },
            ArrowRight: { ...hsv, h: (hsv.h + step) % 360 },
            ArrowUp: { ...hsv, s: clamp(hsv.s + step / 100, 0, 1) },
            ArrowDown: { ...hsv, s: clamp(hsv.s - step / 100, 0, 1) },
          };
          if (map[e.key]) {
            e.preventDefault();
            commit(map[e.key]);
          }
        }}
      >
        <div
          className="absolute inset-0 rounded-full"
          style={{
            background:
              "radial-gradient(circle closest-side, #fff, rgba(255,255,255,0)), conic-gradient(from 0deg, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
          }}
        />
        {/* Brightness: black over the wheel, as strong as the colour is dark. */}
        <div
          className="pointer-events-none absolute inset-0 rounded-full bg-black"
          style={{ opacity: 1 - hsv.v }}
        />
        <div className="pointer-events-none absolute inset-0 rounded-full ring-1 ring-inset ring-black/10" />
        <span
          className="pointer-events-none absolute h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-white shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_6px_rgba(0,0,0,0.35)]"
          style={{ left: dotX, top: dotY, backgroundColor: current }}
        />
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-xs text-muted-foreground">
          <span>Brightness</span>
          <span className="tabular-nums">{Math.round(hsv.v * 100)}%</span>
        </div>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(hsv.v * 100)}
          onChange={(e) => commit({ ...hsv, v: Number(e.target.value) / 100 })}
          aria-label="Brightness"
          className={cn(
            "h-3 w-full cursor-pointer appearance-none rounded-full outline-none",
            "focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
            "[&::-webkit-slider-thumb]:h-5 [&::-webkit-slider-thumb]:w-5 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-[3px] [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(0,0,0,0.35),0_2px_6px_rgba(0,0,0,0.35)]",
            "[&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-[3px] [&::-moz-range-thumb]:border-white [&::-moz-range-thumb]:bg-transparent"
          )}
          style={{ background: `linear-gradient(to right, #000, ${fullBright})` }}
        />
      </div>
    </div>
  );
}

/* ── Swatch + popover + hex box: the field forms use ─────────────────────── */

type EyeDropperCtor = new () => { open: () => Promise<{ sRGBHex: string }> };

export function ColorPicker({
  value,
  onChange,
  label = "Colour",
  className,
}: {
  value: string;
  onChange: (hex: string) => void;
  label?: string;
  className?: string;
}) {
  const valid = HEX_RE.test(value);
  const [draft, setDraft] = React.useState(value);
  const [lastValue, setLastValue] = React.useState(value);
  if (value !== lastValue) {
    setLastValue(value);
    setDraft(value);
  }
  const [canEyedrop] = React.useState(
    () => typeof window !== "undefined" && "EyeDropper" in window
  );

  function typeHex(raw: string) {
    let next = raw.trim();
    if (next && !next.startsWith("#")) next = `#${next}`;
    setDraft(next);
    if (HEX_RE.test(next)) onChange(next.toLowerCase());
  }

  async function eyedrop() {
    try {
      const Ctor = (window as unknown as { EyeDropper: EyeDropperCtor }).EyeDropper;
      const { sRGBHex } = await new Ctor().open();
      if (HEX_RE.test(sRGBHex)) onChange(sRGBHex.toLowerCase());
    } catch {
      // Escape pressed: nothing to do.
    }
  }

  return (
    <div className={cn("flex gap-2", className)}>
      <Popover>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label={`Open ${label.toLowerCase()} wheel`}
            className="flex h-10 w-14 shrink-0 items-center justify-center rounded-md border border-input bg-background p-1 transition-shadow hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              className="h-full w-full rounded-sm ring-1 ring-inset ring-black/10"
              style={{
                background: valid
                  ? value
                  : "conic-gradient(#f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)",
              }}
            />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-[260px] space-y-3">
          <ColorWheel value={valid ? value : "#96ca2d"} onChange={onChange} />
          <div className="flex items-center gap-2">
            <span
              className="h-9 w-9 shrink-0 rounded-md ring-1 ring-inset ring-black/10"
              style={{ backgroundColor: valid ? value : "transparent" }}
            />
            <Input
              aria-label={`${label} hex code`}
              value={draft}
              onChange={(e) => typeHex(e.target.value)}
              className="h-9 font-mono"
              maxLength={7}
            />
            {canEyedrop && (
              <button
                type="button"
                onClick={eyedrop}
                aria-label="Pick a colour from the screen"
                title="Pick a colour from the screen"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-input text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <Pipette className="h-4 w-4" />
              </button>
            )}
          </div>
        </PopoverContent>
      </Popover>
      <Input
        aria-label={`${label} hex code`}
        value={draft}
        onChange={(e) => typeHex(e.target.value)}
        placeholder="#96ca2d"
        maxLength={7}
        className={cn("font-mono", draft && !HEX_RE.test(draft) && "border-destructive")}
      />
    </div>
  );
}
