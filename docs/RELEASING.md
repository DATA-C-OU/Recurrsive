# Releasing

How a version of Recurrsive reaches npm. **Nothing has been published yet**:
the mechanism below is built and checked on every pull request; the first
release waits for the owner's npm organisation and token ("Before the first
release").

The three services (server, dashboard, website) are not released this way:
they are deployed from `main` (docs/DEPLOYMENT.md).

## What is published

Every package of the workspace whose manifest does not say `private`. There is
no list beside the manifests; `node scripts/packages.mjs list` prints them in
the order they are published.

| Package | What it is |
| --- | --- |
| `@recurrsive/cli` | The `recurrsive` executable. What people install. |
| `@recurrsive/mcp` | The `recurrsive-mcp` server for AI assistants. What people install. |
| `@recurrsive/core`, `analyzers`, `opportunities`, `engine`, `graph`, `presentation`, `reasoning` | The libraries those two are built from, published so that they install. Their APIs are not a stable interface. |

Why the libraries are published as they are, not bundled into the two: the
files npm delivers are then the files the tests ran, with no second build to
keep true. Every package carries the same version and depends on the others at
exactly that version.

The server, the dashboard and the website stay `private`: they are run from
their images.

## The rule a release keeps

`node scripts/packages.mjs check` (CI runs it on every pull request, after the
tests):

1. One version: every manifest and `VERSION` in `@recurrsive/core` state the
   same one.
2. A published package depends on no private one.
3. Each manifest says what the registry and a reader need: licence,
   repository and directory, engines, public access, a README.
4. Each tarball holds its manifest, README, LICENSE and compiled files, and
   nothing else (no sources, tests or source maps); what the manifest points
   at is in it; no `workspace:` range is left.
5. Installed with npm from the tarballs, outside the workspace, the CLI and the
   MCP server answer as the checkout's builds do: the same version, the same
   report on the same project, the same tools.

## Versions

One version for the whole repository, set with one command:

```bash
node scripts/packages.mjs version 0.6.0
```

The first release is **0.6.0**: the numbers up to 0.5.8 named an earlier
prototype in this repository's history (CHANGELOG.md), and none was published.
Before 1.0 a minor version may change behaviour; the changelog says what.

## Before the first release (the owner, once)

1. Create the npm organisation `recurrsive` (free for public packages). It owns
   the `@recurrsive` scope every package is named in.
2. Create a granular access token with read and write access to that scope and
   add it to the repository as the secret `NPM_TOKEN` (Settings → Secrets and
   variables → Actions). The workflow hands it to npm; nothing prints it.
3. After the first release, each package's settings on npmjs.com take a
   **trusted publisher**: GitHub Actions, `DATA-C-OU/Recurrsive`, workflow
   `release.yml`, environment `npm`. From then on the workflow publishes by its
   own identity and the token can be deleted. (npm sets a trusted publisher on
   a package that exists, which is why the first release needs the token.)

## Making a release

1. On a branch: `node scripts/packages.mjs version <x.y.z>`, and in
   CHANGELOG.md rename "Unreleased" to the version and its date. Merge it
   through a pull request like any change.
2. Run the **Release** workflow by hand on `main` (Actions → Release → Run
   workflow). By hand it publishes nothing: it runs every check of CI and says
   what it would publish.
3. Create a GitHub release on that commit with the tag `v<x.y.z>`. Publishing
   the release starts the workflow: CI's checks again on the tagged commit,
   then each package the registry does not have yet, dependencies first, with
   provenance (npm records the commit and workflow that built it).
4. Check what people get, in an empty directory, and the package pages on
   npmjs.com:
   ⛔ `npx @recurrsive/cli@<x.y.z> --version` (it answers once the release is published)

If it stops half way (the registry refuses, a network error), run the workflow
again from the release: what is already published is skipped. A version on
the registry is never replaced; a mistake is fixed by the next version.

## After the first release

What the documents say today is how to run from a checkout, because that is
what works today; a test refuses any document that tells a reader to install a
Recurrsive package from a registry (`claims.test.ts` in `@recurrsive/core`).
The commands marked ⛔ below do not work until the first release. With it,
in the pull request that records it in docs/ROADMAP.md, that guard goes and:

- README.md, apps/cli/README.md and the website's install section say:
  ⛔ `npx @recurrsive/cli analyze .`
- apps/mcp/README.md says:
  ⛔ `claude mcp add recurrsive -- npx -y @recurrsive/mcp`
- `action.yml` can install the published CLI where it builds it from source
  today.
- The MCP registry and the GitHub Marketplace listing follow
  (docs/STRATEGY.md, "Next steps").
