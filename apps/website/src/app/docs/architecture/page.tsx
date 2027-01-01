import { DocPage, Section } from '@/components/DocPage';
import { Flow } from '@/components/Figures';
import { pageAt, pageMetadata } from '@/lib/pages';
import { RULES } from '@/lib/results';

export const metadata = pageMetadata('/docs/architecture');

const PIPELINE = [
  { title: 'Inventory', says: 'The files, from git' },
  { title: 'Extraction', says: 'The facts in each' },
  { title: 'Graph', says: 'How they connect' },
  { title: 'Rules', says: `${RULES.length} of them judge` },
  { title: 'Opportunities', says: 'Ranked, by a formula' },
  { title: 'Outcomes', says: 'Checked by the next analysis' },
];

export default function ArchitecturePage() {
  return (
    <DocPage
      page={pageAt('/docs/architecture')}
      intro={<p>One deterministic pipeline: the CLI, the server and the MCP server all run the same function on the same input, so a finding means the same thing everywhere and re-running gives identical results.</p>}
    >
      <Flow steps={PIPELINE} title="strong" back="Every analysis starts here again, and is compared with the one before" />

      <Section title="Inventory">
        <p>
          The file list comes from <code>git ls-files</code>, so <code>.gitignore</code> is honoured exactly. Each file gets a role:
          product source, script, test, example, fixture, generated, vendored, config, docs, build, migration or asset. Product-code rules
          only look at product source; example code is still scanned for committed secrets.
        </p>
        <p>
          What a project says of its own files is taken: a file a package script writes, one with a tool&apos;s banner at its start, and one
          marked <code>linguist-generated</code> in <code>.gitattributes</code> (as GitHub reads it) are generated, whatever their names; code
          its own linter is told to skip was copied in.
        </p>
      </Section>

      <Section title="Extraction">
        <p>
          TypeScript, JavaScript and TSX are parsed with the TypeScript compiler; Python and Go with tree-sitter. The result is a typed set of
          facts: symbols and complexity, imports, HTTP endpoints and whether they validate input, outbound calls and their timeouts,
          language-model clients and calls (model, output cap, timeout, error handling, schema validation), environment variables,
          credentials (redacted at extraction), dangerous sinks with request-input taint, error handling, performance patterns,
          accessibility, packages and lockfiles, docs, CI workflows, Dockerfiles, migrations and OpenAPI documents.
        </p>
      </Section>

      <Section title="Knowledge graph">
        <p>
          Facts become entities (files, modules, functions, classes, endpoints, models, dependencies) and relationships (contains,
          imports, depends on, uses model) with deterministic IDs, synchronised into a SQLite graph in one transaction. What an
          entity is connected to, what depends on it and what a search finds are read from the graph, the same way for the
          dashboard, the command line, the API and MCP. Calls between functions are not extracted.
        </p>
      </Section>

      <Section title="Rules and confidence">
        <p>
          Each rule declares its detection precision and the basis for it. Where reviewers have judged findings of the rule on audited
          repositories, that estimate is brought to what they judged, and the result is the finding&apos;s confidence; the finding says
          which it is. A project&apos;s own
          decisions recalibrate it with a Beta-binomial update: rejections as false positives lower it, accepting or fixing raises it,
          and the finding says so.
        </p>
      </Section>

      <Section title="Opportunities">
        <p>
          One opportunity per rule, aggregating its findings, with effort from a per-rule model and impact quantified only from evidence.
          Ranking: <code>Σ weight(severity of each location) × confidence ÷ max(1, hours)</code>, the risk a fix removes per hour of
          work (Weighted Shortest Job First), with weights critical 40, high 10, medium 3, low 1, and info 0 (nothing to do about it yet).
        </p>
      </Section>

      <Section title="Outcomes">
        <p>
          Decisions persist and carry over between runs. An opportunity is validated, with its before and after counts, when its rule
          stops reporting it after it was accepted, or after the code of every file it was found in changed (each opportunity keeps the
          hash of those files): fixing what an analysis showed and analyzing again is enough. Partial progress is recorded; a validated
          fix that returns reopens as a regression. Something that stops being reported with neither is archived as &ldquo;no longer
          detected&rdquo; and not counted as a fix, as is anything a rule that reads the git history stops reporting with time.
          An outcome compares two analyses made by the same rule: each opportunity keeps what its rule said it detects, and
          where that changed between the runs, what the rule finds is reopened without being called a regression, and
          what it no longer finds is not counted as a fix.
        </p>
      </Section>

      <Section title="Reasoning">
        <p>
          Optional, and never the source of a number: findings, ranking, scores, effort and impact come from the rules. With a language
          model configured (Claude by default), every open opportunity gets an explanation: what is wrong here, a reading of each
          location whose code the model was shown (confirmed, likely a false positive, or unclear, with why), what its priority is made
          of and whether the project makes it more or less urgent than its rank, what the effort consists of and whether the estimate
          looks low or high, a fix plan and caveats. Then the model reads the whole analysis and writes a brief: where to start, what
          looks like noise here, and what drives the health index.
        </p>
        <p>
          A finding is confirmed when the code does what the rule describes and what the rule says is at stake can happen there; it is
          likely a false positive when it does not, or when nothing is at stake at that location. What these verdicts are worth is
          measured on code people labeled by hand (88 locations in public repositories at pinned commits, including the false alarms
          the rules have since stopped raising): the model dismissed none of 37 real problems and caught 14 of 26 false alarms. In
          that set every dismissal was right (14 of 14: a strong sign from one model and one run, not a guarantee); a confirmation
          means only that nothing the model was shown contradicts the rule, and it confirmed the other 12 false alarms too. A finding made
          from the git history (a hotspot, a file that keeps needing fixes, files that change together) carries the commits the rule
          counted, and the model is given them: its verdict says whether they are what the rule took them for, and its summary what
          they have in common. People see the same commits under the finding&apos;s evidence.
        </p>
        <p>
          Before the brief, the readings where a wrong verdict costs most (a dismissal, an &ldquo;unclear&rdquo;, a confirmation of a
          critical or high finding) are debated against more of the repository than the first reading saw. Each round adds code: first
          the definitions of the names the code uses and the other places that name what the flagged line names (or that there are none),
          then what the debaters ask to see. A challenger tries to prove the verdict wrong and the holder answers; a rule decides, not a
          model: only arguments citing a line that was shown, with words copied from it, count; a conceded challenge changes the verdict,
          two grounded readings that still disagree leave it unclear, and a failed exchange leaves the first reading. Each debated verdict
          shows how it ended, its first reading and every round with the lines it cites.
        </p>
        <p>
          The model sees the rule&apos;s evidence, its locations, the code at up to six of them (the whole construct the rule found: a call with its arguments, a function, an import, a dependency&apos;s line), for a finding made from the history the subjects of the commits it counted (never their authors; credentials and e-mail addresses in a subject are redacted), the rules&apos; numbers
          and any impact measured in production, and in a debate the lines its lookups find, so that text is sent to the model provider
          (only files inside the checkout; a symbolic link is never followed). Answers follow a schema; one containing any figure that is not in its input, an explanation that does
          not read each shown location exactly once, or a brief naming an opportunity it was not given, is rejected. Explanations, debates and
          briefs are reused while what they read says the same, so re-analyzing does not ask the model again, and dropped once it does not. Code that only moved in its file says the same: the lines they name move with it;
          each analysis records how many were written, reused or failed, why each failure failed, and the tokens the model read and
          wrote.
        </p>
      </Section>
    </DocPage>
  );
}
