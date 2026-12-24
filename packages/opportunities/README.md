# @recurrsive/opportunities

Opportunity lifecycle (decisions, outcomes verified on re-analysis), ranking and SARIF. The report of an analysis in every format is `generateReport` in `@recurrsive/presentation`.

## Using it

Part of every release of `@recurrsive/cli` and `@recurrsive/mcp`, at their
version: it is a package so that they install. Its API serves the packages of
this repository and is not a stable interface: any release may change it.

## Usage

```typescript
import { OpportunityManager } from '@recurrsive/opportunities';

const manager = new OpportunityManager(opportunities);
manager.updateStatus(id, 'accepted', 'this sprint');
const topN = manager.getTopN(10);
await manager.save('.recurrsive/opportunities.json');
```

## Features

| Feature | Description |
|---------|-------------|
| CRUD | Create, read, update, delete with status transitions |
| Ranking | Composite scoring with Union-Find dependency clustering |
| SARIF Export | SARIF v2.1.0 for CI/CD integration (open opportunities only) |
| Persistence | JSON save/load with import validation |

## API

### Scoring & Ranking

| Export | Description |
|--------|-------------|
| `priority(opportunity)` | Its priority: the severity it removes × confidence ÷ hours of effort |
| `rankOpportunities(list)` | Sort opportunities by priority |

### Export Formats

| Export | Description |
|--------|-------------|
| `exportToSarif(opportunities)` | Export as SARIF v2.1.0 |

## Development

```bash
# Run tests
pnpm test --filter @recurrsive/opportunities

# Build
pnpm build --filter @recurrsive/opportunities

# Lint
pnpm lint --filter @recurrsive/opportunities
```

## License

[Apache-2.0](../../LICENSE)
