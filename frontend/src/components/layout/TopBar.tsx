import { ThemeToggle } from "@/components/layout/ThemeToggle";

export function TopBar() {
  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-black/5 px-4">
      <span className="text-sm font-semibold text-fg-primary">Enterprise Document QA</span>
      <ThemeToggle />
    </header>
  );
}
