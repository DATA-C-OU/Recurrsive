import type { Metadata } from 'next';
import { Code, DocPage, Section } from '@/components/DocPage';

export const metadata: Metadata = {
  title: 'How it works: Recurrsive Docs',
  description: 'The analysis pipeline: inventory, AST extraction, knowledge graph, rules with stated precision, ranked opportunities and outcome verification.',
};

export default function ArchitecturePage() {
  return (
    <DocPage
      badge="How it works"
      title="One deterministic pipeline"
      intro={<p>The CLI, the server and the MCP server all run the same function on the same input, so a finding means the same thing everywhere and re-running gives identical results.</p>}
    >
      <Code>{`inventory ─► extract ─► graph ─► rules ─► opportunities ─► outcomes
(git files)  (facts)   (SQLite)  (41)     (ranked)          (verified on re-analysis)`}</Code>

      <Section title="Inventory">
        <p>
          The file list comes from <code>git ls-files</code>, so <code>.gitignore</code> is honoured exactly. Each file gets a role:
          product source, script, test, example, fixture, generated, vendored, config, docs, build, migration or asset. Product-code rules
          only look at product source; example code is still scanned for committed secrets.
        </p>
      </Section>

      <Section title="Extraction">
        <p>
          TypeScript, JavaScript and TSX are parsed with the TypeScript compiler; Python with tree-sitter. The result is a typed set of
          facts: symbols and complexity, imports, HTTP endpoints and whether they validate input, outbound calls and their timeouts,
          language-model clients and calls (model, output cap, timeout, error handling, schema validation), environment variables,
          credentials (redacted at extraction), dangerous sinks with request-input taint, error handling, performance patterns,
          accessibility, packages and lockfiles, docs, CI workflows, Dockerfiles, migrations and OpenAPI documents.
        </p>
      </Section>

      <Section title="Knowledge graph">
        <p>
          Facts become entities (files, modules, functions, classes, endpoints, models, dependencies) and relationships (contains,
          imports, depends on, uses model) with deterministic IDs, synchronised into a SQLite graph in one transaction. Search and
          neighbourhood queries run as recursive SQL and are tested against a real graph. Calls between functions are not extracted.
        </p>
      </Section>

      <Section title="Rules and confidence">
        <p>
          Each rule declares its detection precision and the basis for it, which becomes the finding&apos;s confidence. A project&apos;s own
          decisions recalibrate it with a Beta-binomial update: rejections as false positives lower it, accepting or fixing raises it,
          and the finding says so.
        </p>
      </Section>

      <Section title="Opportunities">
        <p>
          One opportunity per rule, aggregating its findings, with effort from a per-rule model and impact quantified only from evidence.
          Ranking: <code>weight(severity) × confidence × (1 + log₂ occurrences) ÷ √max(1, hours)</code>, with weights critical 40, high 10,
          medium 3, low 1, info 0.3.
        </p>
      </Section>

      <Section title="Outcomes">
        <p>
          Decisions persist and carry over between runs. When a tracked change makes a rule stop firing, the opportunity is validated with
          its before and after counts; partial progress is recorded; a validated fix that returns reopens as a regression. Something that
          stops firing without a tracked change is archived as &ldquo;no longer detected&rdquo; and not counted as a fix.
        </p>
      </Section>

      <Section title="Explanations">
        <p>
          Optional. With a language model configured (Claude by default), every open opportunity gets a plain-language
          explanation and fix plan. The model sees the rule&apos;s evidence, its locations, a few lines of code around up to four of them
          and any impact measured in production, so that text is sent to the model provider (only files inside the checkout; a symbolic
          link is never followed). Answers follow a schema, and an explanation containing any figure that is not in its input is
          rejected. An explanation is reused while what it explains is unchanged, so re-analysing does not ask the model again, and
          dropped once the code changes; each analysis records how many were written, reused or failed, why each failure failed, and
          the tokens the model read and wrote. Findings, ranking, effort and
          impact never depend on a model.
        </p>
      </Section>
    </DocPage>
  );
}
