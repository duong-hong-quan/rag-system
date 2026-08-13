"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ThemeToggle } from "@/components/layout/ThemeToggle";

const NAV_LINKS = [
  { href: "/", label: "Chat" },
  { href: "/ingest", label: "Import document" },
];

export function TopBar() {
  const pathname = usePathname();

  return (
    <header className="flex h-14 shrink-0 items-center justify-between border-b border-black/5 px-4">
      <div className="flex items-center gap-6">
        <span className="text-sm font-semibold text-fg-primary">Enterprise Document QA</span>
        <nav className="flex gap-4">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={
                pathname === link.href
                  ? "text-sm font-medium text-accent"
                  : "text-sm text-fg-secondary hover:text-fg-primary"
              }
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
      <ThemeToggle />
    </header>
  );
}
