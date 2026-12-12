import type { Metadata } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { SkipToContent } from '@/components/SkipToContent';
import { SITE_URL } from '@/lib/site';

// Downloaded when the site is built and served from this origin: visiting the site contacts nobody else
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-jetbrains-mono' });

export const metadata: Metadata = {
  // Every page names its own address on this site as the canonical one, whatever host served it
  metadataBase: new URL(SITE_URL),
  alternates: { canonical: './' },
  title: {
    default: 'Recurrsive: engineering intelligence for your codebase',
    template: '%s | Recurrsive',
  },
  description:
    'Recurrsive analyses TypeScript, JavaScript and Python repositories, including how they call language models, and turns what it finds into a short, ranked list of improvements, each with its evidence, confidence and effort. A later analysis shows whether the rule still detects the pattern.',
  keywords: [
    'engineering intelligence',
    'software analysis',
    'code analysis',
    'engineering decisions',
    'technical debt',
    'knowledge graph',
  ],
  openGraph: {
    title: 'Recurrsive: engineering intelligence for your codebase',
    description:
      'Know what to fix next in a TypeScript, JavaScript or Python repository, with the evidence, and check what a later analysis detects.',
    type: 'website',
    locale: 'en_US',
    siteName: 'Recurrsive',
  },
  robots: {
    index: true,
    follow: true,
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`}>
      <body>
        <SkipToContent />
        <Navbar />
        <main id="main-content">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
