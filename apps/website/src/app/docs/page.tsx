import Link from 'next/link';
import { BookOpen, Bot, Braces, CircleSlash, Code2, Database, ListChecks, Network, Server, Terminal, type LucideIcon } from 'lucide-react';
import { DOC_GROUPS, DOCS, pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/docs');

const ICON: Readonly<Record<string, LucideIcon>> = {
  '/docs/getting-started': BookOpen, '/docs/rules': ListChecks, '/docs/cli-reference': Terminal, '/docs/api-reference': Code2, '/docs/api-shapes': Braces,
  '/docs/mcp': Bot, '/docs/deployment': Server, '/docs/your-data': Database, '/docs/architecture': Network, '/docs/limits': CircleSlash,
};

export default function DocsPage() {
  return (
    <div className="container doc-index">
      <header className="band-head">
        <h1>Documentation</h1>
        <p>Everything here describes the product as it is today. What is planned is in the roadmap on GitHub.</p>
      </header>
      {DOC_GROUPS.map((group) => (
        <section key={group} className="doc-group">
          <h2>{group}</h2>
          <div className="grid-2">
            {DOCS.filter((p) => p.group === group).map((p) => {
              const Icon = ICON[p.path] ?? BookOpen;
              return (
                <Link key={p.path} href={p.path} className="card doc-card">
                  <Icon size={20} aria-hidden="true" />
                  <div>
                    <h3>{p.title}</h3>
                    <p>{p.says}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        </section>
      ))}
      <section className="doc-group">
        <h2>For your assistant</h2>
        <p className="text-secondary">
          Every page is Markdown at its own address with <code>.md</code> after it. <a href="/llms.txt">llms.txt</a> lists them
          and <a href="/llms-full.txt">llms-full.txt</a> is all of them in one file. To give an assistant your own analysis, <Link href="/docs/mcp">connect it over MCP</Link>.
        </p>
      </section>
    </div>
  );
}
