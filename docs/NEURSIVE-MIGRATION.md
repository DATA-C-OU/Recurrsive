# Neursive — compatibility and brand migration plan

**Decision:** 2026-12-17  
**Status:** planning only; no migration, domain purchase, public launch or technical identifier change has been performed.  
**Tracking:** [Issue #136](https://github.com/DATA-C-OU/Recurrsive/issues/136)

## 1. Decision and boundaries

Neursive is the working strategic identity for DATA C's four-product suite: Connectors, Brains, Analyzers and Rhythms. It supersedes the 2026-12-14 strategic choice of Recurrsive as the suite name.

This does not automatically rename the existing Recurrsive software-analyzer product. Its product name, website, domain, repository, packages, CLI, API, configuration, customer integrations and production services remain unchanged until a separate, reviewed product migration is approved.

The suite architecture is unchanged:
- Each product must provide standalone value and have an independent operational boundary.
- Cross-product use is optional and happens through explicit, versioned contracts.
- A common identity or interoperability standard must not become a mandatory shared runtime, database, account system or availability dependency.

The owner intends to purchase `Neursive.com` separately. A read-only registrar lookup on 2026-12-17 reported it available at an indicated standard price of US$11.90 for one year. The lookup did not reserve or register it. Availability and price must be checked again when the owner purchases it.

## 2. Migration principles

1. **Compatibility before cosmetic replacement.** Existing users, scripts, links, integrations, data and automation continue to work through the transition.
2. **One source of truth for user-facing identity where it has real value.** Centralize the suite and product labels used by surfaces that must stay consistent; do not add a runtime branding framework simply to replace string literals or alter machine identifiers.
3. **Keep product identity distinct from suite identity.** A suite lockup does not force every product to share the same application, navigation, brand expression or customer promise.
4. **Stable contracts over global renaming.** Internal package names, environment variables, API routes, database identifiers and file paths may remain valid indefinitely. Change them only when there is a clear product or operational benefit.
5. **Add compatibility before removing old paths.** Prefer additive aliases, redirects, adapters and migration readers. Do not make old and new identifiers diverge silently.
6. **Safe data handling.** Preserve ownership, authorization, provenance, stable IDs, encryption and audit history. Back up and verify before any data movement.
7. **Observable and reversible.** Every cutover has success measures, a rollback path and a clear point at which an old path can be retired.
8. **Frictionless by default, controlled where it matters.** Remove needless configuration and repeated work, but never hide consent, authority, privacy, cost, irreversible effects, failure or uncertainty.

## 3. Initial compatibility inventory

This is an initial inventory of the **Recurrsive repository and its checked-in documentation/configuration**, not a completed audit of every DATA C product, external account, production provider or customer environment. The remaining discovery work below must verify every item against source, deployed settings and actual integrations before implementation.

| Surface | Current evidence / examples | Migration treatment |
|---|---|---|
| Suite and product names | `docs/PORTFOLIO.md`, `docs/STRATEGY.md`, `docs/BRAND.md`; current analyzer is described as Recurrsive | Neursive becomes the strategic suite identity. Keep the current Analyzer identity distinct until its own migration is planned. |
| Brand assets and tokens | `packages/brand/`, canonical `mark.svg`, shared tokens, dashboard and website app icons | Design a suite identity and product-family lockups after legal review. Do not overwrite the Analyzer mark or tokens as a shortcut. |
| Website and dashboard | `apps/website/`, `apps/dashboard/`, page copy, metadata, sign-in, reports and navigation | Inventory every rendered name, title, metadata field, link, download and screenshot. Keep current public pages intact until a coordinated cutover. |
| Public domains | Strategy records `recurrsive.com`, `app.recurrsive.com` and `api.recurrsive.com` | Neursive.com is not yet owned. Plan DNS, TLS, redirects and API host compatibility only after owner registration and clearance. Preserve old domains and paths during transition. |
| Deployment names and hosts | `easypanel.json` uses project `recurrsive`, services `server`, `dashboard`, `website`, and EasyPanel hostnames containing `recurrsive` | Do not rename the production project or services as part of a website rebrand. Map each deployment and domain to its owner, build inputs, secrets and rollback procedure. |
| Repository and GitHub identity | `DATA-C-OU/Recurrsive`, branch/workflow names, issue and PR references, GitHub Action metadata | Repository name and history stay unchanged for this decision. Audit links, badges, Action references, permissions, webhooks and external consumers before any future change. |
| Packages and release artifacts | Workspace packages use the `@recurrsive/*` namespace; manifests, lockfiles, package imports and release scripts | Keep package names and published package coordinates stable. A new package name, if ever justified, needs a compatibility package or documented successor path and package-manager tests. |
| CLI and executable identity | Existing command is `recurrsive`; command help, generated files, scripts and documentation refer to it | Keep the old executable working. A future alias may be additive only; preserve arguments, exit codes, config discovery and automation behavior. |
| Local project configuration and data | The product uses `.recurrsive/` project configuration; documentation refers to `.recurrsive/config.json` | Keep existing paths readable. Never move or rename user data merely because a display name changes. If a path migration is justified, use explicit detection, backup, integrity checks and rollback. |
| Server persistence and per-project graphs | `easypanel.json` includes `/app/data/recurrsive.db`; architecture documents per-project SQLite knowledge graphs | Preserve database identity, graph ownership, encryption keys, stable IDs and retention. Branding changes must not trigger schema or file movement. |
| Environment and configuration names | `RECURRSIVE_*` variables, including model, limits, repository size, webhook and metrics settings | Keep old names supported. If a new name is ever needed, define precedence, conflict handling, secret-safe diagnostics, deprecation period and removal criteria. |
| API, MCP and webhooks | Server API uses `/api/v1`; CLI, dashboard, MCP, Action, reports and webhooks share product contracts | Keep routes, payloads, event names, signatures and resource URIs stable. Add versioned aliases only when there is a demonstrated need; do not silently repurpose a contract. |
| Identity and integrations | Authentication, API keys, GitHub issue tracking, repository access, webhook destinations and any OAuth callback allowlists | Inventory actual registered callback URLs, secrets, installation IDs, GitHub App settings and customer configurations. Update allowlists additively and test both old and new flows before cutover. |
| CI/CD and deployment | GitHub Actions, Dockerfiles, image/build metadata, EasyPanel configuration, release scripts and the deployed-commit check | Keep build provenance and deployment verification intact. Renaming a service must not invalidate health checks, image tags, backup mounts or rollback targets. |
| Observability and support | Logs, metrics, alert names, environment diagnostics, status/help pages and operational runbooks | Preserve metric and alert continuity. Update labels and external support references only with dashboards, saved queries and customer procedures accounted for. |
| Legal and commercial surfaces | Pricing/support text, license notices, privacy/security pages, contact addresses, invoices and sales material | Counsel must review ownership and required legal identity. Never replace legal entity details with a brand name or imply trademark clearance. |
| Other DATA C products | Caime, WeRhythm and other independent products may consume shared foundations | No repository or product changes are included here. Their owners must validate boundaries, dependencies, external links and actual users before any coordinated adoption or rename. |

## 4. Discovery required before implementation

The full inventory must be completed across the actual repositories, accounts and running systems—not inferred from a text search alone.

For each surface, record:
- exact current identifier and where it is stored or displayed;
- owner and affected product(s);
- whether it is public, customer-configured, internal or machine-readable;
- active usage and external consumers;
- data/contract compatibility requirements;
- migration mechanism, verification evidence and rollback;
- earliest safe deprecation date and the evidence required to retire it.

The repository-level discovery should include source, tests, fixtures, manifests, lockfiles, generated files, documentation, workflows, Docker/Compose/EasyPanel config, DNS/registrar settings, CDN rules, certificate bindings, OAuth callbacks, GitHub Apps/webhooks, npm organization/packages, release artifacts, observability, support systems and billing/legal surfaces.

Repeat the inventory for Connectors, Brains, Analyzers and Rhythms and review it with each product's owner. The Recurrsive repository inventory is not evidence that the other product repositories have been audited.

## 5. Staged migration

### Stage 0 — Legal and ownership gate

- Obtain trademark counsel's assessment of Neursive and relevant exact, phonetic, visual and conceptual similarities in intended markets and software/service categories.
- Verify rights for the word mark, suite lockup and each proposed family lockup.
- Check domain and social identity availability separately from trademark rights.
- The owner purchases Neursive.com independently and confirms account ownership, renewal, recovery contacts and DNS control.
- Do not announce legal clearance before counsel has confirmed it.

**Exit:** written legal advice and owner-controlled domain access. No production change is required to complete this stage.

### Stage 1 — Complete the inventory and target map

- Finish the repository, provider, account, production, customer-configuration and external-link inventory.
- Agree which names are suite-level, product-level, legal, public URL, package, API or storage identifiers.
- Identify every old path that must remain supported, and for how long.
- Assign a responsible owner and verification evidence to each item.

**Exit:** reviewed migration matrix; no unknown high-impact dependency remains.

### Stage 2 — Brand and experience architecture

- Define the Neursive suite identity and the relationship of Connectors, Brains, Analyzers and Rhythms to it.
- Preserve the existing Analyzer visual and product contract until a separate product rebrand is approved.
- Establish shared standards for typography, accessibility, interaction, localization, status semantics, empty/error/loading states and navigation principles.
- Let each product express its own workflow and domain concepts. Do not clone one product's UI into the others.
- Use shared design tokens and components only where they create consistent meaning and reduce actual duplication.

**Exit:** complete brand guidelines and reviewed UX/UI direction for each product family, with no false claims about unbuilt products.

### Stage 3 — Public domain and web transition

Only after Stage 0 and owner domain registration:
- Configure DNS, certificates, CDN, redirects, canonical URLs, search indexing and monitoring for Neursive.com.
- Add redirects for eligible public pages while preserving paths, query parameters and fragments.
- Keep the old Analyzer domain and its links working. Do not redirect API or webhook endpoints blindly.
- Update OAuth callback allowlists, CORS origins, email links and GitHub integrations additively; test old and new callbacks before switching defaults.
- Verify login, password reset, invitation, report download, documentation, webhooks and cross-domain cookies in real browsers.

**Exit:** new public surfaces pass end-to-end checks; old customer paths remain valid; rollback is tested.

### Stage 4 — Optional technical identifier migration

A technical identifier changes only when there is a concrete benefit beyond visual naming.

For each approved change:
- add the new alias before changing producers;
- define explicit precedence and conflict behavior;
- keep consumers able to read the old and new forms during a measured transition;
- emit safe deprecation diagnostics without leaking secrets;
- update SDKs, examples, tests, integrations and generated artifacts;
- retire the old form only after usage evidence and an announced support window.

Examples:
- Environment variables: new name may take precedence when explicitly set; otherwise continue reading the old variable. Conflicting values must produce a clear, secret-safe diagnostic rather than ambiguous behavior.
- CLI names: add an alias while preserving the existing command, flags, output contracts and exit codes.
- Packages: publish a compatibility successor or documented migration only when package ownership and downstream dependency impact are understood.
- APIs and webhooks: use versioned endpoints or explicit aliasing; preserve signatures, idempotency, retry semantics and event meaning.
- Configuration and data paths: retain legacy discovery and perform explicit, journaled migration only where unavoidable.

**Exit:** consumer contract tests pass for old and new paths; no existing integration is silently broken.

### Stage 5 — Data and operational verification

If any data move is approved:
1. Take a consistent backup and prove it can be restored.
2. Record row/entity counts, stable IDs, checksums where appropriate, schema version and encryption-key dependencies.
3. Migrate using a journaled, idempotent process that can resume safely.
4. Verify foreign keys, ownership boundaries, permissions, audit history, encrypted values and representative reads/writes.
5. Keep the old source recoverable until the new path is verified in production.
6. Define rollback before cutover; never make a branding migration the reason to discard or regenerate customer data.

Deploy each affected service from a known commit. Confirm the reported build SHA, health, routes, representative user journeys, integrations, metrics and alerts. Record evidence in the roadmap.

**Exit:** data integrity and production behavior are verified; rollback is available and tested.

### Stage 6 — Deprecation and retirement

- Observe real traffic and integration use of old domains and identifiers.
- Notify affected customers and integrators with a clear timeline and migration instructions.
- Keep compatibility for the committed support window; extend it when telemetry or customer reports show real use.
- Remove an old identifier only when there is evidence it is unused, support and legal obligations are satisfied, and rollback no longer depends on it.
- Archive the migration evidence and update the roadmap.

**Exit:** old path retirement is based on usage evidence, not a cosmetic deadline.

## 6. Acceptance criteria

- Neursive is the strategic suite identity; the existing Recurrsive Analyzer and its technical identifiers remain compatible until their own reviewed migration.
- The domain is owner-registered and trademark advice is recorded before public rollout.
- All four products remain independently useful and independently operable.
- Cross-product interoperability uses explicit, versioned contracts and does not create mandatory runtime dependencies.
- The complete inventory covers repositories, accounts, production, data, domains, integrations, customer configuration, legal and support surfaces.
- Every approved change has a compatibility policy, automated tests, production verification and rollback procedure.
- No customer data is moved or deleted as a side effect of changing a display name.
- The normal user journey becomes simpler; security, consent, authority, privacy, reversibility and truthful failure behavior are not weakened.
- A discovered edge case leads to a reusable mechanism with sensible defaults, not a one-off brand or migration branch.

## 7. Not included in this change

- Buying or reserving Neursive.com.
- Filing a trademark or declaring legal clearance.
- Renaming the GitHub repository, current Analyzer product, packages, CLI, API, MCP identifiers, environment variables, databases, data paths or production services.
- Changing DNS, TLS, OAuth callbacks, GitHub App settings, webhooks or production deployments.
- Renaming Caime, WeRhythm or any other DATA C product.
- Publishing a new logo, website, product promise, pricing or launch announcement.
- Claiming that all four products are implemented, production-ready or externally validated.

This document is a migration plan and initial inventory, not evidence that any migration stage has been completed.
