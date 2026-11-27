/**
 * Appearance preference — shared by the blocking script in the root layout
 * (which has to run before first paint) and the useTheme hook. No React and
 * no "use client" here, so the server layout can import it.
 */

export type ThemePreference = "light" | "dark" | "system";
export type ResolvedTheme = "light" | "dark";

export const THEME_STORAGE_KEY = "sp-theme";
export const DARK_MEDIA_QUERY = "(prefers-color-scheme: dark)";

/**
 * Sets the class on <html> before the page paints, so a dark-mode user never
 * sees a flash of the light canvas. Storage can throw (blocked site data), in
 * which case the device setting decides.
 */
export const themeInitScript = `(function(){var t=null;try{t=localStorage.getItem(${JSON.stringify(
  THEME_STORAGE_KEY
)})}catch(e){}var d=t==="dark"||(t!=="light"&&matchMedia(${JSON.stringify(
  DARK_MEDIA_QUERY
)}).matches);document.documentElement.classList.toggle("dark",d)})()`;
