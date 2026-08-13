import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/lib/theme/ThemeProvider";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: "Enterprise Document QA",
  description: "Grounded, citation-verified question answering over private document corpora.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
