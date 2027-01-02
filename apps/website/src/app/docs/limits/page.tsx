import Link from 'next/link';
import { DocPage, Section } from '@/components/DocPage';
import { Precision } from '@/components/Figures';
import { inWords, JUDGED, REVIEWED, RULES } from '@/lib/results';
import { pageAt, pageMetadata } from '@/lib/pages';
import { PRODUCT } from '@/lib/product';
import { teamSystems } from '@/lib/team-systems';

export const metadata = pageMetadata('/docs/limits');

/** The rules that read code, and those of them that read Go. */
const READ_CODE = RULES.filter((r) => r.languages !== null);
const READ_GO = READ_CODE.filter((r) => r.languages?.includes('Go'));

export default function LimitsPage() {
  return (
    <DocPage page={pageAt('/docs/limits')} intro={<p>Read this before you rely on it. Each point is something we know and have not closed, not something we left out.</p>}>
      <Section title="Nobody but its makers uses it yet">
        <p>
          It has been run on dozens of public repositories, by the people who built it. No outside team uses it, so nothing here says what it does
          for a team&apos;s delivery, defects or incidents: that has not been observed.
        </p>
      </Section>
      <Section title="You cannot rely on its precision in advance">
        <Precision />
        <p>
          On {inWords(REVIEWED.projects)} public projects the rules had never been run on, a separate AI reviewer (not a person, and not shown the rules&apos; code) read a sample
          of {REVIEWED.findings} findings against the code: {REVIEWED.held} were true, {REVIEWED.wrong} false and {REVIEWED.debatable} debatable, so {REVIEWED.held} of the {REVIEWED.held + REVIEWED.wrong} it could judge:
          fewer than half. The rules that read how code is built (cycles, copies, complexity, what is imported) held; most of the false ones came from rules that
          have to know what a place is for, and took a build image, a sample or a step of a migration for a part of the running product. Since then {REVIEWED.corrected} of
          the {REVIEWED.wrong} false ones are no longer reported, and {REVIEWED.lost} of the true ones with them.
        </p>
        <p>
          On the first corpus it was
          39 of 66 when first reviewed; the rules were then corrected on those very findings, and of what they still flag there 39 of 41 are true. That
          says the corrections held, not what to expect on your code.
        </p>
        <p>
          For {JUDGED} of the {RULES.length} rules the precision a finding shows is its author&apos;s estimate brought to what reviewers judged of the rule&apos;s
          findings; for the other {RULES.length - JUDGED} it is the author&apos;s estimate alone. <Link href="/docs/rules">Each rule says which.</Link>
        </p>
        <p>What it misses is not measured. Not measured, but known: of 10 known misses (8 in the first corpus, 2 that {PRODUCT.name} had in itself), 3 are still missed.</p>
      </Section>
      <Section title="Effort is an estimate nobody has checked">
        <p>
          Hours come from each rule&apos;s author, as a start and an amount for each occurrence, and have not been compared with the time fixes took. The sum
          is given to two figures, the precision such an estimate has: 348.5 hours is written 350 h on every surface, and the ranking uses that figure.
        </p>
      </Section>
      <Section title="Not every rule reads every language">
        <p>
          Go is read as TypeScript, JavaScript and Python are, and {READ_GO.length} of the {READ_CODE.length} rules that read code check it so far: request data written into SQL, given to a shell
          or choosing the address the server connects to, HTTP requests that may wait without end, dropped errors, certificates that are not checked,
          complex functions, copied functions, what the git history says of the code, undocumented variables, duplicate routes and drift from an OpenAPI description.
          Those that read calls to language models do not read Go yet, and an analysis of a Go project says so.
        </p>
        <p>
          Of a Vue, Svelte or Astro component the script is read and the markup is not: the rules that read markup say of each component that they did
          not judge it. Source in another language (Java, C#, Rust and others) is recognized and not read: every analysis says how many source files
          the rules did not read, and a project none of whose source was read cannot pass the gate. What is found without reading code is found in
          every language: credentials written in a file, files that keep needing fixes, a fix that other copies of the code did not get.
        </p>
      </Section>
      <Section title="Not every web framework's routes are known">
        <p>
          Routes are read where they are registered with Express, Fastify, Hono, Koa, Next.js, NestJS, Flask, FastAPI, Django, Nuxt, Astro, Remix, React
          Router, SvelteKit, SolidStart, Starlette, aiohttp, Tornado, Falcon, net/http, Gin, Echo, chi, Fiber, gorilla/mux and HttpRouter. A project that answers requests with Pyramid is told that
          the rules about routes did not run on it, and what they found in a project that mixes both is said to be part.
        </p>
      </Section>
      <Section title="Impact in money or time needs your runtime data">
        <p>
          One impact is quantified today from a production metrics endpoint: the AI spend that model calls without an output cap are part of. Every other
          says &ldquo;not quantified&rdquo; with the data that would quantify it. Per-call LLM usage (Langfuse, Helicone, OpenTelemetry) is not read yet.
        </p>
      </Section>
      <Section title="The assistant reads the analysis, not your repository">
        <p>
          What it answers rests on what the analysis kept: findings with a few lines of code around each, how files are connected, history and
          decisions. It cannot open another file, run anything, or tell whether a rule missed something. A link in an answer leads to something
          it read; its words are a language model&apos;s, and can be wrong. On 25 December 2026 it was asked twelve questions about{' '}
          {PRODUCT.name}&apos;s own project whose answers are known, and each answer was right when we read it. Twelve questions are a check, not a rate.
        </p>
      </Section>
      <Section title="A written fix is proven by the rules, not by your tests">
        <p>
          “Proven” says five things: the rule no longer finds the case, no rule finds anything new, nothing was suppressed, every file still
          parses, and every import still leads to a file. It does not say that the change does what the code did before: nothing of your project is run. Opened
          as a pull request, it meets your own checks; read what they say before you merge. Nothing has been opened on {teamSystems('or')} themselves yet:
          every call is held to what each publishes of its own API, and the branch is pushed to a real git server in our tests.
        </p>
        <p>
          Measured once, on 27 December 2026, with Claude Opus 5.5: of 10 fixes asked for on one public project, chosen before any was seen, 1 was
          refused beforehand because it is in ten files. The other 9 were each proven at the model&apos;s first answer. Then an AI reviewer (not a
          person) read them against the project: 8 could be taken as they are, and 1 put a limit on a model&apos;s answers that is too high for one
          of the models the project uses. So read a proven fix before you take it. Nine fixes are a check, not a rate. Since then the
          model is also shown how the rest of the project does the same thing, which that one lacked; it has not been measured again.
        </p>
      </Section>
      <Section title="Verified means the rule no longer finds it">
        <p>
          An opportunity is verified when its rule stops reporting it after the code it was found in changed, or after you accepted it and worked on it.
          What disappears with no change to its code is not counted as a fix. Whether the change is a good one is still a review&apos;s to say.
        </p>
      </Section>
    </DocPage>
  );
}
