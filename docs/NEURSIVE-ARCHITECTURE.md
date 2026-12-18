# Neursive — target architecture model

**Status:** first-principles proposal, 2026-12-17  
**Authority:** subject to review by the owner-designated Master and affected product owners  
**Scope:** portfolio architecture and interoperability; not an implementation specification for any one repository  
**Tracking:** [Issue #139](https://github.com/DATA-C-OU/Recurrsive/issues/139)

> This document proposes a target architecture. It does not declare that the four capability domains are built, that all product boundaries have been accepted, or that any existing product, repository or identifier is renamed.

## 1. Executive recommendation

Treat Neursive as a **federated portfolio of autonomous products with a deliberately small interoperability contract**. Do not build a universal platform, a shared business ontology, a common database or a four-stage pipeline.

The current four labels may be useful portfolio language, but they mix different abstraction levels and should not be treated as a technical ontology:

- **Connectors** can mean adapter implementations or a proposed standalone integration product family.
- **Brains** is a product-family metaphor whose current specification defines a policy-bound intelligence configuration; it must not be confused with a person, model or unrestricted agent.
- **Analyzers** describes the method/tool family and the current Recurrsive software-analysis product.
- **Rhythms** is both a portfolio label and a precise WeRhythm domain concept; it should not become a universal synonym for workflows or recurring tasks.

For architecture analysis only, use four parallel capability-domain descriptors:

1. **Integration** — connect to external systems and perform permissioned, accountable operations.
2. **Intelligence** — assemble authorized context, knowledge and memory; perform bounded reasoning and evaluation.
3. **Assessment** — inspect a defined subject and produce evidence-backed evaluations, findings and follow-up assessment results.
4. **Orchestration** — coordinate governed processes, decisions, transitions, external work and reconciliation over time.

These are **peer capability domains**, not layers and not a mandatory execution sequence. A product may contain capabilities from several domains; the domain listed as its primary family is a responsibility emphasis, not an exclusive capability boundary. The owner-directed portfolio continues to require four independently useful product propositions (Connectors, Brains, Analyzers and Rhythms); this architecture review does not remove, merge or make any of them dependent on another. It tests their distinct customer jobs and responsibility boundaries while permitting carefully specified, optional cross-domain capabilities and shared primitives. Haiky is a material stress test because its proposed successor to WeRhythm spans Integration and Orchestration, but that overlap is not evidence by itself that either the independent Connectors proposition or the Rhythms proposition should be removed.

Keep current product names and machine contracts stable while this proposal is reviewed:
- The existing **Recurrsive** software analyzer remains its current product, repository and technical identity.
- **Haiky** is the owner-directed successor product direction from WeRhythm, with its own separate repository; it is proposed, not implemented, and does not rename or authorize changes to the existing WeRhythm repository.
- **WeRhythm** remains the existing source implementation and product lineage; do not mechanically rename its repository or domain object Rhythm.
- **Caime** remains a separate relationship-aware communication product, not a Neursive product merely because it can consume shared capabilities.
- The proposed Brains product remains a specification, not an implemented or commercially validated standalone product. The Connectors and Rhythms propositions remain distinct owner-directed product promises and each must earn readiness through its own complete standalone customer journey. Haiky is the owner-directed successor/upgrade direction from WeRhythm and may contain cross-domain Integration capabilities; its proposed design must be evaluated against both propositions so overlapping connector and process-control implementations are reused through stable, optional contracts or libraries only where that reduces duplication without erasing product ownership. Embedded connector code is not evidence that the standalone Connectors proposition is implemented or independently useful; equally, Haiky's ability to expose integration capabilities does not make its Rhythms proposition replace Connectors.

## 2. What Neursive is — and is not

Neursive is a portfolio identity, a set of product propositions, and a governed way for independent products to interoperate when useful.

It is not:
- one application with four mandatory modules;
- a shared runtime every product must call;
- a central identity provider, tenant database, event bus or data lake;
- one global knowledge graph or memory store;
- a universal workflow or agent runtime;
- a requirement that every product adopt the same UI, navigation or domain model;
- a claim that every proposed product family already exists.

A customer should be able to adopt, operate, upgrade, secure and leave any one product independently. A cross-product integration may improve a workflow, but its absence or failure must not invalidate a product's primary standalone promise.

### 2.1 Portfolio hierarchy

Use these levels consistently:

| Level | Meaning | Example |
|---|---|---|
| Suite / portfolio | Owner-controlled collection and shared public identity | Neursive |
| Capability domain | Category of product responsibility, not a deployment layer | Integration |
| Product | Complete customer proposition with its own value, UX, data, lifecycle and support | Recurrsive (current Analyzer product) |
| Bounded context | Domain boundary with its own precise language and rules | Assessment / Opportunity lifecycle |
| Capability | Function a product or module offers under an explicit contract | Read source records; evaluate a repository |
| Component | Implementation unit inside a product or capability | Provider connector adapter |
| Deployment | Running, configured product/service instance | Current Recurrsive server deployment |
| Contract | Versioned promise between independently owned systems | HTTP API, event schema, SDK contract |

Do not treat family labels as a code package taxonomy. A capability domain can contain multiple products; a product can contain local capabilities from other domains without becoming a standalone product in that domain.

## 3. Capability domains and responsibility boundaries

### 3.1 Integration

**Purpose:** make external systems safely reachable and make external effects accountable.

Owns:
- provider/system catalogs and capability declarations;
- connector adapters and conformance suites;
- connection setup, credential references, grants and provider-specific authorization;
- scope enforcement at the external-system boundary;
- safe ingress/egress, webhooks, delivery handling, rate limits and provider health;
- external operation commands, idempotency, attempts and receipts;
- provider read-back and effect evidence;
- explicit uncertainty when the provider's answer is missing or ambiguous.

Does not own:
- the business reason for a change;
- a multi-step process or its lifecycle;
- an organization's approval chain;
- long-term knowledge, memory or reasoning;
- a universal identity directory or customer data model.

Canonical component terms:
- **Provider:** external system or service.
- **Connector:** adapter implementation for a provider or protocol.
- **Provider Connection:** configured relationship to a provider, with its own authority and health. Prefer the qualified term in cross-product contracts because Caime uses Connection for a person-to-person relationship; existing WeRhythm/API identifiers stay unchanged.
- **Capability:** an operation or read the connector declares and tests.
- **Grant:** a credential or delegated authorization, stored and used under a declared scope.
- **Command:** request to perform one operation.
- **Attempt:** one execution attempt; several attempts may exist for one command.
- **Receipt:** provider response or acknowledgement; not automatically proof of final state.
- **Observation:** later provider read or authoritative record of the external state.
- **Effect evidence:** evidence used to conclude what external change actually occurred.

A connector must declare what it can read, do and verify. Never infer support from a provider's brand name or from the fact that authentication succeeded. A lost response after a consequential command is **unknown**, not success and not safe-to-retry by default. Retry only when the operation's idempotency and provider semantics make it safe, or after read-back establishes that no effect occurred.

### 3.2 Intelligence

**Purpose:** make authorized knowledge useful through bounded, measurable interpretation.

Owns:
- knowledge-source registration, versioning, access and freshness;
- permission-aware retrieval and context assembly;
- controlled memory with owners, audiences, purpose and lifecycle;
- task definitions and structured input/output contracts;
- bounded model/provider selection, execution, usage and failure handling;
- inference, summarization, classification, recommendation and explanation;
- citations/provenance attached to material claims;
- evaluation, abstention and quality measurement.

Does not own:
- authority to access a provider or execute an external effect;
- business process state, approvals or completion;
- deterministic findings or severity owned by an Assessment domain;
- the source-of-truth facts of another product;
- an unbounded autonomous identity or a universal persona.

Use **Intelligence Profile** for the saved, versioned configuration that binds task policy, permitted sources, memory policy, provider policy, budgets and evaluation requirements. Avoid using **Brain** as a synonym for a person, agent, model, persona or autonomous employee. If the word Brain remains in a product name or existing API, document its exact meaning and keep it distinct from a human or AI persona.

An Intelligence output is a claim or inference with provenance and uncertainty. It is not, by itself, a verified fact, permission, decision, action, measurement or proof of success. Intelligence may recommend a command; the relevant product and its authority rules decide whether it may be issued.

### 3.3 Assessment

**Purpose:** produce a scoped, repeatable evaluation of a defined subject from declared evidence and methods. Its follow-up reports what a later assessment can establish about earlier findings; it does not own business-process Outcomes.

Owns:
- the subject and assessment scope;
- evidence acquisition within the declared boundary;
- typed observations and domain facts where the product owns them;
- versioned evaluation methods, rules and thresholds;
- findings, severity, confidence/basis, limitations and unknowns;
- assessment history and comparison over time;
- follow-up tracking of prior findings: still detected, changed, no longer detected, regressed or inconclusive.

Does not own:
- general-purpose autonomous reasoning;
- credentials or unrestricted external execution;
- business workflow orchestration;
- a promise that the assessed subject is safe or correct beyond the declared method and evidence;
- a universal risk score across unrelated subjects.

Use **Assessment** for one bounded evaluation run or result set. Use **Finding** for a specific method-produced conclusion with its evidence, location/scope and limitations. Use **Recommendation** only when a method or human explicitly proposes a course of action. A model explanation can help interpret a Finding but cannot silently create, suppress, rank or verify it unless the Assessment contract explicitly defines and tests that role.

The existing Recurrsive product is the initial software-assessment product. Its current scope remains the current repository's strategy and verified feature set; the Neursive architecture proposal does not broaden its languages, promises or evidence.

### 3.4 Orchestration

**Purpose:** coordinate people, systems and time toward a governed process outcome.

Owns:
- reusable, versioned process definitions;
- triggers, scope, preconditions and process instances;
- process-level decisions, approvals, responsibilities and deadlines;
- step coordination and dependencies;
- exceptions, breaks, recovery and human hand-offs;
- expected outcomes and the rules/evidence required to verify them;
- reconciliation between expected and observed business state;
- process history and operational accountability.

Does not own:
- provider credentials, transport or low-level connector mechanics;
- proof of an individual external effect where the provider must be read back;
- a general memory or reasoning system;
- a general-purpose assessment engine;
- authority to mark a process complete because a task returned success.

Use **Process Definition** for the versioned governed specification; **Process Instance** for one application of it; **Transition** when the domain specifically means a business change being managed; **Outcome** for a required condition; **Reconciliation** for comparing expected conditions with observations. Retain **Rhythm** where it is a deliberate WeRhythm domain term, not as a universal synonym for every workflow or recurring job.

A process-level approval and a connector-level authorization are different:
- the process approval decides whether this business process may proceed;
- the connector authorization decides whether this exact external operation is allowed under a specific principal, grant and scope.

One must never substitute for the other.


### 3.5 Why these four domains—and why not more

The four domains are a useful **capability map** because they answer four different architectural questions. They are not a complete partition of the product portfolio, and they do not determine the number or names of products:

| Domain | Core question | Primary thing it is accountable for |
|---|---|---|
| Integration | Can this product safely reach and act on an external system? | Connection authority and external-effect evidence |
| Intelligence | Can authorized information be interpreted usefully and responsibly? | Bounded inference, memory and measured task quality |
| Assessment | What does a declared method conclude about this subject from this evidence? | Reproducible evaluation and bounded findings |
| Orchestration | How do people and systems coordinate a governed change over time? | Process lifecycle and verified business outcomes |

This is a working conceptual map, not a claim that every product capability belongs to exactly one domain or that each domain should be sold as a separate product. In particular, do not promote every shared concern to a fifth product family:

| Candidate | Why it is not a default top-level domain | Where it belongs initially |
|---|---|---|
| Identity | Every product has principals and resources, but their account and relationship models differ | Product-owned identity boundary; portable identity references only |
| Trust / Governance | Consent, authority, policy, audit and risk are pervasive responsibilities, not one product's monopoly | Each product's own security/governance model; shared minimum standards and conformance |
| Knowledge / Memory | Important to Intelligence, but also exists as domain-specific records inside Caime, WeRhythm and Assessment | Intelligence owns reusable governed knowledge/memory capabilities; other products retain their own domain records |
| Evaluation / Quality | Evaluating an Intelligence task is not the same as assessing a repository or reconciling a business outcome | Owned by the product whose promise is being evaluated; optional independent Assessment tooling |
| Automation / Agents | An agent is an execution pattern, not a reliable boundary for customer authority or business meaning | Intelligence may propose; Orchestration governs processes; Integration executes allowed effects |
| Data / Graph | A storage or representation technology does not constitute an independently valuable product domain | Product-owned persistence and projections; no mandatory shared graph |
| Observability | Useful across all products, but telemetry does not own product semantics or outcomes | Product-owned operational instrumentation; interoperable trace conventions |
| Experience / Design System | Interaction quality is shared, but primary user jobs and information architecture differ | Shared accessibility and interaction standards; product-owned UX |
| Collaboration / Communication | Could be a full product in its own right, but it is not the same job as process orchestration | Keep Caime separate; consider suite membership only through a separate portfolio decision |

A new capability domain should be added to this map only when a recurring architectural responsibility is not adequately described by the existing domains. A new product family is a separate decision: it requires a distinct recurring customer job, a standalone product proposition, a clear owner, a non-overlapping responsibility boundary and evidence that separation is better. Do not add a family because a technical capability appears in multiple repositories.

## 4. The products are not a pipeline

This is a set of optional interactions, not an architecture dependency:

- Integration connects to external systems and carries out accountable effects.
- Intelligence can interpret authorized information.
- Assessment can evaluate a defined subject.
- Orchestration can coordinate a governed process.

A product may use any subset. It may call another product's API, consume a signed/versioned event, exchange a portable reference or evidence package, use a shared library locally, or keep an embedded implementation when that is safer or more useful.

It must not read another product's database directly, assume another product's account/tenant/identity model, import another product's private domain types as its own source of truth, become unavailable because an optional sister product is unavailable, or use a model-generated assertion as an authorization or provider receipt.

## 5. Product-to-domain mapping from current evidence

The current product repositories and Haiky's open documentation PR were inspected read-only for this design. This mapping distinguishes owner-directed product intent from implemented code; it does not authorize changes to those repositories.

| Current product | Integration | Intelligence | Assessment | Orchestration | Recommended treatment |
|---|---|---|---|---|---|
| Caime | Product-specific person-authorized and organization integrations exist | Substantial relationship-aware message intelligence, Cai, read-only reasoning, suggestions and explicit memory exist | Message heuristics are Caime's communication logic, not a general Assessment product | Personal actions, waiting, requests, reminders and automations exist | Keep Caime independent. Reuse generic, proven mechanics only behind Caime-owned policies and semantics. Do not transfer its relationship model, personal memory or consent model into Neursive. |
| WeRhythm (existing repository) | Its codebase contains an extensive provider connector implementation, manifest/capability contract, credential/grant handling, certification, event and effect mechanics | Bounded AI assistance exists within the WeRhythm domain | Reconciliation and readiness are part of its process-control model, not a general Assessment product | Its core domain is business changes, Rhythms, transitions, policy, coordination, attempts, observations, reconciliation, Breaks and recovery | This is the existing source implementation and product lineage. Its repo and identifiers remain unchanged. It is not proof of a separately deployable Connectors product or customer-production validation. |
| Haiky (target product) | Its proposed boundary owns provider connections/authorization, connector admission, grants, typed capabilities, controlled execution and a neutral ESIC consumer contract | Proposes operational intelligence over source-backed changes and uncertainty, not a general Brain or consumer-product memory layer | Proposes bounded impact/operation assessment, without taking over Recurrsive's software-analysis findings or Caime's relationship interpretation | Deliberately combines external operations, approvals, coordination, reconciliation, evidence, deadlines, partial completion and recovery in one standalone proposition | Treat Haiky as the owner-directed successor/upgrade direction from WeRhythm, spanning Integration and Orchestration with bounded operational intelligence/assessment. Preserve the independently promised Connectors and Rhythms product propositions; define their distinct customer jobs, system boundaries and optional interfaces so Haiky does not become a duplicate generic integration platform or the only route to process orchestration. Reuse connector primitives only when semantically stable and independently versioned. Haiky's PR #1 remains open; its ADRs and security gates are proposals and no runtime is implemented. |
| Recurrsive | Product-specific repository access, metrics reads and webhooks exist; the old unused generic collector package was removed | Narrow evidence-constrained explanation of deterministic results exists | This is the existing product's core: repository analysis, typed facts, graph, rules, findings, opportunities and tracked outcomes | No business-process lifecycle product exists here | Preserve the current Analyzer. Its Assessment boundary is narrow and evidence-led; do not turn it into a broad observability or orchestration platform. |
| Brains specification | Direct upload/SDK paths are described; Integration remains optional | A standalone Intelligence product is specified | Evaluation of Intelligence tasks is a quality-control concern, not an Assessment product dependency | No workflow ownership | Keep as a specification until implementation and external value are demonstrated. |
| Earlier Connectors/Girih proposal | A standalone Integration product was described | None required | Conformance and provider verification were part of its proposed capability trust model | No business process engine | Retain as the separate Connectors product proposition in the four-product portfolio, while sharpening its customer job and technical boundary against Haiky's embedded Integration capabilities. Do not duplicate provider-specific implementations or establish a mandatory Haiky dependency. If shared provider primitives are justified by at least two real product use cases, extract a neutral, independently versioned contract or library with conformance tests; keep each product's own policy, UX, authority and operational lifecycle. |

**Important distinction:** a product can contain capabilities from multiple domains without being a suite product in each domain. Caime's message intelligence does not make Caime a Brain product; WeRhythm's connector package does not prove a standalone Integration product; Recurrsive's model explanations do not make it an Intelligence product.

Caime remains outside the Neursive portfolio in the current portfolio decision. It may be a first-party consumer of compatible capabilities, but common ownership does not imply common product membership, shared data or authority to migrate its internals.


### 5.1 Haiky is the decisive product-boundary stress test

The owner-directed Haiky work changes how the portfolio must be interpreted. WeRhythm's repository is the existing source implementation and lineage; Haiky is a separate proposed successor product in its own repository. The open Haiky PR #1 proposes Haiky as the standalone operational-intelligence and external-system-connectivity product evolving from the WeRhythm direction. The two repositories and their maturity must not be conflated. Its proposed responsibilities deliberately cross more than one capability domain:

- **Integration:** provider connections and authorization, grants, connector admission and versioning, manifests, capability catalog, typed reads/events/effects, safe execution, controlled egress and credential brokering.
- **Orchestration:** durable operation intents, policy and approvals, dispatch, attempts, dependencies, deadlines, partial completion, recovery and cross-system coordination.
- **Assessment-like work:** determine what changed, what systems/people/processes are affected, whether expected external state has been reached, and what evidence supports that conclusion. This is Haiky's operational assessment, not the Recurrsive software-assessment product.
- **Intelligence-like work:** explain source-reported changes, inferences and uncertainty within Haiky's operational scope. This does not make Haiky a general knowledge/memory Brain.

Haiky's proposed architecture has eight logical planes: Experience; Identity and Policy; Integration Control Plane; Execution; Observation and Events; Operations and Process; Evidence; Platform Operations. These planes are internal responsibility boundaries, **not eight product families and not a mandated microservice topology**. They may be deployed together or separately when evidence supports it.

The product also proposes a brand-neutral External System Integration Contract (ESIC). ESIC is not a Neursive family or a Haiky-branded protocol. It is a portable contract candidate through which independently useful products may request authorized integration capabilities without adopting Haiky's UI, database, memory, account model or business-domain language.

**Current evidence and maturity are limited:** Haiky's main repository remains at the bootstrap scaffold. PR #1 is open and proposes Master v0.5, ADR-0001 through ADR-0007, governance and Gate 1 security design. Those decisions remain proposed, not owner-accepted; ESIC 0.2.0-draft.2 is recorded as a separately delivered candidate, not an accepted source-controlled production interface. Gate 1 remains open; no Haiky runtime, provider mutation runtime, customer credentials or production validation is established. This is important product intent, not implementation proof.

The architecture consequence is significant:

1. **Do not assume one capability domain equals one product.** Haiky is one intended product spanning Integration and Orchestration and containing bounded operational assessment/intelligence.
2. **Do not collapse the four standalone propositions because capabilities overlap.** Connectors and Rhythms retain distinct customer jobs and independent operation requirements. Haiky is the proposed successor to WeRhythm and may expose integration capabilities to other products; it does not automatically supersede the separately promised Connectors product. Eliminate duplicated connector implementations through optional, neutral contracts or reusable primitives only when they have stable semantics, clear ownership and demonstrated reuse.
3. **Keep ESIC separate from Haiky branding.** The contract should be adopted only after security review, owner acceptance and conformance; the current draft is not authority to integrate or execute real provider effects.
4. **Keep consumers independent.** Caime keeps its people, relationships, conversations, personal context, AI identity, memory and relationship-derived permissions. Recurrsive keeps software analysis, extraction, graph, deterministic findings, ranking and verdicts. Both must remain useful when Haiky is absent.
5. **Keep the WeRhythm repository unchanged.** Haiky's stated lineage does not rename or authorize modifications to WeRhythm.

The four owner-directed standalone product propositions remain the portfolio constraint. This review clarifies their primary capability domains, cross-domain overlap and interoperability boundaries; it does not authorize a product merger, removal, rename or new dependency. Any future change to the product count or standalone promises requires an explicit owner decision based on customer-job evidence.

## 6. Context map and dependency rules

Each product should be modeled as one or more **bounded contexts**. A bounded context owns a precise language, policy and data model. A product can contain several contexts, but splitting them into services is a measured deployment decision, not an automatic consequence of naming a context.

Allowed relationships:
- Product to its own component: in-process call or local contract; product owns behavior and release.
- Product to sister product: HTTP API, message/event contract or portable artifact; explicit version, authority, purpose, timeout and failure behavior required.
- Product to shared library: independently versioned dependency; no private product domain leakage; optional adoption.
- Product to external provider: connector/adapter owned by the consuming product or an adopted Integration capability; scope, credential custody, egress guard, audit and verification required.
- Product to shared infrastructure: standard protocols and optional managed service; product can operate without a mandatory suite-wide control plane.

Forbidden relationships:
- Cross-product database reads/writes or shared mutable tables.
- Circular product dependencies.
- A shared common package that grows into an unbounded domain model.
- One product's status enum reused for another domain without explicit mapping.
- Direct model access to provider credentials or unrestricted network tools.
- A shared memory store whose content is visible merely because two products share a suite brand.
- An Integration connector that makes a business process decision.
- An Orchestration workflow that treats a provider acknowledgement as verified business completion.
- An Assessment that uses a Brain's answer as authoritative evidence without an explicit source/standing contract.

### 6.1 When to extract a shared capability

Extract only after all are true:
1. At least two independent use cases need substantially the same semantic behavior, not merely similar code.
2. The common behavior can be stated without importing either adopter's domain language.
3. It has an owner, compatibility policy, conformance tests and independent release/versioning.
4. Adopters can use it without sharing databases, credentials, UI, runtime or availability.
5. The integration cost is lower than keeping product-local implementations.
6. The extracted capability preserves each adopter's consent, authority, data scope and lifecycle.

Do not extract because two functions have similar names or because a diagram looks cleaner.

## 7. Runtime and deployment topology

### 7.1 Product autonomy first

The default deployment unit is the product, not each capability domain. A product may begin as a modular monolith with clear module boundaries. Split into services only when scaling, reliability, security isolation, team ownership or release cadence has demonstrated the need.

Do not create four mandatory microservices merely to mirror four portfolio labels. Do not centralize everything merely to reduce deployment count.

Each product owns its APIs, domain logic and data stores; authentication and authorization; deployment, configuration and secret scope; backup, restore, migration and deletion behavior; observability, support, incident response and release lifecycle; its UI and customer experience.

### 7.2 Control plane and execution plane

Where a product benefits from this distinction:
- **Control plane** configures identities, policies, definitions, access, connections and budgets.
- **Execution plane** performs the product's actual reads, assessments, reasoning tasks, process transitions or external effects.

They may run in the same deployment. The distinction is about authority and runtime responsibility, not a requirement for separate infrastructure.

There is no mandatory Neursive global control plane. A future portfolio directory or unified launcher may discover independently operating products, but it must not become a hidden dependency for their primary user journeys.

### 7.3 Data ownership

- Every persisted domain record has one owning product/context.
- Other products consume an explicit API or event projection, not a database table.
- Derived copies name their source, version, purpose, access policy, retention and deletion behavior.
- No global cross-product graph, vector index or memory is assumed.
- Shared identifiers are references, not permission grants.
- Data deletion and revocation propagate to derived stores and caches according to an auditable deletion contract.

## 8. Authority, security and trust

The architecture must distinguish identity, authority and intent.

- **Principal:** authenticated human, service or workload identity.
- **Actor:** principal acting in a specific context, possibly on behalf of another principal.
- **Subject:** person, system, record or process the operation concerns.
- **Resource:** protected object being read or changed.
- **Purpose:** why the access or processing is requested.
- **Scope:** resources and operations covered.
- **Authority:** basis on which an actor may act (role/policy, explicit grant, consent, delegation or required approval).
- **Decision:** recorded authorization or business choice made by the entitled authority. A model suggestion is not a decision.

Every cross-product request should be able to express, directly or through a trusted reference: who is calling; on whose behalf, if anyone; which tenant/security boundary applies; what resource and operation are requested; the purpose and allowed scope; the relevant grant/decision/approval reference; the data classification and retention policy; and correlation/idempotency identifiers.

Do not treat an asserted tenant_id, user_id, organization_id or role in an untrusted payload as proof of identity. Resolve the authenticated principal and authorization server-side.

Use least privilege, short-lived and scoped credentials where feasible, explicit revocation, secret-safe diagnostics and auditable delegation. OAuth-based connections should follow current OAuth security best practice, including IETF RFC 9700 where applicable: [RFC 9700](https://datatracker.ietf.org/doc/html/rfc9700).

## 9. Execution, events and failure semantics

The suite must never compress distinct states into a generic success boolean.

| Semantic stage | Meaning | What it does not prove |
|---|---|---|
| Command accepted | Request passed initial validation | That it was executed |
| Scheduled/queued | Work is durably expected to run | That it has started |
| Attempt started | An execution attempt began | That the external system acted |
| Receipt received | Provider or worker acknowledged/replied | That the intended state was reached |
| Observation recorded | A source was read at a stated time | That the source is complete or authoritative |
| Effect verified | Evidence supports that the intended external effect occurred | That the wider business process is complete |
| Outcome verified | Its declared verification predicate was met | That unrelated outcomes were met |
| Reconciled | Actual observations were compared with expected state | That future drift cannot occur |

Required behavior:
- Commands describe intent; events describe what occurred or was reported.
- Persist durable intent before sending consequential external work.
- Use idempotency keys with a documented scope and retention period.
- Expect duplicate and delayed message delivery; make consumers idempotent.
- Use transactional outbox/inbox patterns where the store/message boundary requires them.
- Do not claim exactly-once delivery or execution without a real end-to-end guarantee.
- Retry only when known safe; unknown outcomes require read-back or a human recovery path.
- Keep attempts and their results; do not overwrite a failed attempt with a successful retry.
- Model compensation as a new, auditable action, not as erasing history.
- Define deadlines, expiry, cancellation, partial completion and terminal states for each lifecycle.

For externally distributed events, evaluate CloudEvents 1.0.2 as the envelope, and describe message contracts with AsyncAPI. CloudEvents defines context fields such as id, source, type, subject and time. Neursive should keep sensitive data out of routing/context attributes and exchange it only through an authorized, scoped retrieval path. These standards describe message interoperability; they do not require a particular broker or topology ([CloudEvents](https://github.com/cloudevents/spec), [AsyncAPI 3.1.0](https://www.asyncapi.com/docs/reference/specification/v3.1.0)).

## 10. Intelligence and automation guardrails

- A model is a fallible computation provider, not an authenticated principal.
- Model-generated text is untrusted until parsed and validated against a declared output contract.
- A model cannot grant itself new tools, expand a source scope, approve its own action or override policy.
- Every task has explicit purpose, sources, tools, input/output schemas, budgets, provider policy and evaluation criteria.
- Record the versions and evidence needed to reproduce or explain a run, subject to privacy and retention.
- Separate generated claims from observations, accepted memories and domain facts.
- For consequential actions, require a product-owned authorization and execution path. A human approval is bound to the exact action, target, parameters, expiry and relevant policy version; changing those invalidates the approval.
- Evaluate quality and safety independently: support/citation, abstention, access leakage, stale/conflicting evidence, latency, cost and failure behavior.

## 11. Experience architecture

Shared experience standards should describe **interaction quality**, not force one application shell.

Standardize accessible components and interaction behaviors where reused; terminology and lifecycle semantics for genuinely shared concepts; error, loading, empty, stale, forbidden, partial and offline states; localization, keyboard/touch behavior and responsive requirements; consent, access review, provenance display, undo/recovery and deletion patterns; honest descriptions of certainty, source freshness, cost and external-effect status.

Keep product-specific information architecture and navigation; domain workflows and primary objects; product-specific roles, permissions and onboarding; visual metaphors and page composition where the product's purpose differs; product maturity statements and customer promises.

A suite shell must not hide which product is responsible for an operation or which product owns the data. The user should always know what they are using, which organization/context is active and which authority a consequential action uses.

## 12. Standards: adopt narrowly, never ceremonially

| Area | Recommended reference | How to use it |
|---|---|---|
| Provenance | [W3C PROV-O](https://www.w3.org/TR/prov-o/) | Borrow Entity–Activity–Agent provenance relationships as a mental model and mapping vocabulary. Do not require RDF/OWL or make PROV-O classes the suite's universal database schema. |
| Event envelope | [CloudEvents 1.0.2](https://github.com/cloudevents/spec) | Use for cross-product event envelopes where event interoperability is needed. Keep payload schemas product-owned and keep sensitive data out of context attributes. |
| Async contracts | [AsyncAPI 3.1.0](https://www.asyncapi.com/docs/reference/specification/v3.1.0) | Describe public/event-driven contracts and operations. It does not mandate Kafka, RabbitMQ or a particular topology. |
| HTTP contracts | [OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1) | Use for machine-readable HTTP API descriptions. OAS 3.2.1 defines its Schema Object as a superset of JSON Schema Draft 2020-12 with an OAS-specific dialect; declare the dialect and test actual validator/generator compatibility. |
| Authorization | [IETF RFC 9700](https://datatracker.ietf.org/doc/html/rfc9700) | Use as the current OAuth 2.0 security best-current-practice reference where OAuth is used. |
| Trace context | [W3C Trace Context](https://www.w3.org/TR/trace-context/) | Propagate correlation across services without putting user secrets or personal data in trace baggage. |

Do not adopt an ontology language, broker, service mesh, event store, workflow engine, vector database or identity platform just because it appears in this table. Choose implementation technology per product and evidence.

## 13. Architecture decisions and alternatives

| Question | Recommended direction | Rejected alternative | Reason |
|---|---|---|---|
| Four capability domains | Integration, Intelligence, Assessment and Orchestration as an internal responsibility map | Treating Connectors, Brains, Analyzers and Rhythms as technical domains or mandatory layers | Product families describe standalone customer propositions; capability domains describe cross-cutting responsibilities. A product may span domains without losing its product boundary. |
| Shared model | Small semantic contract plus local bounded contexts | One universal domain ontology | The same word has different authority and meaning in Caime, WeRhythm and the Analyzer. |
| Deployment | Product-owned modular architecture; split on measured need | Mandatory microservice per domain | Avoid distributed complexity without an operational reason. |
| Data | Product-owned stores and APIs/events | Shared suite database/data lake | Preserve independent security, lifecycle and failure boundaries. |
| AI | Bounded intelligence service/capability | Model as workflow owner or system of record | Models can infer but cannot confer authority or prove effects. |
| Workflow | Orchestration owns process lifecycle | Workflow engine hidden in Integration or Intelligence | Keeps process meaning and external-effect execution separate. |
| Reuse | Extract proven semantic primitives | Copy or generalize entire product modules | Avoid erasing local domain meaning and accidental coupling. |
| Product readiness | Prove standalone value independently | Treat specifications or embedded code as product readiness | Architecture cannot manufacture customer evidence. |

## 14. Adoption sequence and gates

1. **Ratify the target vocabulary and context boundaries.** Review with the designated Master and affected product owners.
2. **Create a product/context inventory.** For each repository and deployment, record actual ownership, data, runtime, external dependencies, authority model, interfaces and current maturity.
3. **Publish the minimal semantic contract.** Keep only terms used by at least two real boundaries or required to interpret cross-product evidence.
4. **Specify portable contracts.** Select event/API envelopes, schema identity, provenance, error, idempotency and compatibility rules.
5. **Conformance-test real integrations.** Tests must prove the intended semantics, not merely that two JSON objects validate.
6. **Pilot one optional cross-product journey.** Demonstrate independent operation when the other product is absent, denied, stale or offline.
7. **Only then extract code.** Require a measured reuse case, independent release/versioning, owner and rollback.
8. **Align each product's UX separately.** Preserve its domain model and full user journey.
9. **Plan public family naming and migration.** After owner approval, audience tests, trademark counsel and domain control. Existing technical identifiers remain until a separate compatibility review.

### Acceptance tests for the architecture

- Each product can complete its primary journey with all sister products unavailable.
- No product reads another product's database or trusts its identity fields without a verified contract.
- Every cross-product call states caller, purpose, scope, resource and authority.
- A provider timeout after a consequential write cannot be represented as verified success.
- A provider receipt and a verified business outcome are distinct in APIs, UI and events.
- A model cannot add a new permission, mutate a system or mark an outcome verified.
- Every material claim has provenance or an explicit no-source/unknown reason.
- Every time-dependent assertion distinguishes event time, observation time and recording time.
- Each domain can evolve its local schema and vocabulary without silently changing another product's meaning.
- Contract compatibility and consumer behavior are tested across supported versions.
- Shared libraries can be removed or replaced without a sister product becoming a runtime dependency.
- No product/family marketing claim exceeds its implemented, deployed, externally used and commercially evidenced state.

## 15. Evidence limits and source basis

This proposal is grounded in read-only inspection of:
- portfolio, Brains, product-reality-audit, architecture, strategy and current product-experience documents in this repository;
- Caime's governing files, product requirements, architecture and product-review material;
- WeRhythm's governing files, product definition, domain model, architecture and connector specification.

This was a document/repository review, not a complete line-by-line audit of every source file, a production inspection of each product, a security assessment, a customer interview or a commercial validation study. Each product's own Master must verify current repository and production facts before implementation or public claims.

No product code, schema, database, deployment, external account or customer data is changed by this proposal.


## 16. Plugin and extensibility architecture

Use **Plugin** as the user-facing term for an installable bundle where a product supports extensions. For portable agent components, adopt the published Agent Plugins 1.0.0 standard for Skills and MCP server configuration; do not create a competing Neursive manifest or folder layout.

Product-native extensions remain host-specific. Each product controls its extension points, data, identity, permissions, execution, lifecycle and evidence. A Neursive-wide directory or marketplace is deferred until at least two products have real compatible packages and a shared audience benefits from cross-product discovery. Caime may be a compatible host without becoming a Neursive product.

See [NEURSIVE-EXTENSIBILITY.md](NEURSIVE-EXTENSIBILITY.md) for the detailed standard-first packaging, host, lifecycle and trust model. This is a proposal; no runtime, directory or marketplace is approved or implemented.
