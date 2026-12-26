# @recurrsive/analyzers

The rule framework and the 56 rules of Recurrsive, in 11 analyzers. A rule
reads only the typed `ProjectFacts` the engine extracts (never the raw files),
states its detection precision and the basis for it, and says why it matters,
how to fix it and how the effort is estimated.

## Usage

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

The analyzers run inside the engine's pipeline; use `analyzeProject()` from
`@recurrsive/engine` rather than calling them directly:

```typescript
import { analyzeProject } from '@recurrsive/engine';

const run = await analyzeProject('/path/to/repo', { analyzerIds: ['security', 'ai'] });
console.log(run.findings.length, run.opportunities.length);
```

## Analyzers and rules

| Analyzer | Rules |
| --- | --- |
| `ai`: AI systems | llm-call-without-timeout, llm-call-without-output-cap, unvalidated-structured-output, retired-model, model-hardcoded-in-many-places, no-llm-observability, llm-call-unhandled |
| `security` | hardcoded-credential, sql-built-from-input, request-chooses-server-url, privileged-query-from-request, shell-command-from-input, dynamic-code-evaluation, html-injection, tls-verification-disabled, insecure-random-token, unpinned-ci-actions, container-runs-as-root, unpinned-base-image |
| `reliability` | http-call-without-timeout, swallowed-error, silent-wait, defect-prone-file, fix-missed-copy, client-function-called-on-server |
| `performance` | sequential-await-in-loop, blocking-work |
| `architecture` | import-cycle, complex-function, hotspot, change-coupling, knowledge-concentration, oversized-module, copied-function, unused-export |
| `dependency` | known-vulnerability, undeclared-import, unused-runtime-dependency, version-drift, missing-lockfile |
| `docs` | missing-readme, missing-security-policy, undocumented-env-vars, unread-settings |
| `devex`: delivery | no-ci, no-tests, ci-skips-tests |
| `data` | object-reconstruction-drops-fields, failed-read-saved-over, destructive-migration |
| `ux`: accessibility | image-without-alt, click-handler-not-keyboard-accessible, anchor-without-href |
| `api-contract` | mutating-endpoint-without-validation, duplicate-route, spec-drift |

A rule ID is `<domain>.<name>`, e.g. `security.insecure-random-token`. The
list, with each rule's precision, basis, rationale and fix, is
`ANALYZER_DEFINITIONS`; the dashboard's Rules page and `GET /api/v1/rules`
show it too.

## Confidence

A finding's confidence is its rule's precision, recalibrated by the project's
own decisions (a Beta-binomial update: rejections as false positives lower
it; accepting or fixing raises it), and the finding says so.

## Adding a rule

Add it to its domain's list in `src/rules/` (`ai.ts`, `security.ts`,
`code-health.ts`, `project.ts`) with its precision and basis, rationale, fix
and effort model, and test it on facts that should and should not fire
(`src/__tests__/`).

Each rule is shown in an example for each language it reads
(`evaluation/examples/<rule-id>.md` in the repository), checked by the rule
itself: `examplesOf(ruleId)`, or `exampleFor(ruleId, file)` for the one in a
file's language.

## License

[Apache-2.0](../../LICENSE)
