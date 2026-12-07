import type { Metadata } from 'next';
import { Code, DocPage, Section, Table } from '@/components/DocPage';
import reference from './commands.json';

export const metadata: Metadata = {
  title: 'CLI reference: Recurrsive Docs',
  description: 'Every recurrsive command, option and subcommand, generated from the CLI itself.',
};

interface CommandDoc {
  name: string;
  usage: string;
  description: string;
  options: string[][];
  subcommands: string[][];
}

const LOCAL = new Set(['init', 'analyze', 'opportunities', 'graph', 'timeline', 'health', 'report', 'config', 'search', 'snapshot', 'policy']);

export default function CliReferencePage() {
  const all = reference.commands as CommandDoc[];
  const globalOptions = reference.globalOptions as string[][];
  const local = all.filter((c) => LOCAL.has(c.name.split('|')[0]!));
  const server = all.filter((c) => !LOCAL.has(c.name.split('|')[0]!));
  const render = (c: CommandDoc) => (
    <Section key={c.name} id={c.name.split('|')[0]} title={c.name.replace('|', ' · ')}>
      <p>{c.description}</p>
      <Code>{`recurrsive ${c.usage}`}</Code>
      {c.options.length > 0 && <Table head={['Option', 'Meaning']} rows={c.options.map(([flag, desc]) => [<code key="f">{flag}</code>, desc])} />}
      {c.subcommands.length > 0 && <Table head={['Subcommand', 'Meaning']} rows={c.subcommands.map(([usage, desc]) => [<code key="u">{usage}</code>, desc])} />}
    </Section>
  );
  return (
    <DocPage
      badge="CLI reference"
      title="recurrsive"
      intro={
        <p>
          Generated from the CLI&apos;s own <code>--help</code>, so it lists exactly what exists. Local commands work on the results{' '}
          <code>analyze</code> writes to <code>.recurrsive/</code>. Server commands talk to a Recurrsive server: sign in with{' '}
          <code>recurrsive login --server &lt;url&gt;</code>, or set <code>RECURRSIVE_API_URL</code> and <code>RECURRSIVE_API_TOKEN</code>{' '}
          (or <code>RECURRSIVE_API_KEY</code>) in CI.
        </p>
      }
    >
      <Section id="global-options" title="Global options">
        <p>Given before the command: <code>recurrsive --project web analytics summary</code>.</p>
        <Table head={['Option', 'Meaning']} rows={globalOptions.map(([flag, desc]) => [<code key="f">{flag}</code>, desc])} />
      </Section>
      <h2 style={{ fontSize: '1.2rem', color: 'var(--text-primary)' }}>Local</h2>
      {local.map(render)}
      <h2 style={{ fontSize: '1.2rem', color: 'var(--text-primary)' }}>Server</h2>
      {server.map(render)}
    </DocPage>
  );
}
