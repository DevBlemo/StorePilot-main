"use client";

import * as React from "react";
import * as SelectPrimitive from "@radix-ui/react-select";
import { Check, ChevronDown, ChevronUp, Search } from "lucide-react";
import { cn } from "@/lib/utils/cn";

const Select = SelectPrimitive.Root;
const SelectGroup = SelectPrimitive.Group;
const SelectValue = SelectPrimitive.Value;

const SelectTrigger = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Trigger>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Trigger>
>(({ className, children, ...props }, ref) => (
  <SelectPrimitive.Trigger
    ref={ref}
    className={cn(
      "flex h-10 w-full items-center justify-between rounded-md border border-input bg-card px-3 py-2 text-sm transition-[border-color,box-shadow] duration-150 placeholder:text-muted-foreground focus:outline-none focus:border-primary focus:ring-[3px] focus:ring-primary/15 disabled:cursor-not-allowed disabled:opacity-50 [&>span]:line-clamp-1",
      className
    )}
    {...props}
  >
    {children}
    <SelectPrimitive.Icon asChild>
      <ChevronDown className="h-4 w-4 opacity-50" />
    </SelectPrimitive.Icon>
  </SelectPrimitive.Trigger>
));
SelectTrigger.displayName = SelectPrimitive.Trigger.displayName;

const SelectScrollUpButton = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.ScrollUpButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollUpButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollUpButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronUp className="h-4 w-4" />
  </SelectPrimitive.ScrollUpButton>
));
SelectScrollUpButton.displayName = SelectPrimitive.ScrollUpButton.displayName;

const SelectScrollDownButton = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.ScrollDownButton>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.ScrollDownButton>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.ScrollDownButton
    ref={ref}
    className={cn(
      "flex cursor-default items-center justify-center py-1",
      className
    )}
    {...props}
  >
    <ChevronDown className="h-4 w-4" />
  </SelectPrimitive.ScrollDownButton>
));
SelectScrollDownButton.displayName =
  SelectPrimitive.ScrollDownButton.displayName;

/* ── Type to search ────────────────────────────────────────────────────
 * Every dropdown with more than SEARCH_FROM options gets a search box, so a
 * long product or customer list never has to be scrolled. Built into the
 * shared Select so all of them get it at once.
 *
 * Filtered-out options stay mounted (hidden), because the trigger shows the
 * selected option's text from the option itself, and Radix's arrow keys
 * already skip anything that can't take focus.
 */
const SEARCH_FROM = 8;

const SelectSearchContext = React.createContext<string>("");

/** The visible text of an option: a plain string, or the strings inside it. */
function nodeText(node: React.ReactNode): string {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(nodeText).join(" ");
  if (React.isValidElement<{ children?: React.ReactNode }>(node)) {
    return nodeText(node.props.children);
  }
  return "";
}

function normalise(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

/**
 * Lives inside Radix's Content, which mounts it fresh each time the list
 * opens, so the search starts empty every time.
 */
function SearchableViewport({
  className,
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const [query, setQuery] = React.useState("");
  const [optionCount, setOptionCount] = React.useState(0);
  const [visibleCount, setVisibleCount] = React.useState(0);
  const viewportRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

  React.useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    setOptionCount(el.querySelectorAll('[role="option"]').length);
    setVisibleCount(el.querySelectorAll('[role="option"]:not([hidden])').length);
  }, [children, query]);

  const searchable = optionCount >= SEARCH_FROM;

  function firstVisibleOption(): HTMLElement | null {
    return (
      viewportRef.current?.querySelector<HTMLElement>(
        '[role="option"]:not([hidden]):not([data-disabled])'
      ) ?? null
    );
  }

  return (
    <div
      className="contents"
      // Typing while an option has focus goes into the search box instead of
      // Radix's jump-to-letter. Capture phase, so Radix never sees the key.
      onKeyDownCapture={(e) => {
        if (!searchable || e.target === inputRef.current) return;
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.stopPropagation();
          inputRef.current?.focus();
        } else if (e.key === "Backspace") {
          e.stopPropagation();
          inputRef.current?.focus();
        }
      }}
    >
      {searchable && (
        <div className="flex shrink-0 items-center gap-2 border-b border-border px-3">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Type to search"
            aria-label="Search options"
            autoComplete="off"
            className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            // The global text-field halo (globals.css) would draw a box inside
            // the list; the search row is already the focused area.
            style={{ boxShadow: "none", border: "none" }}
            onKeyDown={(e) => {
              if (e.key === "Escape" || e.key === "Tab") return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                e.stopPropagation();
                firstVisibleOption()?.focus();
                return;
              }
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                // Pick the top match, the way a search box should.
                const option = firstVisibleOption();
                option?.focus();
                option?.dispatchEvent(
                  new KeyboardEvent("keydown", { key: "Enter", bubbles: true })
                );
                return;
              }
              // Everything else is typing: keep it away from Radix.
              e.stopPropagation();
            }}
          />
        </div>
      )}
      <SelectSearchContext.Provider value={searchable ? normalise(query) : ""}>
        <SelectPrimitive.Viewport ref={viewportRef} className={className}>
          {children}
          {searchable && visibleCount === 0 && (
            <p className="px-2 py-6 text-center text-sm text-muted-foreground">
              No matches
            </p>
          )}
        </SelectPrimitive.Viewport>
      </SelectSearchContext.Provider>
    </div>
  );
}

const SelectContent = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Content>
>(({ className, children, position = "popper", ...props }, ref) => (
  <SelectPrimitive.Portal>
    <SelectPrimitive.Content
      ref={ref}
      className={cn(
        "relative z-50 max-h-96 min-w-[8rem] overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-sm data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        position === "popper" &&
          "data-[side=bottom]:translate-y-1 data-[side=left]:-translate-x-1 data-[side=right]:translate-x-1 data-[side=top]:-translate-y-1",
        className
      )}
      position={position}
      {...props}
    >
      <SearchableViewport
        className={cn(
          "p-1",
          position === "popper" &&
            "h-[var(--radix-select-trigger-height)] w-full min-w-[var(--radix-select-trigger-width)]"
        )}
      >
        {children}
      </SearchableViewport>
    </SelectPrimitive.Content>
  </SelectPrimitive.Portal>
));
SelectContent.displayName = SelectPrimitive.Content.displayName;

const SelectLabel = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Label>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Label>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Label
    ref={ref}
    className={cn("py-1.5 pl-8 pr-2 text-sm font-semibold", className)}
    {...props}
  />
));
SelectLabel.displayName = SelectPrimitive.Label.displayName;

const SelectItem = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Item>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Item>
>(({ className, children, ...props }, ref) => {
  const query = React.useContext(SelectSearchContext);
  const hidden =
    query !== "" && !normalise(props.textValue ?? nodeText(children)).includes(query);
  return (
  <SelectPrimitive.Item
    ref={ref}
    hidden={hidden}
    className={cn(
      "relative flex w-full cursor-default select-none items-center rounded-md py-2 pl-8 pr-2 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-disabled:pointer-events-none data-disabled:opacity-50",
      className
    )}
    {...props}
  >
    <span className="absolute left-2 flex h-3.5 w-3.5 items-center justify-center">
      <SelectPrimitive.ItemIndicator>
        <Check className="h-4 w-4" />
      </SelectPrimitive.ItemIndicator>
    </span>
    <SelectPrimitive.ItemText>{children}</SelectPrimitive.ItemText>
  </SelectPrimitive.Item>
  );
});
SelectItem.displayName = SelectPrimitive.Item.displayName;

const SelectSeparator = React.forwardRef<
  React.ComponentRef<typeof SelectPrimitive.Separator>,
  React.ComponentPropsWithoutRef<typeof SelectPrimitive.Separator>
>(({ className, ...props }, ref) => (
  <SelectPrimitive.Separator
    ref={ref}
    className={cn("-mx-1 my-1 h-px bg-muted", className)}
    {...props}
  />
));
SelectSeparator.displayName = SelectPrimitive.Separator.displayName;

export {
  Select,
  SelectGroup,
  SelectValue,
  SelectTrigger,
  SelectContent,
  SelectLabel,
  SelectItem,
  SelectSeparator,
  SelectScrollUpButton,
  SelectScrollDownButton,
};
