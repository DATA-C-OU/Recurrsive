# Neursive — naming and identifier conventions

**Status:** first-principles proposal, 2026-12-17  
**Authority:** subject to review by the owner-designated Master and affected product owners  
**Scope:** portfolio, product, domain, code, API, schema, event and operational names  
**Tracking:** [Issue #139](https://github.com/DATA-C-OU/Recurrsive/issues/139)

## 1. Naming objective

Names must help a person predict what a thing is responsible for. They should not require the reader to know a product's internal history or brand metaphor.

The current family labels mix different abstraction levels: a connector is an adapter; a brain is a metaphor; an analyzer is a tool; a rhythm is a domain construct. The recommended target family vocabulary is parallel and job-oriented:

| Current family label | Recommended capability-domain label | Keep as a precise term for |
|---|---|---|
| Connectors | **Integration** | Connector = provider adapter; Connection = configured provider link |
| Brains | **Intelligence** | Brain = legacy/product name or a precisely defined profile only if retained; prefer Intelligence Profile |
| Analyzers | **Assessment** | Analyzer = assessment engine/method or the existing Recurrsive product identity |
| Rhythms | **Orchestration** | Rhythm = a WeRhythm process-definition concept where that word is already meaningful |

These are proposed architectural/family descriptors, not a public rebrand announcement. Current suite labels and individual product names remain unchanged until the portfolio owner approves a naming decision and the legal/public-brand gate is complete.


### 1.1 Alternatives considered

| Domain | Candidate | Assessment |
|---|---|---|
| Integrations | Connectors | Retain as the name of an adapter component, not the whole capability domain. It underspecifies credential governance, inbound events, external effects, verification and receipts. |
| Integrations | Connectivity | Too narrow: it suggests establishing a connection, not safely acting, reading back and proving an effect. |
| Integrations | Integration | Recommended. Names the job of making external systems work together while leaving Connector as one implementation concept. |
| Intelligence | Brains | Memorable metaphor, but can imply an anthropomorphic being, agent or universal mind. It is ambiguous in both product and code. |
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

The recommended terms are semantically clearer as **capability-domain descriptors**. They are not proven to be more memorable, more commercially attractive or legally safer as public marks. Test comprehension with target users and obtain counsel's review before any public family-name decision.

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
| Operational-control product | WeRhythm | Keep product identity and its own Rhythm/Transition language pending its product Master's review |
| Relationship-aware communications | Caime | Remains a separate DATA C product; not automatically a Neursive product |
| Intelligence product | Brains specification | Treat as a specification and target domain, not as a launched standalone product |
| Integration product | Connectors/Girih design direction | Treat as a proposal until a standalone product boundary, implementation and external value are demonstrated |

A suite name does not override a product's own naming authority. Do not rename products, repositories, domains, packages, APIs, tables, configuration keys or deployment services through a global string replacement.

## 3. Canonical terms by capability domain

### 3.1 Integration

**Collision warning:** Caime's primary domain object is a person-to-person **Connection**. In new portfolio-level documentation and cross-product contracts, use **Provider Connection** (or a clearly namespaced local term) for an external provider/account link. Existing WeRhythm and other local schema/API names are not renamed by this recommendation.

| Preferred term | Definition | Avoid using it to mean |
|---|---|---|
| Provider | External system/service | Connector package |
| Connector | Adapter implementation for a provider/protocol | Authorized account/link |
| Provider Connection | Configured relationship to a provider/account/environment | Adapter itself or a person-to-person relationship |
| Capability | Declared operation/read supported by a connector | Business workflow |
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

## 7. Public product and brand language

Recommended future portfolio labels:
- Neursive Integration
- Neursive Intelligence
- Neursive Assessment
- Neursive Orchestration

These are proposed descriptors, not approved public marks. Use short family descriptions in the suite experience; do not force each product to display the family name in every heading. A standalone product is introduced by its product name and plain-language promise.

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
- do not rename WeRhythm, Caime or their repositories, APIs, schemas, databases or deployment names;
- do not replace existing Brain, Analyzer, Rhythm, Transition, Opportunity, Connection, Entity or Fact types in product code;
- do not create a universal brand/runtime abstraction merely to centralize labels;
- do not claim family products are launched, independent or externally validated because their names are present in this document.

## 10. Acceptance criteria

A naming system is successful when:
- every name signals one responsibility at its level;
- family labels are parallel in abstraction and understandable without internal history;
- the same term means the same thing inside its bounded context;
- mappings across contexts preserve non-equivalence explicitly;
- display names can change without changing IDs or API contracts;
- event, schema, API and version naming is testable;
- deprecated names remain compatible for their promised support window;
- no public claim outruns product evidence or legal clearance.
