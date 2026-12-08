# @recurrsive/presentation

The report of an analysis, one model rendered in every format. Every surface
uses it: the CLI's `analyze` and `report`, the server's reports, exports and
schedules, and MCP's report resources. The same analysis gives the same text.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

## Usage

```typescript
import { buildReport, generateReport } from '@recurrsive/presentation';

const input = {
  project: { name: 'my-app', commit: run.facts.commit ?? null },
  analyzedAt: run.startedAt,
  findings: run.findings,
  opportunities: run.opportunities,
  coverage: run.coverage,
};
const markdown = generateReport(input, 'markdown');
const health = generateReport(input, 'markdown', { sections: ['health'] });
const report = buildReport(input); // the object JSON renders
```

## What a report says

- the project, the commit and when it was analysed;
- the health index with the engine's level and formula, and each dimension
  ("not measured" where none of its rules ran);
- what the analysis checked (coverage);
- findings by severity and category;
- the brief, when the analysis has one;
- the open opportunities in rank order, with what their priority is made of,
  locations, impact, effort, evidence and the model's explanation. Closed
  ones are counted, not listed.

| Format | |
|--------|-------------|
| `markdown` | For a pull request, an issue or a file in the repository |
| `html` | One self-contained page: embedded CSS, nothing loaded from elsewhere, every value escaped |
| `json` | The report object (`report: "recurrsive-analysis"`, `version: 1`) |
| `sarif` | SARIF 2.1.0: the open opportunities, for code scanning |

## Development

```bash
# Run tests
pnpm test --filter @recurrsive/presentation

# Build
pnpm build --filter @recurrsive/presentation

# Lint
pnpm lint --filter @recurrsive/presentation
```

## License

[Apache-2.0](../../LICENSE)
