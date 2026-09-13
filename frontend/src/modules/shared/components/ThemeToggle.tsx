"use client";

import { useTheme } from "@/lib/theme/ThemeProvider";
import type { ThemeMode } from "@/lib/theme/tokens";

const OPTIONS: { value: ThemeMode; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  return (
    <div className="flex gap-1 rounded-pill bg-surface-raised p-1 text-xs">
      {OPTIONS.map((option) => (
        <button
          key={option.value}
          onClick={() => setTheme(option.value)}
          className={`rounded-pill px-2 py-1 transition-fast ${
            theme === option.value ? "bg-surface text-fg-primary shadow-sm" : "text-fg-muted"
          }`}
          aria-pressed={theme === option.value}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}
