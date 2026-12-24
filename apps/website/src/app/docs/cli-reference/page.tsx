import { Code, DocPage, Section, Table } from '@/components/DocPage';
import reference from './commands.json';
import { pageMetadata } from '@/lib/pages';

export const metadata = pageMetadata('/docs/cli-reference');

interface CommandDoc {
  name: string;
  usage: string;
  scope: string;
  description: string;
  options: string[][];
  subcommands: string[][];
}

export default function CliReferencePage() {
  const all = reference.commands as CommandDoc[];
  const globalOptions = reference.globalOptions as string[][];
  // Each command says where it works (the CLI's own word, in the generated reference)
  const local = all.filter((c) => c.scope === 'local');
  const server = all.filter((c) => c.scope !== 'local');
  const render = (c: CommandDoc) => (
    <Section key={c.name} level={3} id={c.name.split('|')[0]} title={c.name.replace('|', ' · ')}>
      <p>{c.description}</p>
      <Code>{`recurrsive ${c.usage}`}</Code>
      {c.options.length > 0 && <Table head={['Option', 'Meaning']} rows={c.options.map(([flag, desc]) => [<code key="f">{flag}</code>, desc])} />}
      {c.subcommands.length > 0 && <Table head={['Subcommand', 'Meaning']} rows={c.subcommands.map(([usage, desc]) => [<code key="u">{usage}</code>, desc])} />}
    </Section>
  );
  return (
    <DocPage
      path="/docs/cli-reference"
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
      <Section title="On a repository">
        <p>These read a directory of your machine, and what the last analysis of it left there.</p>
        {local.map(render)}
      </Section>
      <Section title="On a server">
        <p>These read and change what a Recurrsive server holds, as you.</p>
        {server.map(render)}
      </Section>
    </DocPage>
  );
}
