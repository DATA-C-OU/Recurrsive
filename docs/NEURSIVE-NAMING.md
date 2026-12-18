# Neursive — naming and identifier conventions

**Status:** first-principles proposal, 2026-12-17  
**Authority:** subject to review by the owner-designated Master and affected product owners  
**Scope:** portfolio, product, domain, code, API, schema, event and operational names  
**Tracking:** [Issue #139](https://github.com/DATA-C-OU/Recurrsive/issues/139)

## 1. Naming objective

Names must help a person predict what a thing is responsible for. They should not require the reader to know a product's internal history or brand metaphor.

The current family labels mix different abstraction levels, but that does not by itself prove the customer-facing names are wrong. A portfolio taxonomy, product brand and product-domain term serve different jobs. The proposed words below are a **capability-domain vocabulary for architecture**, not replacement product-family names and not a decision that each domain should have a separate product:

| Current family label | Recommended capability-domain label | Keep as a precise term for |
|---|---|---|
| Connectors | **Integration** | Connector = provider adapter; Provider Connection = configured provider link |
| Brains | **Intelligence** | Brain = Brains product/family term and the defined policy-bound configuration in its specification; never a person, model or unrestricted agent |
| Analyzers | **Assessment** | Analyzer = assessment engine/method or the existing Recurrsive product identity |
| Rhythms | **Orchestration** | Rhythm = a WeRhythm process-definition concept where that word is already meaningful |

These are proposed architecture descriptors only. They are not a public rebrand announcement or approved customer-facing family names. They do not change the owner's four independently useful product propositions or require each product to use only its primary capability domain. The mapping indicates predominant responsibility; products may contain secondary capabilities from other domains. Current suite labels and individual product names remain unchanged pending ratification, audience testing and the legal/public-brand gate.


### 1.1 Alternatives considered

| Domain | Candidate | Assessment |
|---|---|---|
| Integrations | Connectors | Retain as the name of an adapter component, not the whole capability domain. It underspecifies credential governance, inbound events, external effects, verification and receipts. |
| Integrations | Connectivity | Too narrow: it suggests establishing a connection, not safely acting, reading back and proving an effect. |
| Integrations | Integration | Recommended. Names the job of making external systems work together while leaving Connector as one implementation concept. |
| Intelligence | Brains | A potentially memorable product/family metaphor with an existing specification meaning. Keep it if target users understand it, but do not use Brain as a synonym for a person, model, persona or autonomous employee. |
| Intelligence | Cognitive / Cognition | Sounds scientific and can imply validated cognitive capabilities that have not been established. |
| Intelligence | Intelligence | Recommended. Broad enough for retrieval, memory, reasoning and evaluation, while still requiring an explicit task and authority boundary. |
| Assessment | Analyzers | Names the instrument/actor rather than the customer outcome; pluralization also differs from the other abstraction levels. |
| Assessment | Analysis | Clear but can mean any inspection or computation; does not naturally signal a scoped method, evidence, limitations and formal result. |
| Assessment | Assurance | Rejected as the family label because it can over-promise confidence or guarantee. Assurance may be an outcome only where a method truly establishes it. |
| Assessment | Assessment | Recommended. Describes a bounded evaluation and makes room for methods, findings and explicit limitations without promising a guarantee. |
| Orchestration | Rhythms | Distinctive product/domain metaphor, but not self-explanatory as a general capability family; it is already a specific term in WeRhythm. |
| Orchestration | Workflow | Too narrow and can imply linear task sequences; the current process model includes decisions, reconciliation, drift, recovery and human authority. |
| Orchestration | Automation | Too broad and may imply unattended execution; hides the human governance and business process lifecycle. |
| Orchestration | Orchestration | Recommended. Expresses coordinating independent actors, operations and time without assuming a particular workflow engine. |

The terms are useful as **internal capability-domain descriptors** because they name jobs rather than product metaphors. They are not proven to be more memorable, more commercially attractive or legally safer as public marks. Haiky shows that a product may span domains; this must not be used to collapse independently promised product propositions. Keep one primary responsibility for clarity, allow secondary capabilities where useful, and preserve a distinct customer job and standalone path for each of the four products.

## 2. Recommended hierarchy and visible naming

Use:
- **Neursive** — suite/portfolio name.
- **Integration, Intelligence, Assessment, Orchestration** — capability-domain labels.
- **Product name** — proper name chosen for one complete customer proposition; it need not contain the suite name.
- **Product-specific feature and object names** — the words the user needs to understand the product's job.
- **Technical identifiers** — stable machine contracts, chosen for precision and compatibility rather than marketing.

Do not assume every screen, package or runtime service should be prefixed Neursive. Use the suite brand only where the user needs portfolio context. A product must remain identifiable and useful on its own.

### 2.1 Existing products and current identity

| Product / asset | Present identity | Treatment in this proposal |
|---|---|---|
| Suite | Neursive (working strategic identity) | Retain, subject to legal and domain gates |
| Software Analyzer | Recurrsive | Keep product name, domain, repository and all technical identifiers unchanged |
| Operational-control product lineage | WeRhythm | Keep the existing repository and all identifiers unchanged; the open Haiky proposal treats it as source lineage only |
| Relationship-aware communications | Caime | Remains a separate DATA C product; not automatically a Neursive product |
| Intelligence product | Brains specification | Treat as a specification and target domain, not as a launched standalone product |
| Connectors product | Connectors/Girih design direction | Retain as a distinct standalone product proposition; sharpen its customer job and implementation boundary against Haiky's embedded Integration capability. Reuse shared connector primitives only through optional, neutral and independently versioned contracts; do not create a required Haiky dependency |
| Operational intelligence / external-system product | Haiky | Owner-directed successor/upgrade direction from WeRhythm in a separate repository; proposed to span Integration and Orchestration and expose brand-neutral ESIC to consumers. PR #1 remains open; ADRs and Gate 1 are proposals and no runtime is implemented. Treat as the Rhythms successor direction with cross-domain integration capabilities, not as an automatic replacement for the independent Connectors proposition. |

A suite name does not override a product's own naming authority. Do not rename products, repositories, domains, packages, APIs, tables, configuration keys or deployment services through a global string replacement.

## 3. Canonical terms by capability domain

### 3.1 Integration

**Collision warning:** Caime's primary domain object is a person-to-person **Connection**. In new portfolio-level documentation and cross-product contracts, use **Provider Connection** (or a clearly namespaced local term) for an external provider/account link. Existing WeRhythm and other local schema/API names are not renamed by this recommendation.

| Preferred term | Definition | Avoid using it to mean |
|---|---|---|
| Provider | External system/service | Connector package |
| Connector | Adapter implementation for a provider/protocol | Authorized account/link |
| Provider Connection | Configured relationship to a provider/account/environment | Adapter itself or a person-to-person relationship |
| Provider Capability | Declared operation/read supported by a connector version | Generic product capability or user permission |
| Grant | Credential/delegated authorization with defined scope and lifecycle | Process approval |
| Command | Request to perform one operation | Completed effect |
| Attempt | One execution attempt | Logical command across retries |
| Receipt | Provider/worker acknowledgement or response | Read-back verification |

Use precise capability verbs such as read, list, check, create, update, delete, send or domain-specific operations. Declare provider-specific semantics, authorization requirements, idempotency and verification behavior; never pretend all connectors behave identically.

### 3.2 Intelligence

| Preferred term | Definition | Avoid using it to mean |
|---|---|---|
| Intelligence Profile | Versioned configuration for tasks, sources, memory and provider policy | Human-like persona |
| Task | Versioned, bounded reasoning contract | Free-form prompt |
| Context | Inputs assembled for one run | Permanent memory |
| Source / Source Version | Origin and exact revision of information | Generated summary |
| Claim | Statement made by a source, person or computation | Accepted fact |
| Inference | Derived claim | Direct observation |
| Citation | Pointer from a claim to source/version/span | Generic bibliography |
| Memory Item | Governed retained information | Cache or transcript |
| Run | One execution of a Task | Intelligence Profile |

Avoid agent unless the architecture means a software actor with explicitly bounded autonomy. Avoid Brain thinks/knows/remembers in user promises. A model is a provider used by a task, not the product's identity or authority.

### 3.3 Assessment

| Preferred term | Definition | Avoid using it to mean |
|---|---|---|
| Subject | What is being assessed | Authenticated actor |
| Scope | Which parts/evidence are included | General permissions |
| Method | Versioned evaluation logic | Finding |
| Assessment | One scoped evaluation/run or its declared result set | General business health |
| Finding | Method-produced conclusion with evidence and limits | Ticket or task |
| Severity | Consequence category under a declared method | Confidence |
| Confidence / Basis | Calibrated estimate or explicit basis with methodology | Truth or certainty |
| Opportunity | Product-specific grouped unit for prioritization/action | Universal ontology term |
| Decision | Authorized disposition by an entitled actor | Recommendation |
| Assessment Follow-up | What a later assessment observes about whether a prior finding persists, changes or regresses | A WeRhythm Process Outcome or proof that a change was beneficial |

Use exact names for product-specific scores and formulas. Never use risk, health, quality or confidence as a numeric field unless its population, formula, evidence and limitations are defined.

### 3.4 Orchestration

| Preferred term | Definition | Avoid using it to mean |
|---|---|---|
| Process Definition | Versioned governed specification | One running process |
| Process Instance | One execution of a definition | Definition/template |
| Trigger | Event/request/time condition that may start a process | Approval |
| Transition | Managed business change/state transition where domain-defined | Generic UI animation |
| Step | Unit in a process definition/instance | Provider attempt |
| Approval | Process-level authorized decision | Connector Grant |
| Process Outcome | Required business-state condition with its own verification rule | Analyzer follow-up status or generic product success type |
| Reconciliation | Comparison of expected and observed state | Generic success |
| Break | Governed exception requiring attention | Any warning or notification |
| Recovery | Auditable action to address an exception | Hidden retry |

Keep Rhythm as a local term where WeRhythm's domain has explicitly defined it. Do not rename all workflows, schedules or recurring tasks to Rhythms.


### 3.5 Haiky operation terms (proposed, not accepted)

Haiky's current open Master/ADR proposal uses terms that need precise names because they carry authorization and execution semantics:

| Preferred term | Definition | Avoid using it to mean |
|---|---|---|
| Provider Capability | Versioned, typed read/event/effect declaration from an admitted connector | Generic feature capability or a permission grant |
| Provider Grant | Scoped provider authorization/credential | Process approval or user consent for an unrelated purpose |
| Operation Intent | Durable request for one exact external operation, before dispatch | Model tool call or completed effect |
| Approval Binding | Versioned immutable operation representation to which approval applies | Approval of a similar request with altered target/parameters |
| Execution Attempt | One dispatch attempt | Logical operation across retries |
| Operation Outcome | Result such as pending, succeeded, failed, partially_succeeded, denied, canceled or unknown, under the proposed contract | Process Outcome or assessment follow-up |
| Evidence Assurance | Basis such as provider acknowledgement/event/read-back, human attestation, internal inference or unverified | Operation outcome or a generic confidence score |
| Provider Receipt | A provider response/acknowledgement or event | Proof that the final state predicate is true |
| Provider Observation | Scoped provider read/report with source and time | Inference or human attestation |

These are candidate Haiky domain terms. Do not introduce them as shared schemas or enums until the Haiky product owner accepts the contract, and do not copy them into Caime or Recurrsive as their own domain types.


### 3.6 ESIC — neutral protocol name, not a product brand

**External System Integration Contract (ESIC)** is the proposed brand-neutral contract candidate associated with Haiky. It is not a product, product family or Neursive shared runtime.

Naming rules for this boundary:
- The protocol, schemas, operation-binding envelope, event types, connector identifiers and consumer SDK primitives must not contain Haiky or Neursive branding.
- Haiky may implement and expose the contract; other products may consume it without adopting Haiky's UI, memory, user database, organization model, account structure or workflow semantics.
- The protocol name and version do not imply acceptance. ESIC 0.1.0 is the original draft baseline and ESIC 0.2.0-draft.2 is a separately delivered candidate; neither is an owner-approved production interface in the reviewed Haiky PR.
- Do not copy ESIC's proposed types into Caime or Recurrsive domain models. Consumer adapters map the neutral contract into their own bounded contexts.

## 4. Cross-domain naming rules

- **One concept, one preferred word in a bounded context.** Synonyms may appear in prose but should not be alternate field names.
- **One word may have separate meanings only with explicit context.** Use a qualified name when the term crosses a context boundary.
- **Never reuse an enum merely because the values look similar.** Map semantics explicitly.
- **Prefer domain nouns over architecture metaphors.** A metaphor may be a product brand, not an API contract.
- **Prefer verbs for commands and past-tense verbs for events.**
- **Separate human labels from machine identifiers.** A translated display name must not change an event type or database key.
- **Avoid unexplained acronyms, codenames and abbreviations.** Use full descriptive names in public docs and API descriptions.
- **No universal in a name unless the implementation truly covers its declared scope and conformance tests prove it.**
- **Avoid AI as a generic prefix for each feature.** State what the capability does and what the model is allowed to do.
- **Avoid naming by implementation technology** unless the technology is genuinely part of the contract.

## 5. Machine naming conventions

These are target conventions for new contracts and new code. They do not authorize bulk renaming of existing contracts.

| Surface | Convention | Example / note |
|---|---|---|
| Domain types | Singular domain nouns | Connection, Grant, Finding, Assessment, Transition |
| Collections | Plural nouns | connections, findings, assessments |
| TypeScript types | PascalCase | AssessmentRun, EvidenceReference |
| TypeScript values/functions | camelCase | recordObservation, verifyOutcome |
| JSON fields | camelCase | observedAt, sourceVersion |
| Filenames/directories | Follow repository language convention; prefer kebab-case for new neutral docs/modules | Do not reformat a repository wholesale |
| Environment variables | Product/system prefix + setting in UPPER_SNAKE_CASE | New names only; never log secret values |
| Event types | Stable reverse-domain namespace + bounded-context + aggregate + past-tense event | com.datac.neursive.assessment.finding.created (example only; namespace ownership must be verified) |
| Command names | Explicit imperative verb + subject | verify-outcome, create-connection |
| Schema identifiers | Stable canonical URI, immutable version reference where needed | Product owns its schema namespace |
| Error codes | Stable machine-readable, namespaced code | Human message is separate and localizable |
| IDs | Opaque, stable identifiers | Do not encode mutable labels, names, statuses or deployment paths into IDs |
| Timestamps | Field name expresses time meaning; serialized as timezone-aware ISO 8601/RFC 3339 | occurredAt is not recordedAt |
| Money | Decimal/integer minor units with explicit ISO currency code and defined precision | Never rely on binary floating-point for financial amounts |
| Versions | Separate product release, API contract, event schema, domain definition and data schema versions | Do not call all of them version without a qualifier |

The exact package, route, environment-variable and code-style conventions remain product-owned. New conventions must fit the language and tools of that repository rather than creating a separate naming bureaucracy.

### 5.1 API paths and operations

For new HTTP APIs:
- use resource-oriented nouns for collections and resources;
- use explicit subresources for lifecycle/decision operations when they have distinct authorization or audit meaning;
- expose stable machine error codes and structured validation errors;
- distinguish synchronous validation/acceptance from asynchronous completion;
- document idempotency, concurrency, pagination, filtering, rate limits and error behavior;
- publish and test an OpenAPI description.

Do not force one path prefix or API shape across current products. /v1 and /api/v1 are existing compatibility surfaces; neither is renamed by this proposal.

### 5.2 Event names

For externally consumed events, prefer:

    <owned-namespace>.<bounded-context>.<aggregate>.<past-tense-event>

Example only:

    com.datac.neursive.assessment.finding.created
    com.datac.neursive.orchestration.transition.blocked
    com.datac.neursive.integrations.command.received

The namespace must be controlled by the owning organization and product; the examples are not approved schema registrations.

Events describe an occurrence (created, approved, blocked, attempted, observed, verified, revoked). Commands describe intent (create, approve, execute, verify, revoke). Never reuse the same event type with a different meaning. Version the schema separately from the event type when the contract design supports it.

### 5.3 Contract and version rules

- Public HTTP APIs are described with a supported OpenAPI 3.2.1 document and compatible schema dialect.
- Event contracts are described with AsyncAPI 3.1.0 where event-driven interoperability exists; CloudEvents 1.0.2 is a candidate envelope, not a required broker.
- Schemas have an owner, stable $id/URI, contract version, examples and compatibility tests.
- Prefer additive optional fields and tolerant readers; reject unknown security-critical values rather than silently dropping them.
- A field's type, units, nullability, meaning and authority are part of the contract.
- Do not repurpose a field or enum value. Add a new one or version the contract.
- Breaking changes require consumer inventory, a deprecation window, compatibility tests and a rollback plan.
- A product may keep its own contract tooling where it already provides stronger guarantees.

## 6. Identifier design

IDs identify records; they should not carry mutable meaning.

Prefer opaque stable identifiers that:
- are unique within their declared owner/boundary;
- survive display-name changes;
- are not derived from email, phone number, secret, tenant label or mutable natural key;
- do not grant access merely because someone knows them;
- can be mapped to another product's ID through an explicit, permissioned mapping.

For cross-product references, carry owner product/context, resource type, opaque ID and schema/contract reference. The reference is not a bearer credential and must be resolved under caller authorization.

Do not standardize UUID version, ULID, Snowflake or URI format across all existing products without a real interoperability need. Standardize semantics and uniqueness first; choose storage representation per product.

## 7. Architecture descriptors versus public product names

Use Integration, Intelligence, Assessment and Orchestration as internal architecture descriptors where they improve precision. Do not automatically display them as Neursive product families.

The customer-facing product catalog must be decided from complete standalone propositions, not from a capability taxonomy. Haiky may span Integration and Orchestration. Brains may provide a standalone Intelligence proposition. Recurrsive is the current software Analyzer. Those mappings are hypotheses and product-owner decisions, not a one-to-one suite structure. Preserve the existing Neursive portfolio labels until an explicit portfolio review determines whether to retain, consolidate, rename or retire any family.

Avoid:
- Neursive OS, unless a real and separately validated operating-system product is defined;
- Neursive Platform as a claim of a shared runtime/control plane that does not exist;
- Neursive AI as a catch-all family;
- calling all products agents;
- implying that an architecture family label is a product already available for purchase.

Before public launch, test clarity with target users and obtain trademark counsel's advice for the suite word mark, family descriptors and lockups. Domain/social availability is not trademark clearance.

## 8. Naming decision gate

For every candidate family, product, feature, domain object, API field or event:
1. State the user/domain concept in one plain sentence.
2. Identify the owner and bounded context.
3. Check whether the word already has a different meaning in another product.
4. Search code, docs, APIs, events, databases and public use for collisions.
5. Test whether an engineer and a customer infer the same responsibility from the name.
6. Check translation, pronunciation and unintended meaning in the intended markets.
7. Check trademark/domain/social risk separately for public brands.
8. Define old-name aliases and compatibility requirements where a technical identifier already exists.
9. Add a lint/conformance check only when the naming rule is mechanical, stable and enforceable.
10. Record the decision and alternatives; do not keep a rejected name as a hidden parallel synonym.

## 9. Immediate non-actions

Until the owner and the designated Master approve the proposal:
- do not rename DATA-C-OU/Recurrsive, @recurrsive/*, the recurrsive CLI, RECURRSIVE_*, .recurrsive/, api.recurrsive.com, app.recurrsive.com or current production project/service names;
- do not rename WeRhythm, Haiky, Caime or their repositories, APIs, schemas, databases or deployment names;
- do not replace existing Brain, Analyzer, Rhythm, Transition, Opportunity, Connection, Entity or Fact types in product code;
- do not create a universal brand/runtime abstraction merely to centralize labels;
- do not claim family products are launched, independent or externally validated because their names are present in this document.

## 10. Acceptance criteria

A naming system is successful when:
- every name signals one responsibility at its level;
- architecture descriptors are precise, while customer-facing product names are understandable to their intended users;
- the same term means the same thing inside its bounded context, and cross-product mappings state non-equivalence;
- mappings across contexts preserve non-equivalence explicitly;
- display names can change without changing IDs or API contracts;
- event, schema, API and version naming is testable;
- deprecated names remain compatible for their promised support window;
- no public claim outruns product evidence or legal clearance.


## 11. Plugin and extensibility vocabulary

Use **Plugin** for an installable bundle in a host that supports extensions. For portable agent-oriented bundles, use Agent Plugins 1.0.0 unchanged: `plugin.json`, `skills/` and `mcp.json`. Do not redefine those core fields or package locations.

Use **Product extension** for an addition that is specific to one host and outside the portable Agent Plugins core. A host may use a namespaced extension directory where appropriate, with a separately versioned host contract.

Do not use Plugin as a synonym for Connector, Provider Connection, Grant, Capability, Tool, Operation or Workflow.

Do not brand a Neursive-wide directory as **Neursive Plugins** yet. A future curated index is possible if real cross-product packages and a shared discovery need emerge. Caime and other independent products may support Agent Plugins without becoming Neursive products.
