# Recurrsive Website

The public site: what Recurrsive does today and the documentation. Next.js
App Router, statically rendered.

## Pages

| Path | What |
|---|---|
| `/` | What it does, how it works, what it does not do yet |
| `/product` | The surfaces (CLI, server, dashboard, MCP) and the loop from finding to rule-level outcome |
| `/docs` | Getting started, CLI reference (generated from the CLI), API reference, deployment, how it works |
| `/changelog` | What changed |
| `/contact` | Issues, questions, security reports and contributions on GitHub |

Every claim on the site is checked by tests (`src/__tests__`): counts come from
the analyzer catalog, the CLI reference must match the registered commands,
and a guard rejects claims about features that do not exist.

## Scripts

| Script | What it does |
|---|---|
| `dev` / `build` / `start` | Next.js |
| `test` | Vitest |
| `typecheck`, `lint` | Type-check, ESLint |

## License

[Apache-2.0](../../LICENSE)
