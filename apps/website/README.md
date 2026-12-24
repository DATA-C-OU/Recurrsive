# Recurrsive Website

The public site: what Recurrsive does today and the documentation. Next.js
App Router, statically rendered.

## Pages

`src/lib/pages.ts` lists them once: a page's name and sentence, the
documentation's navigation, the sitemap, the footer and `/llms.txt` are read
from it.

| Path | What |
|---|---|
| `/` | A real opportunity with its code, followed to a fix and its check |
| `/example` | Everything one analysis of a public training project found |
| `/product` | What an opportunity holds, how a decision becomes a verified fix, and every way in |
| `/docs` | Getting started; the rules, the CLI and the API; deployment and your data; how it works and what it does not do yet |
| `/changelog` | What changed for whoever uses it, by day (`src/data/changes.ts`) |
| `/contact` | Issues, questions, security reports and contributions on GitHub |

Every page is also Markdown, made from the elements it is drawn from
(`src/lib/markdown.ts`): at its address with `.md` after it, or for a request
that accepts `text/markdown`. `/llms.txt` lists them, `/llms-full.txt` is all
of them.

The search (`/` or Ctrl K) finds every page and every part of one that has an
address: its index, `/search.json`, is read from the same elements
(`passagesOf` in `src/lib/markdown.ts`), so there is no list to keep. It is
fetched when the search is first opened and looked through in the browser.

What the site says of the product comes from the product: the results of its
runs (`scripts/results.mjs`), the pictures (`scripts/screens.mjs`), and the
commands, the API's operations, the MCP tools and the rules, each printed from
the surface itself (`scripts/references.mjs`). All of it is in `src/data/`.
Tests (`src/__tests__`) hold them to the product, find every word of a page in
its Markdown, follow every link, and reject claims about what does not exist.

## Scripts

| Script | What it does |
|---|---|
| `dev` / `build` / `start` | Next.js |
| `test` | Vitest |
| `typecheck`, `lint` | Type-check, ESLint |
| `node scripts/results.mjs` | Runs the product on the example projects and writes what it said, after a change to a rule |
| `node scripts/screens.mjs` | Photographs the dashboard in both themes |
| `node scripts/references.mjs` | Writes the references, after a change to a command, a route, a tool or a rule |

## License

[Apache-2.0](../../LICENSE)
