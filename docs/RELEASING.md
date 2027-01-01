# Releasing

How Recurrsive reaches the people who install it: as npm packages and as
images. **Nothing has been published yet**: the mechanism below is built and
checked on every pull request; the first npm release waits for the owner's npm
organization and token ("Before the first release"), and the images are
published by the first run of CI on `main` that holds them ("The images").

The three services (server, dashboard, website) are not released this way:
they are deployed from `main` (docs/DEPLOYMENT.md). With the server goes the
command line it hands out, which is how people get it today and asks nothing of
a registry ("From a server", below).

## What is published

Every package of the workspace whose manifest does not say `private`. There is
no list beside the manifests; `node scripts/packages.mjs list` prints them in
the order they are published.

| Package | What it is |
| --- | --- |
| `@recurrsive/cli` | The `recurrsive` executable. What people install. |
| `@recurrsive/mcp` | The `recurrsive-mcp` server for AI assistants. What people install. |
| `@recurrsive/core`, `analyzers`, `opportunities`, `engine`, `graph`, `presentation`, `reasoning`, `tools` | The libraries those two are built from, published so that they install. Their APIs are not a stable interface. |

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
3. Each manifest says what the registry and a reader need: license,
   repository and directory, engines, public access, a README.
4. Each tarball holds its manifest, README, LICENSE and what the build writes, and
   nothing else (no sources, tests or source maps); what the manifest points
   at is in it; no `workspace:` range is left.
5. Installed with npm from the tarballs, outside the workspace, the CLI and the
   MCP server answer as the checkout's builds do: the same version, the same
   report and graph on the same project, the same tools.

   No package's install script is run there: npm (since 12), pnpm and bun run none
   they were not told to, so a package that needs one would install and not work.

## From a server

`node scripts/packages.mjs bundle <folder>` writes all of it for one computer, as
one archive: the command line, the server and the dashboard that its `open`
starts there (`apps/installed` is the two as dependencies; the dashboard is
its standalone build) and every package they need at the lockfile's versions, of
each only what Node.js runs and its license, and the builds of the native
modules for Linux, macOS and Windows, x64 and ARM. The server's image makes it
(docker/Dockerfile) and the server gives it to the installers of
`apps/server/install`, which a person runs with one line. It says the commit it
was packed from: `recurrsive --version`.

`node scripts/installed.mjs prepare <folder>` and, on each system, `check
<folder>` hold it to the comparison above, installed as a person does it, with
the Node.js that is there and with none. CI runs it on six systems and on Alpine
for every pull request. What the image itself made is installed by
`scripts/self-host.mjs`, from the address of the dashboard it started.

## The images

Each published package with an executable is also an image, named after the
executable: `recurrsive` (the CLI) and `recurrsive-mcp`. `node scripts/images.mjs
list` prints them; there is no list beside the manifests here either. They are
for a person who has Docker and not Node, and for a CI that runs containers.

`node scripts/images.mjs check` holds their rule, on a repository mounted at
`/repo`:

1. Run as the repository's owner, they answer as the checkout's builds do, by
   the same comparison as the npm packages (5 above).
2. What an analysis keeps belongs to that owner.
3. Run as someone who may not write there, the CLI says so in words with what
   to do, before it reads anything, and leaves nothing behind.
4. Git in the image reads a repository another user owns.
5. An interrupted container stops.
6. A volume mounted at the image's home keeps what a command wrote outside the
   repository.

CI builds and checks them on amd64 and arm64 for every pull request, then
rehearses publishing: the command that publishes, on the images just checked,
to a registry that lives as long as the job. On `main`, once every other check
of the commit has passed, it publishes them to GitHub's container registry with
the repository's own token, under two tags: `latest`, and the commit's hash to
hold on to one. A GitHub release publishes them under its version as well. A
tag holds both architectures or is not published, and what the registry serves
is read back and compared with the images that were checked.

**Who can pull them.** GitHub's documentation says in one place that a package
a workflow creates takes the repository's visibility, and in another that a
package never inherits visibility, so `publish` asks the registry without
signing in and says what it answered. If it says that only a member can pull
them, an owner of the organization makes each package public once (the
organization's Packages, the package, Package settings, Change visibility). A
package made public cannot be made private again.

When anyone can pull them, the documents say so, in the pull request that
records it in docs/ROADMAP.md; until then the guard in `claims.test.ts` refuses
it:

- README.md, apps/cli/README.md and the website's install section:
  ⛔ `docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/repo" ghcr.io/data-c-ou/recurrsive analyze`
- apps/mcp/README.md:
  ⛔ `claude mcp add recurrsive -- docker run --rm -i --user "$(id -u):$(id -g)" --volume "$PWD:/repo" ghcr.io/data-c-ou/recurrsive-mcp`

## Versions

One version for the whole repository, set with one command:

```bash
node scripts/packages.mjs version 0.6.0
```

The first release is **0.6.0**: the numbers up to 0.5.8 named an earlier
prototype in this repository's history (CHANGELOG.md), and none was published.
Before 1.0 a minor version may change behavior; the changelog says what.

## Before the first release (the owner, once)

1. Create the npm organization `recurrsive` (free for public packages). It owns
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
   the images under the version, then each package the registry does not have
   yet, dependencies first, with provenance (npm records the commit and
   workflow that built it).
4. Check what people get, in an empty directory, and the package pages on
   npmjs.com:
   ⛔ `npx @recurrsive/cli@<x.y.z> --version` (it answers once the release is published)

If it stops half way (the registry refuses, a network error), run the workflow
again from the release: what is already published is skipped. A version on
the registry is never replaced; a mistake is fixed by the next version.

## After the first release

What the documents say today is how to run from a checkout, because that is
what works today; a test refuses any document that tells a reader to install a
Recurrsive package or pull an image from a registry (`claims.test.ts` in
`@recurrsive/core`). The commands marked ⛔ below do not work until the first
release. With it, in the pull request that records it in docs/ROADMAP.md, the
packages' half of that guard goes and:

- README.md, apps/cli/README.md and the website's install section say:
  ⛔ `npx @recurrsive/cli analyze .`
- apps/mcp/README.md says:
  ⛔ `claude mcp add recurrsive -- npx -y @recurrsive/mcp`
- `action.yml` can install the published CLI where it builds it from source
  today.
- The MCP registry and the GitHub Marketplace listing follow
  (docs/STRATEGY.md, "Next steps").
