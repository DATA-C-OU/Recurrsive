# Cross-product reality audit

**Audit date:** 2026-12-14  
**Owner:** DATA C  
**Status:** Read-only source audit of the three product repositories. Findings are design decisions and evidence notes, not permission to change another repository.  
**Suite basis:** [Portfolio charter](PORTFOLIO.md)

## 1. Executive result

The four-product portfolio is coherent, but it is not four existing standalone products today.

- **Caime** is a relationship-aware communication product. It has its own personal and organizational integration catalogue, substantial domain-specific intelligence, user-controlled memory and bounded assistant reasoning. It is not a generic Connectors or Brains product, and it is not an organizational transition orchestrator.
- **WeRhythm** is the existing operational-control / Rhythms product. Its core owns business-change meaning, lifecycle, policy, coordination and reconciliation. Its in-repository connector package is extensive and deeply tied to WeRhythm's capability, risk, identity and evidence contract. Its AI is bounded assistance over the WeRhythm domain, not a standalone Brain.
- **Recurrsive** is the existing Analyzer product. It has a deterministic repository-analysis pipeline and a narrowly bounded model-explanation layer. It does not currently contain a general Connectors product, a Brain product or a process-orchestration product. Its old generic collectors were removed because product code did not import them.

The correct next move is **not** to merge these codebases, move their domain models into a shared package, or copy a product's AI into Brains. Preserve each product's own meaning and use shared contracts only where there is a proven, repeated primitive to share.

## 2. Scope, evidence and limits

This is a static source audit of current repository documentation, selected source files, repository metadata, branch/PR metadata and the current Boards. It does not claim to be a full line-by-line review of every file, a local build/test run, an external usability study, a legal review, or a live customer transaction.

| Repository | Visibility | Main commit reviewed | Relevant governing material |
|---|---|---|---|
| [Caime](https://github.com/DATA-C-OU/Caime) | Private | `d84d7a22961fa011af7ce9dedfd855af66cd4a92` | `AGENTS.md`, `CLAUDE.md`, `docs/GOAL.md`, `docs/PRD.md`, `docs/PRODUCT-REVIEW.md`, `docs/ARCHITECTURE.md`, `docs/handbook/integrations.md`, `docs/handbook/cai-memory.md`, `docs/handbook/cai-reasons.md` |
| [WeRhythm](https://github.com/DATA-C-OU/WeRhythm) | Private | `1258fdc47867e3ceb97550488abc9474465ac8da` | `AGENTS.md`, `CLAUDE.md`, `docs/GOAL.md`, `docs/PRODUCT.md`, `docs/ARCHITECTURE.md`, `docs/CONNECTORS.md`, `docs/QUALITY.md`, `docs/ROADMAP.md`, Board issue #29 |
| [Recurrsive](https://github.com/DATA-C-OU/Recurrsive) | Public | `93ace97c41ce1955a412d434de01f3b7e774b33f` | `AGENTS.md`, `CLAUDE.md`, `docs/PORTFOLIO.md`, `docs/STRATEGY.md`, `docs/ARCHITECTURE.md`, `docs/ROADMAP.md`, engine/analyzer/reasoning source |

Evidence is classified as follows:
- **Implemented in the repository:** code or tests exist. This alone does not prove a production release.
- **Released/deployed:** a repository's own release or live-host record says which commit is running.
- **Externally used:** a person or organization outside the makers has used the product in its real operating environment and an outcome has been observed.
- **Commercially validated:** independent buyers demonstrate willingness to pay or a repeatable paid use case.

These are separate claims. A contract, a configured tenant, a passing test, a live endpoint and an external user's observed outcome are not interchangeable.

### Repository authority is part of the audit

The Caime Board and `AGENTS.md` identify **Cai Code** as the active Master. Its Board issue #8 records that the acting role returned to Cai Code on 2026-12-13. WeRhythm's Board issue #29 says its Master session is holding until its weekly usage reset on 2026-12-17; it says a new acting Master must be named by the owner. This audit does not designate this session as either repository's Master.

Accordingly, Caime and WeRhythm were inspected read-only. No branch, file, PR, approval, merge, production setting, customer connection or secret in either repository was changed. Product recommendations below are for the owner's portfolio decision and must be handed to the respective repository Master for implementation and release. Recurrsive is the repository in which this portfolio documentation is recorded.

## 3. Product mapping

| Current product | Connectors | Brains | Analyzers | Rhythms |
|---|---|---|---|---|
| Caime | **Product-specific integration experience exists.** Person-authorized accounts and listed destinations, permissions/uses, apps, webhooks and SDK. Not a neutral integration runtime. | **Substantial product-specific intelligence exists.** Message understanding, Cai, read-only reasoning tools, suggestions, explicit memory and answer checking. Not a suite-wide Brain. | No independent Analyzer product found. Heuristics that classify messages are part of Caime's communication domain, not the Analyzers product family. | Personal actions, waiting, requests, reminders, meetings, bookings and automations exist. They do not establish WeRhythm-style organization-wide transition orchestration and reconciliation. |
| WeRhythm | **Substantial connector implementation exists inside the product.** A manifest/capability contract, provider adapters, credential and grant handling, certification, events and verified effect mechanics. Not yet proven as a separately deployed/licensed Connectors product. | Bounded AI assistance exists inside the WeRhythm domain. It may interpret, map, draft or explain; typed policy/runtime/observations/reconciliation remain authoritative. Not a separate Brain. | No independent Analyzer product found. Reconciliation and readiness checks are part of Rhythms' control logic, not a general-purpose Analyzer. | **Existing core product.** Business changes, Rhythms, transitions, policies, coordination, attempts, observations, reconciliation, Breaks, outcomes and evidence. |
| Recurrsive | No current standalone Connectors product. Repository credentials, Prometheus reads and webhooks are product-specific access paths. The former generic collectors were removed because nothing in product code imported them. | **Narrow explanation capability exists.** A model explains deterministic opportunities and fix plans under schema/evidence constraints. Not general knowledge, memory or autonomous reasoning. | **Existing first product.** Deterministic repository extraction, typed facts, knowledge graph, rules, findings, ranked opportunities and later re-analysis. | No process lifecycle or business orchestration product found. |

## 4. Caime — keep the intelligence relationship-aware

### What exists

Caime's own product definition is a relationship-aware communication platform. Its primary object is the connection between two people, not a chat. The app and server share `packages/core`, which holds the API contract, taxonomy, privacy, attention/policy logic, message intelligence, search and the product's Connectors catalogue.

The product's Connectors are explicitly user-centred:
- **Authorized:** Caime performs a supported operation through an account the person connected; the provider's answer supports confirmation.
- **Listed:** Caime opens the chosen destination with the information it can fill; the person completes or confirms it there.
- One connected account may support several declared uses; the person can narrow those uses.
- Organization apps, personal access tokens, webhook delivery and OAuth have their own explicit scope, route and permission rules.

That is materially different from WeRhythm's tenant-level capability/act model and from a neutral developer connector runtime.

Caime's intelligence is deeper than a model wrapper:
- Deterministic message understanding extracts communication mode, questions, requests, commitments, decisions, dates, amounts, links and topics across English, Arabic varieties, French and Turkish.
- Cai uses read-only tools to search or calculate from the person's permitted records; answers cite sources and are checked against them.
- Suggestions do not become facts until a person accepts them.
- Explicit remembered notes have their own scope, retention/forget controls and narrow readers; the memory handbook states that only Cai's answer path reads those notes.
- Model output is returned as a draft/suggestion and is not silently applied; age, privacy and AI-on/off conditions gate use.

### Portfolio decision

**Keep Caime's intelligence inside Caime where it expresses Caime's relationship model.** It can consume a future Brains API for generic, permission-aware retrieval or model operations, but do not move its relationship inference, actions, suggestions, Cai persona, answer checker or personal notes wholesale into Brains.

The same rule applies to Connectors: Caime's authorized/listed personal connector catalogue and UX remain part of Caime. A shared runtime may replace duplicated security/transport mechanics behind an adapter, but must preserve Caime's own consent, per-account uses, data-minimization and privacy model.

Caime has actions, requests, waiting items, reminders, meetings and automations. Those are not automatically Rhythms. They are meaningful personal/relationship objects in Caime; WeRhythm's unit is a business transition whose expected cross-system state is reconciled with evidence. Do not rename Caime's action model as a Rhythm or transfer it merely because both products schedule work.

### Evidence still required

The December 13 whole-product review is explicitly synthetic and desk-based, not customer interviews or external usability evidence. The repository's roadmap still identifies real phone/store distribution, accessibility/provider checks and public claim boundaries as outstanding. The Board also shows active work on intelligence quality and on an independently authored unseen evaluation set. None of those should be upgraded into external user validation or broad product readiness.

## 5. WeRhythm — keep process meaning in Rhythms, adapter mechanics in Connectors

### What exists

WeRhythm is an operational control system. Its product question is whether the intended state of an organizational change came to be and what proves it. Its success unit is a verified outcome, not a successful step or HTTP response.

The domain includes:
- Entities, facts, events and source observations.
- Versioned Rhythm documents and their triggers, premises, policies and expected outcomes.
- Transitions, decisions, approvals, actions and append-only attempts.
- Provider observations and human attestations with source/trust standing.
- Reconciliation results such as aligned, drift, unknown, conflict, stale and unauthorized.
- Breaks, governed recovery and evidence-backed completion.

WeRhythm's `packages/core` owns capability meaning, policy, coordination, idempotency, attempts, certainty, observation, evidence, reconciliation and recovery. `packages/connectors` owns provider mechanics through a manifest/capability contract. An act is not activated without a declared verification capability. A timeout or lost connection yields unknown; the runtime reads the provider back before deciding whether retry is safe.

The connector package is substantial: provider-specific adapters, a shipped-manifest registry, catalogue, certification code, attestation, event/webhook handling, credentials/grants and workload identity. The provider's own system remains the source of truth for what its operation did.

### Portfolio decision

**WeRhythm maps to Recurrsive Rhythms as the current product implementation.** Its process-level meaning and product surfaces should remain in WeRhythm's domain. The suite decision does not authorize a repository rename, brand replacement or schema migration.

Its current `packages/connectors` is not a drop-in standalone Connectors product. It depends on WeRhythm's:
- capability vocabulary and canonical fact model;
- tenant/principal and identity-resolution semantics;
- Rhythm risk, policy and approval rules;
- action/attempt/idempotency and unknown-certainty model;
- verification/read-back and reconciliation contracts;
- product-specific UI and lifecycle.

Those are not generic connector mechanics. They are the receiving product's semantics. A future Connectors product can reuse an adapter through a versioned kit or conformance adapter, but must not absorb WeRhythm's business model or force all consumers to adopt it.

### Commercial and operational evidence

WeRhythm's Board/roadmap reports an operating deployment and a signed US Polo Enterprise contract, but also explicitly states that WeRhythm has **not yet entered real production use**: the `data-c` tenant is QA/certification, and trial runs are not customer production usage. The production watch has been reporting trial-run alerts. The owner also has outstanding customer/live-proof and integration steps. Therefore:
- A live host is not evidence of an active customer's production use.
- A signed contract is not evidence the people have adopted the product or that intended outcomes have been verified in their real environment.
- Connector source files and certification harnesses are not proof that every provider is certified or customer-ready.

## 6. Recurrsive — keep the Analyzer narrow and evidence-led

### What exists

Recurrsive has one pipeline used by CLI, server and MCP: inventory, extraction, graph, deterministic analyzer rules, opportunity construction and ranking. The engine extracts typed facts from TypeScript/JavaScript and Python repositories; the Analyzer package evaluates those facts and produces evidence-backed findings; the opportunities package ranks work. Deterministic outcomes remain the source of truth.

The model layer is deliberately narrower than a general Brain. `packages/reasoning` explains deterministic opportunities in project context. Its schema constrains the response, rejects unsupported figures, limits the locations it can explain and leaves scores, severity, priority and impact calculations to deterministic code. It cannot add findings or change numeric results.

The old `packages/collectors` tree was removed on 2026-12-06 because product code never imported it. Recurrsive still has product-specific integration paths—private repository credentials, push/webhooks and a configured Prometheus metrics read—but it does not currently expose a general connector manifest/runtime or a broad catalog of adapters.

### Portfolio decision

**Recurrsive remains the first Analyzers product.** Preserve the present software-analysis promise and its explicit unsupported areas. Do not broaden its product claims because the suite now contains Brains, Connectors or Rhythms.

The current explanation step may become a Brain consumer later, but its output must remain explanatory. Findings, severity, confidence basis, rank, effort and impact stay controlled by the deterministic Analyzer contracts and measured evidence. A Brain cannot become the verdict engine.

Recurrsive currently has no product-level workflow/lifecycle runtime. A decision, opportunity status or scheduled report is not a general-purpose Rhythm.

## 7. What can be reused, and what must remain local

The source review confirms repeated engineering concerns, not a single existing shared implementation. Candidate shared primitives include:

| Candidate primitive | Present evidence | Safe shared boundary | Keep product-specific |
|---|---|---|---|
| Secret custody and rotation | Caime seals account/app secrets; WeRhythm seals tenant connection secrets/grants; Recurrsive stores repository/webhook credentials encrypted. | A vault/key-reference primitive, envelope encryption, rotation/reseal mechanics, access audit, secret redaction. | Consent, credential ownership, actor/tenant binding, purpose and which secret may reach which operation. |
| Outbound destination safety | Each product has outbound-network boundaries for its own integration needs. | URL parsing, DNS/IP checks, redirect policy, egress allow-lists, size/time limits and safe transport defaults. | Product's authorization, destination purpose, tenancy, data classification and user-facing disclosure. |
| Webhook integrity and delivery | Each has signed delivery/event patterns and retries. | Signature verification primitives, replay-window helpers, stable delivery IDs, bounded retry/backoff, delivery evidence. | Event meaning, subscriptions, recipient scope, deletion semantics, product-specific webhook contract. |
| External effect lifecycle | WeRhythm has intent-before-effect, attempts, idempotency, certainty and read-back; Caime has provider-backed authorized actions; Recurrsive's current external writes are much narrower. | A neutral effect envelope and conformance suite for dispatch, idempotency, timeout/unknown and evidence receipts. | WeRhythm's business outcomes, Caime's personal-consent actions, and any other consumer's business meaning or approval chain. |
| Provider adapters and certification | WeRhythm has a deep provider package and certification suites; Caime has its own provider implementations and integration catalogue. | Versioned adapter kit, manifest schema, test harness and levels such as declared/tested/certified. | Feature/capability semantics, provider-specific permissions, trust thresholds and the product's own UX. |
| AI model execution controls | All three products have bounded model calls for distinct jobs. | Provider adapter interface, usage ledger, policy/budget enforcement, structured-output validation and evaluation harness. | Domain context, memory policy, answer meaning, accepted facts, Analyzer verdicts and Rhythm authority. |
| Provenance and evidence references | All three retain some source/evidence context, with different shapes and certainty rules. | Cross-product source reference, timestamp, version, provenance and evidence-standing conventions. | The domain-specific meaning of an observation, suggestion, finding, attestation, attempt, answer or reconciliation. |

### Explicit non-reuse decisions

1. Do not share one user/tenant/account database. Identity models and security contexts differ.
2. Do not put Caime's relationship graph, personal memory or privacy policy into a suite-wide memory store.
3. Do not move WeRhythm's Rhythm schema, policy engine, transition state machine or business reconciliation into Connectors or Brains.
4. Do not move Recurrsive's rules, ranking formula or Analyzer verdicts into a model-driven Brain.
5. Do not restore Recurrsive's removed collectors solely to make the suite diagram look symmetrical.
6. Do not force one generic capability interface to erase differences between a personal account integration, a tenant-authorized enterprise effect and a repository analysis.
7. Do not require all products to use a common cloud, control plane, billing system or identity provider.

### Recommended extraction sequence

If the Connectors product is built, extract only after a representative vertical slice passes conformance in its own repository and is adopted by at least two products without weakening either product's existing contract.

A sensible first slice is:
1. credential reference/custody and secret-redaction contract;
2. outbound destination guard;
3. one neutral effect-intent/attempt record with idempotency and unknown handling;
4. signed webhook delivery and bounded retry;
5. a provider adapter kit with an explicit read-back contract and independently run conformance tests.

Do not first extract all adapters or create a universal capability list. Keep each product's adapter as the product-owned integration until a neutral kit can express its actual semantics. The Girih design is a proposal for such a product, not evidence that the standalone runtime or a production connector service already exists.

## 8. Product readiness by family

| Family | Current implementation | Standalone product readiness | Next honest proof |
|---|---|---|---|
| Connectors | Product-specific connector capabilities in Caime and a substantial WeRhythm connector package; the proposed neutral runtime/kit remains separate design work. | Not established as an independently deployed, independently priced product. | Build and test a neutral runtime + adapter kit; adopt it through two genuinely different product contracts; validate outside developer demand before pricing. |
| Brains | Substantial domain AI in Caime; bounded interpretive AI in WeRhythm; explanation-only AI in Recurrsive. | No separate Brain product or standalone API/service/UI evidenced. | Full product specification, security/data model, independent console/API, external design partners and a measured evaluation set. |
| Analyzers | Recurrsive's existing code-analysis product. | Existing independent product surface; its broader category is not validated. | External teams using it on real repositories and observed outcomes; preserve the current scope meanwhile. |
| Rhythms | WeRhythm's operational-control system and runtime. | Existing integrated product, but owner says customer production use and first external outcomes are not yet demonstrated. | First customer's live transition(s), provider-certified read-back, production observation and an externally observed outcome. |

## 9. Next decisions

**Decided by this audit**
- Preserve the current three product domains and their own Masters and release processes.
- Treat WeRhythm as the current Rhythms implementation, Recurrsive as the first Analyzers implementation, and Caime as an independent DATA C product and potential consumer—not as a fourth/fifth product to absorb.
- Treat existing Caime, WeRhythm and Recurrsive AI as domain-specific capabilities, not a finished shared Brain.
- Share only neutral, versioned primitives when the same contract can be adopted by more than one product without loss of meaning or security.
- No repository, package, schema, database, account system or production deployment is migrated by this audit.

**Next, in order**
1. Ratify the Brains product definition in [BRAINS.md](BRAINS.md); this file is a product specification, not a claim of implementation or market validation.
2. Define the Connectors product's neutral specification and first conformance slice based on the Girih proposal and the actual integration boundaries above.
3. Have each repository's designated Master map the safe adapter/reuse opportunities against current active branches and PRs before any extraction.
4. Validate each product independently with external users and real operational outcomes. No pricing or product-market-fit claim is inferred from source code, deployment or a contract alone.

## 10. Source map

All links below point to the audited repositories and their current `main` documentation or relevant source:
- Caime: [GOAL](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/GOAL.md), [PRD](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/PRD.md), [Product refinements](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/PRODUCT-REVIEW.md), [Architecture](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/ARCHITECTURE.md), [integrations handbook](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/handbook/integrations.md), [memory handbook](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/handbook/cai-memory.md), [reasoning handbook](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/docs/handbook/cai-reasons.md), [connector catalogue](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/packages/core/src/connectors.ts), [message intelligence](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/packages/core/src/intelligence.ts), [AI routes](https://github.com/DATA-C-OU/Caime/blob/d84d7a22961fa011af7ce9dedfd855af66cd4a92/apps/server/src/modules/ai.ts).
- WeRhythm: [Product](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/docs/PRODUCT.md), [Architecture](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/docs/ARCHITECTURE.md), [Connectors contract](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/docs/CONNECTORS.md), [Quality](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/docs/QUALITY.md), [connector manifest](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/packages/connectors/src/contract.ts), [connector runtime boundary](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/packages/connectors/src/connector.ts), [execution certainty](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/packages/core/src/execution.ts), [reconciliation](https://github.com/DATA-C-OU/WeRhythm/blob/1258fdc47867e3ceb97550488abc9474465ac8da/packages/core/src/reconcile.ts), [Board](https://github.com/DATA-C-OU/WeRhythm/issues/29).
- Recurrsive: [Portfolio](PORTFOLIO.md), [Strategy](STRATEGY.md), [Architecture](ARCHITECTURE.md), [engine pipeline](https://github.com/DATA-C-OU/Recurrsive/blob/93ace97c41ce1955a412d434de01f3b7e774b33f/packages/engine/src/pipeline.ts), [model explanation](https://github.com/DATA-C-OU/Recurrsive/blob/93ace97c41ce1955a412d434de01f3b7e774b33f/packages/reasoning/src/explain.ts).

Source-derived statements are bounded by the dated commits above. This audit does not change the authoritative source docs of Caime or WeRhythm.
