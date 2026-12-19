import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@/styles/main.scss";
import { AppProviders } from "@/lib/client";
import { AppShell } from "@/components/shell";

export const metadata: Metadata = { title: "Translation Audit", description: "Multilingual website translation & content audit tool" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppProviders>
          <AppShell>{children}</AppShell>
        </AppProviders>
      </body>
    </html>
  );
}
