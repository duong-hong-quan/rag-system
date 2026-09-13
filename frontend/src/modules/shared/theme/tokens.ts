/**
 * Mirrors styles/tokens.css for JS-side consumers (e.g. a chart/badge that
 * needs a color value in TS rather than CSS). Keep these two files in sync
 * manually — there are few enough tokens that generating this from CSS
 * isn't worth the build-step complexity yet.
 */

export const colorTokens = {
  citationHighlight: "var(--citation-highlight)",
  accent: "var(--accent)",
  accentSubtle: "var(--accent-subtle)",
  success: "var(--success)",
  warning: "var(--warning)",
  danger: "var(--danger)",
  info: "var(--info)",
} as const;

export type ThemeMode = "light" | "dark" | "system";
