import type { Metadata, Viewport } from 'next';
import { Inter, JetBrains_Mono } from 'next/font/google';
import './globals.css';
import { Navbar } from '@/components/Navbar';
import { Footer } from '@/components/Footer';
import { CopyCode } from '@/components/CopyCode';
import { THEME_SCRIPT } from '../../../../packages/brand/theme';
import { PRODUCT } from '@/lib/product';

// Downloaded when the site is built and served from this origin: visiting the site contacts nobody else
const inter = Inter({ subsets: ['latin'], display: 'swap', variable: '--font-inter' });
const jetbrainsMono = JetBrains_Mono({ subsets: ['latin'], display: 'swap', variable: '--font-jetbrains-mono' });

export const metadata: Metadata = {
  // Every page names its own address on this site as the canonical one, whatever host served it
  metadataBase: new URL(PRODUCT.site),
  alternates: { canonical: './' },
  title: {
    default: `${PRODUCT.name}: engineering intelligence for your codebase`,
    template: `%s | ${PRODUCT.name}`,
  },
  description:
    `${PRODUCT.name} analyzes TypeScript, JavaScript, Python and Go repositories and turns its findings into ranked opportunities with evidence, confidence and effort estimates. A later analysis shows whether the rule still detects the pattern.`,
  keywords: [
    'engineering intelligence',
    'software analysis',
    'code analysis',
    'engineering decisions',
    'technical debt',
    'knowledge graph',
  ],
  robots: {
    index: true,
    follow: true,
  },
};

/** The browser's own bar, in the page's color; choosing another theme changes it with the page. */
export const viewport: Viewport = { themeColor: '#f9fafb' };

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    // The script below may have named a theme on this element before React reads it
    <html lang="en" className={`${inter.variable} ${jetbrainsMono.variable}`} suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_SCRIPT }} />
      </head>
      <body>
        <a href="#main-content" className="skip-nav">Skip to main content</a>
        <Navbar />
        <main id="main-content">{children}</main>
        <Footer />
        <CopyCode />
      </body>
    </html>
  );
}
