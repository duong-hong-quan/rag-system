import type { Config } from "tailwindcss";

const mdColor = (token: string) => `rgb(var(--md-${token}) / <alpha-value>)`;

const config: Config = {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        canvas: "var(--bg-canvas)",
        "surface-raised": "var(--bg-surface-raised)",
        "fg-primary": "var(--fg-primary)",
        "fg-secondary": "var(--fg-secondary)",
        "fg-muted": "var(--fg-muted)",
        accent: "var(--accent)",
        "accent-subtle": "var(--accent-subtle)",
        success: "var(--success)",
        warning: "var(--warning)",
        danger: "var(--danger)",
        info: "var(--info)",
        "citation-highlight": "var(--citation-highlight)",

        // Material Design 3 Enterprise Tokens (Dynamic Light & Dark via RGB CSS variables)
        primary: mdColor("primary"),
        "on-primary": mdColor("on-primary"),
        "primary-container": mdColor("primary-container"),
        "on-primary-container": mdColor("on-primary-container"),
        "primary-fixed": mdColor("primary-fixed"),
        "primary-fixed-dim": mdColor("primary-fixed-dim"),
        "on-primary-fixed": mdColor("on-primary-fixed"),
        "on-primary-fixed-variant": mdColor("on-primary-fixed-variant"),

        secondary: mdColor("secondary"),
        "on-secondary": mdColor("on-secondary"),
        "secondary-container": mdColor("secondary-container"),
        "on-secondary-container": mdColor("on-secondary-container"),
        "secondary-fixed": mdColor("secondary-fixed"),
        "secondary-fixed-dim": mdColor("secondary-fixed-dim"),
        "on-secondary-fixed": mdColor("on-secondary-fixed"),
        "on-secondary-fixed-variant": mdColor("on-secondary-fixed-variant"),

        tertiary: mdColor("tertiary"),
        "on-tertiary": mdColor("on-tertiary"),
        "tertiary-container": mdColor("tertiary-container"),
        "on-tertiary-container": mdColor("on-tertiary-container"),
        "tertiary-fixed": mdColor("tertiary-fixed"),
        "tertiary-fixed-dim": mdColor("tertiary-fixed-dim"),
        "on-tertiary-fixed": mdColor("on-tertiary-fixed"),
        "on-tertiary-fixed-variant": mdColor("on-tertiary-fixed-variant"),

        error: mdColor("error"),
        "on-error": mdColor("on-error"),
        "error-container": mdColor("error-container"),
        "on-error-container": mdColor("on-error-container"),

        background: mdColor("background"),
        "on-background": mdColor("on-background"),
        surface: mdColor("surface"),
        "surface-dim": mdColor("surface-dim"),
        "surface-bright": mdColor("surface-bright"),
        "surface-container-lowest": mdColor("surface-container-lowest"),
        "surface-container-low": mdColor("surface-container-low"),
        "surface-container": mdColor("surface-container"),
        "surface-container-high": mdColor("surface-container-high"),
        "surface-container-highest": mdColor("surface-container-highest"),
        "surface-variant": mdColor("surface-variant"),
        "on-surface": mdColor("on-surface"),
        "on-surface-variant": mdColor("on-surface-variant"),
        outline: mdColor("outline"),
        "outline-variant": mdColor("outline-variant"),
        "surface-tint": mdColor("surface-tint"),
        "inverse-surface": mdColor("inverse-surface"),
        "inverse-on-surface": mdColor("inverse-on-surface"),
        "inverse-primary": mdColor("inverse-primary"),
      },
      spacing: {
        "0.1": "0.0625rem",
        "0.2": "0.125rem",
        "space-xs": "0.25rem",
        "space-sm": "0.5rem",
        "space-md": "1rem",
        "space-lg": "1.5rem",
        "space-xl": "2rem",
        gutter: "1rem",
        margin: "1.5rem",
      },
      borderRadius: {
        xs: "0.25rem",
        sm: "0.375rem",
        md: "0.5rem",
        lg: "0.5rem",      // 8px per AGENTS.md (buttons/inputs)
        xl: "0.75rem",     // 12px per AGENTS.md (cards)
        "2xl": "1rem",     // 16px per AGENTS.md (master frames)
        full: "9999px",    // True circle for avatars, dots, pills
        pill: "9999px",
      },
      boxShadow: {
        "2xs": "0 1px 2px 0 rgba(15, 23, 42, 0.04)",
        xs: "var(--shadow-sm)",
        sm: "var(--shadow-sm)",
        md: "var(--shadow-md)",
      },
      backdropBlur: {
        "2xs": "2px",
        xs: "4px",
      },
      keyframes: {
        fadeIn: {
          "0%": { opacity: "0", transform: "translateY(4px)" },
          "100%": { opacity: "1", transform: "translateY(0)" },
        },
      },
      animation: {
        fadeIn: "fadeIn 180ms cubic-bezier(0.16, 1, 0.3, 1) forwards",
      },
      transitionDuration: {
        fast: "var(--duration-fast)",
        base: "var(--duration-base)",
      },
      fontFamily: {
        sans: ["var(--font-sans)", "Inter", "sans-serif"],
        serif: ["var(--font-serif)"],
        mono: ["var(--font-mono)", "JetBrains Mono", "monospace"],
        "body-lg": ["Inter", "sans-serif"],
        "body-md": ["Inter", "sans-serif"],
        "body-sm": ["Inter", "sans-serif"],
        "headline-sm": ["Inter", "sans-serif"],
        "headline-md": ["Inter", "sans-serif"],
        "headline-lg": ["Inter", "sans-serif"],
        "headline-xl": ["Inter", "sans-serif"],
        "label-sm": ["Inter", "sans-serif"],
        "label-md": ["Inter", "sans-serif"],
        "code-sm": ["JetBrains Mono", "monospace"],
        "code-md": ["JetBrains Mono", "monospace"],
      },
    },
  },
  plugins: [],
};

export default config;
