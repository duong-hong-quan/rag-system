import type { Metadata } from "next";
import type { ReactNode } from "react";
import { ThemeProvider } from "@/modules/shared/theme/ThemeProvider";
import { AntdProvider } from "@/modules/shared/theme/AntdProvider";
import "@/styles/globals.css";

export const metadata: Metadata = {
  title: "Enterprise Document QA",
  description: "Grounded, citation-verified question answering over private document corpora.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="vi" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <AntdProvider>{children}</AntdProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
