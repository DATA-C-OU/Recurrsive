# @recurrsive/engine

The one analysis pipeline of Recurrsive. `analyzeProject()` reads a directory
(TypeScript and JavaScript with the TypeScript compiler, Python and Go with
tree-sitter, manifests, CI workflows, Dockerfiles and the git history),
extracts typed facts, builds the knowledge graph, runs the rules of
`@recurrsive/analyzers` and ranks what they find into opportunities with
`@recurrsive/opportunities`. The CLI, the MCP server and the API server all
call it: the same input gives the same IDs, ranking and output on each.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

```typescript
import { analyzeProject } from '@recurrsive/engine';

const run = await analyzeProject('/path/to/repo');
console.log(run.findings.length, run.opportunities.length);
```

## What else it holds

What every surface must say the same way about an analysis:

- **Coverage** (`coverageOf`, `describeCoverage`): which rules ran, which
  analyzers failed or were left out, which rules were disabled or skipped for
  unavailable required evidence, and whether the analysis is conclusive.
- **Health** (`healthIndex`): the 0 to 100 index and its dimensions, from
  the findings; a dimension that was not measured has no score.
- **The gate** (`evaluateGate`, `DEFAULT_GATE`): whether a project passes, from
  its open opportunities and its rules.
- **Suppressions** (`applySuppressions`): the ignore file and inline comments,
  each with its reason.
- **The code results point at** (`AnalysisRun.code`): a few lines around each
  place, credentials redacted, kept with the analysis unless the project says
  `output.code: false`; `Checkout` is the one reader of a checkout's lines.
- **Project configuration** (`readProjectConfigData`, `configProblems`).
- **Production metrics** (`readProductionMetrics`): a deployment's Prometheus text, read
  once, as evidence for the rules.
