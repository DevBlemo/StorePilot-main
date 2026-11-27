"use client";

import { useSyncExternalStore } from "react";
import {
  DARK_MEDIA_QUERY,
  THEME_STORAGE_KEY,
  type ResolvedTheme,
  type ThemePreference,
} from "@/lib/theme/config";

/**
 * The appearance preference, kept outside React so every switcher on the page
 * shares one value. The <html> class is changed here, at the moment the
 * preference or the device changes, and never from a render or an effect, so
 * hydration can't briefly undo what the blocking script in the root layout
 * already set.
 *
 * The root Toaster subscribes on every page, which is what keeps the listeners
 * below alive even on a screen with no switcher on it.
 */

let preference: ThemePreference | null = null;
const subscribers = new Set<() => void>();

function isPreference(value: string | null): value is ThemePreference {
  return value === "light" || value === "dark" || value === "system";
}

function readStored(): ThemePreference {
  try {
    const stored = localStorage.getItem(THEME_STORAGE_KEY);
    return isPreference(stored) ? stored : "system";
  } catch {
    return "system";
  }
}

function getPreference(): ThemePreference {
  preference ??= readStored();
  return preference;
}

function resolve(value: ThemePreference): ResolvedTheme {
  if (value !== "system") return value;
  return window.matchMedia(DARK_MEDIA_QUERY).matches ? "dark" : "light";
}

/** Browser chrome (mobile address bar, PWA title bar) follows the canvas. */
function syncBrowserChrome() {
  const canvas = getComputedStyle(document.documentElement)
    .getPropertyValue("--background")
    .trim();
  if (!canvas) return;
  document
    .querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')
    .forEach((meta) => {
      meta.content = canvas;
    });
}

function applyToDocument(next: ResolvedTheme) {
  const root = document.documentElement;
  if (root.classList.contains("dark") !== (next === "dark")) {
    // Without this, everything with a transition-colors fades at its own speed
    // and the page visibly changes in patches. The forced style read commits
    // the new colours while transitions are still off.
    const freeze = document.createElement("style");
    freeze.textContent = "*,*::before,*::after{transition:none!important}";
    document.head.appendChild(freeze);
    root.classList.toggle("dark", next === "dark");
    void getComputedStyle(root).color;
    setTimeout(() => freeze.remove(), 1);
  }
  syncBrowserChrome();
}

function update(next: ThemePreference) {
  preference = next;
  applyToDocument(resolve(next));
  subscribers.forEach((notify) => notify());
}

function onStorage(event: StorageEvent) {
  // A null key means the whole store was cleared.
  if (event.key === THEME_STORAGE_KEY || event.key === null) update(readStored());
}

function onDeviceChange() {
  update(getPreference());
}

function subscribe(notify: () => void) {
  const media = window.matchMedia(DARK_MEDIA_QUERY);
  if (subscribers.size === 0) {
    window.addEventListener("storage", onStorage);
    media.addEventListener("change", onDeviceChange);
    syncBrowserChrome();
  }
  subscribers.add(notify);
  return () => {
    subscribers.delete(notify);
    if (subscribers.size === 0) {
      window.removeEventListener("storage", onStorage);
      media.removeEventListener("change", onDeviceChange);
    }
  };
}

function getResolved(): ResolvedTheme {
  return resolve(getPreference());
}

function setTheme(next: ThemePreference) {
  try {
    localStorage.setItem(THEME_STORAGE_KEY, next);
  } catch {
    // Blocked storage: the choice still applies until the page is closed.
  }
  update(next);
}

export function useTheme() {
  // The server can't know the preference, so the first client render matches
  // it and React corrects to the real value before anything is painted.
  const theme = useSyncExternalStore<ThemePreference>(
    subscribe,
    getPreference,
    () => "system"
  );
  const resolvedTheme = useSyncExternalStore<ResolvedTheme>(
    subscribe,
    getResolved,
    () => "light"
  );
  return { theme, resolvedTheme, setTheme };
}
