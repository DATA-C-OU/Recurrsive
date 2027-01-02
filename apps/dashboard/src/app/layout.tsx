export const dynamic = 'force-dynamic';

import type { Metadata, Viewport } from "next";
import { headers } from "next/headers";
import { Inter } from "next/font/google";
import "./globals.css";
import { AskPanel } from "@/components/ask/panel";
import Sidebar from "@/components/sidebar";
import { Providers } from "@/components/providers";
import { THEME_SCRIPT } from "../../../../packages/brand/theme";
import { PRODUCT } from '@/lib/product';
import { buildCommit } from '@/proxy';

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

// No title here: each page renders its own (components/tab-title.tsx), and a second one would be written over it
export const metadata: Metadata = {
  description:
    "What to fix first in your code, with the evidence, and a check that the fix landed.",
  openGraph: {
    title: `${PRODUCT.name} Dashboard`,
    description:
      "Ranked opportunities, source evidence and tracked outcomes for your codebase.",
    type: "website",
    siteName: PRODUCT.name,
  },
};

export const viewport: Viewport = {
  // The light canvas; the page sets it to its own once a theme is chosen (packages/brand/theme.ts)
  themeColor: "#f9fafb",
  width: "device-width",
  initialScale: 1,
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // The policy runs only scripts that carry this response's nonce (src/proxy.ts)
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    // The theme a person chose is on <html> before React reads it: that one attribute is the browser's to say
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body className="bg-canvas font-sans text-ink">
        <Providers personal={process.env[PRODUCT.setting('PERSONAL')] === '1'} commit={buildCommit()}>
          <a href="#main-content" className="skip-nav">
            Skip to main content
          </a>
          <div className="flex min-h-screen">
            <Sidebar />
            <main id="main-content" className="min-w-0 flex-1">
              {children}
            </main>
            <AskPanel />
          </div>
        </Providers>
      </body>
    </html>
  );
}

