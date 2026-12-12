export const dynamic = 'force-dynamic';

import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import Sidebar from "@/components/sidebar";
import { Providers } from "@/components/providers";

const inter = Inter({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-inter",
});

export const metadata: Metadata = {
  title: "Recurrsive: engineering intelligence for your codebase",
  description:
    "Know what to fix next in your repository, with the evidence, and check what a later analysis detects.",
  openGraph: {
    title: "Recurrsive Dashboard",
    description:
      "Ranked opportunities, source evidence and tracked outcomes for your codebase.",
    type: "website",
    siteName: "Recurrsive",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0f15",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`dark ${inter.variable}`}>
      <body className="bg-base text-text-primary font-sans">
        <Providers>
          <a href="#main-content" className="skip-nav">
            Skip to main content
          </a>
          <div className="flex min-h-screen">
            <Sidebar />
            <main id="main-content" className="flex-1 min-w-0 overflow-y-auto">
              {children}
            </main>
          </div>
        </Providers>
      </body>
    </html>
  );
}

