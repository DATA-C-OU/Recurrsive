# Contributing to Recurrsive

Thank you for your interest in contributing to Recurrsive! This guide will help you get started.

## Table of Contents

- [Getting Started](#getting-started)
- [Development Workflow](#development-workflow)
- [Project Structure](#project-structure)
- [Architecture Overview](#architecture-overview)
- [Code Style](#code-style)
- [Testing Requirements](#testing-requirements)
- [Pull Request Process](#pull-request-process)

---

## Getting Started

### Prerequisites

| Tool | Version | Notes |
|------|---------|-------|
| **Node.js** | ≥ 22.12 | The version CI and the Docker images run; the test runner needs it |
| **pnpm** | ≥ 9.0.0 | Workspace-aware package manager |
| **Git** | ≥ 2.30 | The inventory reads `git ls-files`; the server clones repositories |
| **Docker** | (optional) | Docker Compose runs the server with PostgreSQL, the dashboard and the website |

### Setup

```bash
# Clone the repository
git clone https://github.com/DATA-C-OU/Recurrsive.git
cd Recurrsive

# Enable corepack for pnpm (if not already installed)
corepack enable && corepack prepare pnpm@latest --activate

# Install dependencies
pnpm install

# Build all packages (respects Turborepo dependency graph)
pnpm build

# Run all tests
pnpm test

# Type-check the entire monorepo
pnpm typecheck
```

### Settings (optional)

Everything has a default. `.env.example` lists every setting with what it does;
copy it to `.env` and take the `#` off those you want: `pnpm dev` and
`pnpm start` read it for the server.

---

## Development Workflow

### Daily Development

```bash
# Install dependencies (after pulling new changes)
pnpm install

# Build all packages
pnpm build

# Build a specific package
pnpm build --filter @recurrsive/core

# Run all tests
pnpm test

# Run tests for a specific package
pnpm test --filter @recurrsive/analyzers

# Type check everything
pnpm typecheck

# Watch mode: rebuild on changes, with the server and the dashboard running
pnpm dev

# Start the API server (port 3000), restarted as it is rebuilt
pnpm dev --filter @recurrsive/server

# Start the dashboard (port 3100)
pnpm dev --filter @recurrsive/dashboard

# Format code
pnpm format

# Lint
pnpm lint
```

### Build Order

Turborepo orders the builds from the workspace dependencies:

```
core ─┬─► analyzers ──┐
      ├─► opportunities ─┼─► engine ─┐
      ├─► graph · reasoning · presentation · tools (the last two also use opportunities and the engine)
      └──────────────────────────────┴─► cli · server · mcp
dashboard and website talk to the server over HTTP only
```

Always build from the root with `pnpm build`; Turborepo parallelises and caches.

---

## Project Structure

| Path | What |
| --- | --- |
| `packages/core` | Types and schemas (entities, facts, findings, opportunities), IDs, calibration |
| `packages/engine` | The pipeline: inventory, extraction (TypeScript compiler, tree-sitter for Python and Go), graph build, suppressions, `analyzeProject()`, the gate, production metrics |
| `packages/analyzers` | The rule framework and the 56 rules in 11 analyzers |
| `packages/opportunities` | Opportunity building, ranking, decisions and outcome reconciliation, SARIF |
| `packages/graph` | The SQLite knowledge graph: what each entity is connected to, what depends on it, search |
| `packages/reasoning` | Optional language-model explanations with a grounding guard |
| `packages/presentation` | Markdown, HTML and JSON reports |
| `packages/client` | How a program on a person's computer asks a server: where, as whom, about which project, and what a refusal means |
| `packages/tools` | What can be asked of a server, as tools an agent calls |
| `apps/server` | Fastify API (REST and WebSocket), PostgreSQL or SQLite store |
| `apps/dashboard` | Next.js dashboard |
| `apps/cli` | Command-line interface |
| `apps/mcp` | MCP server (local tools and tools backed by a Recurrsive server) |
| `apps/website` | Public website and documentation |
| `docker/` | Dockerfile and Docker Compose |
| `docs/` | Architecture, API, deployment, roadmap (the record of what is verified) |
| `examples/` | Configuration files and a GitHub Actions workflow |

---

## Architecture Overview

Every surface (CLI, server, MCP) runs one pipeline, `analyzeProject()` in
`packages/engine`:

```
git ls-files ─► facts ─► knowledge graph ─► rules ─► findings ─► opportunities ─► outcomes
               (AST)     (SQLite)                                (ranked)        (verified on re-analysis)
```

**Design principles:**
1. **Deterministic.** The same code gives the same findings, IDs and ranking; no model is involved.
2. **Evidence-first.** Every finding has locations and evidence; every confidence and effort states its basis.
3. **The language model explains, never decides.** Explanations are optional and labeled with their model.
4. **No `eval()`.** Nothing a repository or a request holds is run as code: configuration is data, read through a schema.

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for each stage.

---

## Code Style

### TypeScript

- **Strict mode** — All packages use `strict: true` in `tsconfig.json`
- **ESM modules** — All packages use `"type": "module"` with `.js` extensions in imports
- **No `any`** — Use `unknown` and narrow with type guards
- **No unused variables** — `noUnusedLocals: true`, `noUnusedParameters: true`

### JSDoc

All exported functions, classes, interfaces, and type aliases **must** have JSDoc comments:

```typescript
/**
 * Run the analysis pipeline on a project directory.
 *
 * @param projectPath - Absolute path to the project root.
 * @param options - Analysis configuration options.
 * @returns The analysis results with findings and opportunities.
 * @throws {ProjectNotFoundError} If the path does not exist.
 */
export async function analyze(
  projectPath: string,
  options: AnalysisOptions,
): Promise<AnalysisResult> {
  // ...
}
```

### Module Pattern

- Source files use named exports
- Each package has a barrel `index.ts` that re-exports public API
- Internal utilities stay unexported
- Use `@packageDocumentation` in the top-level module JSDoc

### Formatting

- **Prettier** for auto-formatting
- **ESLint** for linting
- **Conventional Commits** for git messages (`feat:`, `fix:`, `docs:`, etc.)

---

## Testing Requirements

### All tests must pass before submitting a PR

```bash
# Run the full test suite
pnpm test

# Run with coverage report
pnpm test -- --coverage

# Run tests in watch mode during development
pnpm test -- --watch

# Run a single test file
pnpm test -- src/__tests__/engine.test.ts
```

### Test Conventions

- **Framework**: Vitest
- **Location**: `src/__tests__/*.test.ts` (unit), `src/__tests__/integration/*.test.ts` (integration)
- **Mocking**: Use `vi.mock()` for external dependencies
- **Coverage target**: ≥ 80% per package
- **No flaky tests**: Tests must be deterministic — no `Math.random()`, no real network calls

### Writing Good Tests

```typescript
import { describe, it, expect, vi } from 'vitest';

describe('MyAnalyzer', () => {
  it('should detect circular dependencies', async () => {
    // Arrange
    const graph = createMockGraph();

    // Act
    const findings = await analyzer.analyze(context);

    // Assert
    expect(findings).toHaveLength(1);
    expect(findings[0]!.severity).toBe('high');
  });
});
```

---

## Pull Request Process

How work is claimed, reviewed and merged when several contributors and agents
build at once is in [AGENTS.md](AGENTS.md). In short: run `node
scripts/board.mjs` before starting (it fetches and says what is in flight),
push your branch at its first commit, and the Master reviews and merges.

### Before Submitting

1. **Fork** the repository and create a branch from `main`
   - `feature/your-feature` for new features
   - `fix/your-fix` for bug fixes
   - `docs/your-update` for documentation
2. **Make changes** following the code style guidelines
3. **Add tests** for all new functionality
4. **Run the whole gate**, the one CI runs:
   ```bash
   pnpm turbo run build typecheck lint test
   ```
   A change to anything a person sees (the dashboard, the website, the brand
   tokens) is also checked in a browser, as CI's `pages` job checks every pull
   request: every page of both, swept for WCAG 2.1 AA, sideways scroll, console
   errors and failed requests, after `pnpm build`:
   ```bash
   node scripts/ui-check.mjs
   ```
5. **Update documentation** if you changed public APIs

### PR Checklist

- [ ] Code compiles: `pnpm typecheck`
- [ ] All tests pass: `pnpm test`
- [ ] Build succeeds: `pnpm build`
- [ ] JSDoc comments added for new exports
- [ ] No new `any` types introduced
- [ ] No `TODO` or `FIXME` comments left in
- [ ] CHANGELOG.md updated (for user-facing changes)
- [ ] Tests added for new code paths

### Review Process

1. Open a PR with a clear title and description
2. Maintainers will review within 48 hours
3. Address review feedback with additional commits
4. Once approved, a maintainer will merge

### Adding a Rule

1. Add it to the rule list of its domain in `packages/analyzers/src/rules/` (`ai.ts`, `security.ts`, `code-health.ts`, `project.ts`).
2. State its precision and the basis for it, the rationale, the fix and the effort model; read only `ProjectFacts`.
3. If it needs a fact that is not extracted yet, add it to `ProjectFacts` (`packages/core/src/types/facts.ts`) and to the extractor in `packages/engine/src/extract/`.
4. Write what it finds and what it advises as an example in each language it reads (`evaluation/examples/<rule-id>.md`; `scripts/lib/examples.mjs` says how one is written), then build and run `node scripts/examples.mjs`: the rule has to find the first and nothing in the second. A test asks it of every rule, and what it writes is what every surface shows.
5. Test it on facts that should and should not fire (`packages/analyzers/src/__tests__/`), and run `node apps/cli/dist/bin.js analyze .` on this repository.

### Adding New Server Routes

1. Create `apps/server/src/routes/your-route.ts`
2. Follow the pattern in existing route files (JSDoc, Fastify handler)
3. Register in `apps/server/src/routes/index.ts`
4. Add tests in `apps/server/src/__tests__/`
5. Update `docs/API.md` with the new endpoints

---

## License

By contributing, you agree that your contributions will be licensed under the [Apache-2.0 License](LICENSE).
