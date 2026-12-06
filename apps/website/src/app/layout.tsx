import type { Metadata } from 'next';
import './globals.css';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { SkipToContent } from '@/components/SkipToContent';

export const metadata: Metadata = {
  title: {
    default: 'Recurrsive — Engineering Intelligence Platform',
    template: '%s | Recurrsive',
  },
  description:
    'Recurrsive analyses TypeScript, JavaScript and Python repositories, including how they call language models, and turns what it finds into a short, ranked list of improvements, each with its evidence, confidence and effort. Re-analysis verifies the fix.',
  keywords: [
    'engineering intelligence',
    'software analysis',
    'code analysis',
    'AI platform',
    'engineering decisions',
    'technical debt',
    'knowledge graph',
  ],
  openGraph: {
    title: 'Recurrsive — Engineering Intelligence Platform',
    description:
      'Know what to fix next in a TypeScript, JavaScript or Python repository, with the evidence, and verify that the fix worked.',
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
    <html lang="en">
      <body>
        <SkipToContent />
        <Navbar />
        <main id="main-content">{children}</main>
        <Footer />
      </body>
    </html>
  );
}
