# Neursive — shared ontology and domain language

**Status:** first-principles proposal, 2026-12-17  
**Authority:** subject to review by the owner-designated Master and affected product owners  
**Scope:** minimum portable semantics for interoperability; each product retains its own domain ontology  
**Tracking:** [Issue #139](https://github.com/DATA-C-OU/Recurrsive/issues/139)

## 1. The governing ontology decision

Neursive should **not** have one universal ontology that every product stores, imports or displays.

It should have:
1. a small **interoperability vocabulary** for concepts that must cross product boundaries;
2. a **bounded-context glossary** owned by each product;
3. explicit mappings when two contexts use similar words differently;
4. provenance and authority on every exchanged assertion whose meaning matters.

The shared vocabulary is a contract for interpretation, not a common database schema. It does not mean every product must implement every concept.

This avoids two opposite failures:
- **Too little shared meaning:** products exchange ambiguous JSON that cannot be safely interpreted.
- **Too much shared meaning:** a universal Entity, Fact, State, Action, Agent or Event type erases domain distinctions and couples products that should evolve independently.

## 2. The core semantic distinctions

These distinctions are the minimum required for safe interoperability.

### 2.1 Identity, agency and authority

| Term | Canonical meaning | Do not confuse with |
|---|---|---|
| Principal | Authenticated human, service or workload identity | Display name, email address, customer record or untrusted user_id |
| Actor | Principal acting in a particular context | Subject of an action or organization that owns a resource |
| Subject | Person, thing, process or record an operation concerns | Authenticated caller |
| Organization | Real-world or legally recognized organization | Tenant or workspace |
| Tenant | Technical data/security isolation boundary | Organization; the relation is product-specific |
| Workspace | User-facing collaboration scope, when a product has one | Mandatory suite-level account boundary |
| Resource | Object protected by access policy | Every conceptual object in the product |
| Purpose | Declared reason for the access or processing | Broad role such as admin |
| Scope | Bounded resources and operations permitted | A person's general job title |
| Authority | Basis on which a principal may perform an operation or make a decision in this context, resolved through applicable policy, grant, consent, delegation or approval | A role claim, capability declaration or user-supplied assertion of permission |
| Grant | Bounded, revocable authorization or credential relationship | Proof that a business process was approved |
| Consent | A person's explicit permission for a stated use where consent is the applicable authority basis | Blanket permission for every future use |
| Policy | Versioned rule that permits, denies or constrains a request | Human decision or audit record |
| Decision | Authorized choice recorded with actor, authority, scope, basis and time | Model recommendation or provider receipt |
| Delegation | Authority explicitly transferred or exercised on behalf of another principal under constraints | Impersonation or an assumed role |

A product may use its own names for people, organizations, relationships, tenants and workspaces. Cross-product identity references never grant access by themselves.

### 2.2 Intent, execution and effect

| Term | Canonical meaning | Do not confuse with |
|---|---|---|
| Command | Request to perform a defined operation | Event saying that it happened |
| Event | Immutable notification/report that something occurred or was reported, with source and time | A command asking for work to happen |
| Intent | Recorded purpose/desired operation before execution | External effect itself |
| Action | Product-local unit of work; its exact meaning must be defined in its bounded context | Universal synonym for command, workflow step and effect |
| Attempt | One execution attempt for a command or action | Logical request across retries |
| Receipt | Acknowledgement or response from a worker/provider | Verification of desired state |
| Effect | Change that actually occurred in a target system or resource | Command, attempt or successful HTTP response |
| Observation | Reading or report from an identifiable source at a stated time | Inference or source-independent truth |
| Outcome | Product-local result/condition concept; its exact meaning and verification method are defined by its bounded context | A universal suite-wide success type |
| Reconciliation | Comparison of expected state with observed state under an explicit rule | Generic success status |
| Recovery | Authorized, auditable action that addresses a failed/unknown/blocked process | Erasing or rewriting prior attempts |

**Rule:** a command is not an attempt; an attempt is not an effect; a receipt is not an observation; an observation is not automatically authoritative; an outcome is not verified until its declared verification rule is satisfied.

### 2.3 Knowledge, evidence and assessment

| Term | Canonical meaning | Do not confuse with |
|---|---|---|
| Source | Identifiable origin of information, with owner and access rules | Summary or embedding made from it |
| Source version | Specific revision/snapshot of source content | Latest source state unless freshness has been checked |
| Claim | Statement asserted by a source, person or computation | Accepted fact |
| Inference | Derived claim based on inputs and a method/model | Direct observation or permission |
| Fact | Domain-accepted assertion with provenance and validity in a specific bounded context | Universal truth or any model output |
| Evidence | Information selected to support or challenge a claim/assessment, carrying provenance, integrity and standing | Any data returned by an API |
| Finding | Conclusion produced by an Assessment method under a declared scope | Ticket, issue, task or proof of a fix |
| Assessment | Versioned evaluation of a subject using named methods and evidence | Universal risk score |
| Recommendation | Proposed course of action, with rationale and owner where known | Approved decision |
| Memory Item | Retained information governed by owner, scope, purpose, provenance and lifecycle | Cache, transcript, source record or hidden prompt |
| Context | Bounded inputs assembled for one task/run | Long-term memory or unrestricted user profile |
| Task | Versioned contract defining one intelligence job, inputs, outputs, tools, sources, budgets and evaluation | Free-form agent prompt |
| Run | One execution of a task, assessment or process, with its own versions and trace | Product or reusable definition |

Fact is intentionally not a shared write model. Each product decides what constitutes a fact in its domain and which sources or decisions can establish one. Another product may receive an assertion/reference, but it must not silently turn it into its own fact.

## 3. Provenance and epistemic standing

A value without provenance is rarely safe to reuse. **Provenance** is the trace of where an entity/claim came from and which activities and responsible agents produced or changed it. A provenance Activity describes bounded work that used or generated artifacts; it is not automatically a product Action or external Effect. A material cross-product claim should be traceable through:
- what is being asserted;
- who/what supplied or generated it;
- which source and source version support it;
- which activity/method/task transformed it;
- when it was observed and recorded;
- which scope and purpose allowed its use;
- which product/context owns its meaning;
- how current and authoritative it is;
- which corrections, replacements or disputes supersede it.

Use three orthogonal dimensions instead of one overloaded evidenceStatus enum:

| Dimension | Example values | Question answered |
|---|---|---|
| Origin / method | reported, observed, human_asserted, computed, inferred, model_generated | Where did this content come from and how was it produced? |
| Authority / standing | authoritative, corroborating, accepted_assertion, unverified, disputed | What role may it play in this context? |
| Freshness / applicability | current, stale, expired, superseded, unavailable, unknown | Is it still applicable and usable now? |

These values are examples of vocabulary, not a global enum to copy into every product. A context may need additional states. Do not infer that accepted_assertion means independently observed; do not infer that a model's confidence of 0.95 makes its output authoritative.


### 3.1 Operation outcome is not evidence assurance

Haiky's proposed design identifies a distinction missing from the initial Neursive draft: **what the operation outcome is** and **why the product believes that outcome** are independent questions.

They must not be compressed into one status or one generic verified boolean.

| Axis | Haiky proposal examples | Question answered |
|---|---|---|
| Operation outcome | pending, succeeded, failed, partially_succeeded, denied, canceled, unknown | What is the known execution outcome of this operation? |
| Evidence assurance | provider_acknowledged, provider_event_observed, provider_verified, human_attested, internally_inferred, unverified | What evidence supports the way the outcome is being presented? |

These values are from Haiky's open, unapproved Gate 1 design proposal. They are not accepted ESIC enum values or a universal Neursive enum.

Examples:
- An operation may have outcome **succeeded** with assurance **provider_acknowledged**: the provider accepted the request, but final state is not yet proved.
- A provider read-back may support **provider_verified** only for the exact expected predicate, target resource, source, version/time and verification method.
- A human statement is **human_attested**, not provider-verified.
- A conclusion derived internally is **internally_inferred**, not an observation from the provider.
- A lost response after a possibly-sent effect is **unknown** until a safe read-back or controlled reconciliation resolves it. It is not a known failure and must not be blindly retried.

A process Outcome is yet another concept: a required business-state predicate that a process must reach. It may depend on several operation outcomes and evidence items. A later Assessment Follow-up Result is different again: it describes what a new assessment can say about a prior Finding.

**Design rule:** the producer owns its outcome and assurance state machines. A consumer may understand the distinctions through a versioned contract, but must not assume the example values or transitions apply to every product.

### 3.2 Evidence record minimum

When evidence crosses a product boundary, its contract should provide or reference:
- stable evidence identifier;
- owning product and bounded context;
- evidence type and source;
- source record/version/span or immutable artifact reference;
- origin/method and method version;
- observed/recorded/effective times as applicable;
- integrity metadata (for example content hash) where useful;
- authority/standing and freshness;
- purpose/access constraints and retention/deletion reference;
- links to claims, findings, decisions or outcomes it supports/challenges.

Sensitive source content should not be copied into an event envelope merely to make evidence convenient. Prefer a scoped, short-lived reference with controlled retrieval.

### 3.3 Provenance model reference

W3C PROV-O provides a useful starting model in which **Entity**, **Activity** and **Agent** relate generated/used artifacts to the activity and responsible party ([PROV-O](https://www.w3.org/TR/prov-o/)). Neursive should borrow that provenance logic, not require RDF/OWL, not create one global Entity class, and not equate a provenance Agent with an authenticated application Principal.

## 4. Time is part of meaning

Do not use one timestamp called createdAt or updatedAt to answer different questions.

| Field | Meaning |
|---|---|
| occurredAt | When the source says the event happened |
| observedAt | When the source was read or the observation was made |
| recordedAt | When this product durably recorded the record |
| effectiveAt | When a business change takes effect |
| validFrom, validUntil | Period during which an assertion is considered valid in its domain |
| expiresAt | When a grant, result, cache or retained item must no longer be used |
| generatedAt | When a derived/model artifact was produced |
| receivedAt | When an inbound message reached the receiving boundary |

For domains where history matters, preserve both **valid time** (when a statement is true in the world/domain) and **transaction time** (when the product learned or stored it). Do not retrofit bitemporal tables into every product; require the semantic distinction and implement it where corrections, late events or historical queries demand it.

All serialized timestamps should use timezone-aware ISO 8601/RFC 3339 forms. Store instants in UTC where the platform supports it; preserve an original timezone or business-local date where the domain meaning depends on it.

## 5. State, status and lifecycle

There is no universal Neursive status enum.

Every lifecycle belongs to a specific aggregate or process and must declare:
- allowed states;
- allowed transitions;
- actor/authority required for each transition;
- terminal and recoverable states;
- timeouts, expiry and cancellation behavior;
- evidence required to advance;
- how unknown, partial, stale and conflicting results are represented.

Keep these axes distinct:
- **Lifecycle:** draft, active, suspended, retired (for a definition/configuration, where appropriate).
- **Execution:** queued, running, waiting, retrying, stopped, completed (for one run/attempt).
- **Decision:** pending, approved, rejected, revoked (for an approval/decision, with actor and basis).
- **Effect:** not attempted, attempted, confirmed, rejected, unknown, compensated (for a defined external operation; product-specific state machine).
- **Verification:** unassessed, verified, partly verified, not verified, regressed (for an outcome/assessment result, with a method).
- **Freshness:** current, stale, expired, superseded, unavailable.
- **Availability/health:** reachable, degraded, unavailable (for a provider/service check).

The values above are illustrative. Do not use one list for all aggregates. A status transition must not silently imply another axis—for example, completed does not mean verified.

## 6. Product-specific bounded-context ontology

The following terms are canonical within their named contexts, not universal types required across the suite.

### 6.1 Integration context

| Term | Meaning |
|---|---|
| Provider | External system, service or protocol endpoint |
| Connector | Provider/protocol adapter implementation |
| Provider Connection | Configured link to one provider/account/environment |
| Grant | Scoped credential/delegated authorization held for a connection |
| Capability | Declared and tested read, list, check or act operation |
| Command | Request to invoke a capability with exact target and parameters |
| Attempt | Single call/execution cycle, with its own timing and provider result |
| Receipt | Provider/worker response, including request/correlation identifiers |
| Observation | Authorized read-back from the provider |
| Effect evidence | Evidence that the specified external change occurred or did not occur |

Provider-specific semantics remain in the connector. A general capability abstraction must not erase different authentication, pagination, consistency, idempotency, rate-limit or verification behavior.

### 6.2 Intelligence context

| Term | Meaning |
|---|---|
| Knowledge Source | Source and access/freshness contract |
| Source Version | Exact revision or snapshot used |
| Knowledge Space | Product-defined collection boundary for source records and audience |
| Intelligence Profile | Versioned configuration of tasks, sources, memory, provider and policy |
| Task | Versioned reasoning contract |
| Context | Authorized input assembled for one run |
| Claim | Statement produced or used in a task |
| Citation | Link from a claim to a source version/span or other support |
| Memory Item | Persisted, owner/scope/purpose-governed information |
| Run | One execution with versions, evidence, usage and outcome |
| Evaluation Set | Versioned test cases and labels for task quality |
| Evaluation Run | Results of applying a task version to an evaluation set |

A Memory Item remains distinct from source content and a generated answer. Acceptance changes its retention/usage standing, not its origin.

### 6.3 Assessment context

| Term | Meaning |
|---|---|
| Subject | Thing being assessed, such as a repository |
| Scope | Which parts/evidence are included |
| Observation | Source-backed reading about the subject |
| Evidence | Observations and derived artifacts selected for a method |
| Method | Versioned rule/model/calculation used to evaluate evidence |
| Assessment Run | One execution of a declared assessment |
| Finding | Method-produced result scoped to a location/entity/condition |
| Severity | Declared consequence category under this method |
| Confidence/Basis | Calibration or explicit basis with its methodology and limitations |
| Opportunity | Product-specific grouping/prioritization of findings for action |
| Decision | Human/authorized disposition of a finding/opportunity |
| Assessment Follow-up Result | What a later assessment says about whether a prior Finding/Opportunity remains detected, changes or regresses; it is not a WeRhythm Process Outcome |

An Assessment Finding is not automatically a ticket, a business fact or a verified defect fix. The current Recurrsive product's Opportunity term remains local to its product contract.

### 6.4 Orchestration context

| Term | Meaning |
|---|---|
| Process Definition | Versioned governed definition of a class of process |
| Process Instance | One execution of a definition for a specific subject/change |
| Trigger | Event/request/time condition that may start a process |
| Transition | Managed business change or state transition, as defined by the product |
| Step | Unit in a process definition/instance |
| Approval | Process-level human/authorized decision |
| Action | Product-local operation to achieve part of an outcome |
| Attempt | Specific execution of that action |
| Outcome | Required state/predicate, dependencies, deadline and verification method |
| Reconciliation | Comparison of expected state with current observations |
| Break | Governed exception requiring attention or recovery |
| Recovery | Authorized procedure that resumes, corrects or closes an exception |

WeRhythm already uses a deeper model for these terms. Preserve its accepted definitions and decisions; this proposal does not override its product Master or authorize renaming tables/types.


### 6.5 Haiky operation and evidence context (proposal only)

Haiky's open Master specification proposes the following local terms. Its PR #1 is still open, its ADRs remain proposals, ESIC is not accepted, and no runtime is implemented. These are therefore **candidate domain terms**, not approved cross-product contract types.

| Term | Proposed meaning | Must remain distinct from |
|---|---|---|
| Provider Capability | A typed, declared read, event subscription or external effect exposed by an admitted connector version | A generic product feature/capability or a user's permission |
| Provider Grant | Scoped provider authorization/credential bound to a connection | A process approval or a person's consent to a different purpose |
| Operation Intent | Durable request for an exact external operation, recorded before dispatch | A model tool call, provider effect or completed task |
| Approval Binding | Versioned immutable representation/digest to which an authorized approval applies | Approval for a similar operation with changed target/parameters |
| Execution Attempt | One dispatch attempt tied to the exact operation, connector artifact and authority context | The logical operation across retries |
| Operation Outcome | Known/unknown execution result for that intent | Process Outcome or Assessment Follow-up Result |
| Evidence Assurance | The basis on which the operation outcome is presented | Outcome state itself or a generic confidence score |
| Provider Receipt | A provider acknowledgement/response or event, with its source identity | Provider read-back or proof of the final predicate |
| Provider Observation | A read/report from the provider at a stated time and scope | A model inference or a person's attestation |
| Process Coordination | Dependencies, deadlines, compensation, partial completion and human intervention across operations | A generic connector capability or an assumption of distributed atomicity |

The proposed Haiky evidence model distinguishes provider acknowledgement, provider event observation, provider read-back verification, human attestation and internal inference. A signed Haiky receipt can prove what its signer signed; it does not independently prove provider truth, prove that no events were omitted, or turn a human attestation into provider verification.

Haiky's proposed multi-provider coordination is a saga or governed process, not a distributed transaction. Compensation is a new operation with its own authority and evidence, not deletion of history.

## 7. Similar words that must remain different

| Similar concepts | Boundary to preserve |
|---|---|
| Principal vs Actor | Who authenticated vs who is acting in this context |
| Organization vs Tenant | Real-world organization vs technical isolation boundary |
| Provider Connection vs Connector | Configured provider relationship vs adapter implementation |
| Caime Connection vs Provider Connection | Person-to-person relationship vs external provider/account link |
| Integration vs Connection | Capability/product domain vs one provider link |
| Event vs Command | Report of occurrence vs request for work |
| Command vs Attempt | Logical intent vs one execution attempt |
| Receipt vs Observation | Acknowledgement/response vs reading of state |
| Observation vs Evidence | Recorded reading vs selected, qualified support artifact |
| Fact vs Claim | Domain-accepted assertion vs statement whose standing is unresolved |
| Inference vs Fact | Derived conclusion vs accepted domain assertion |
| Accepted Memory vs Observed Fact | A person/policy chose to retain it vs a source independently reported it |
| Assessment vs Finding | Whole scoped evaluation vs one result within it |
| Finding vs Issue/Ticket | Product diagnosis vs tracked work item in another system |
| Recommendation vs Decision | Proposed option vs authorized choice |
| Process Outcome vs Assessment Follow-up | Required business-state predicate vs later assessment observation about a prior Finding/Opportunity |
| Process Approval vs Connector Grant | Business authorization vs provider access/execution authorization |
| External Effect vs Process Outcome | External change vs required business condition |
| Provider Receipt vs Process Outcome | Provider acknowledgement vs business state meeting its verification rule |
| Process completion vs Process Outcome verification | Workflow lifecycle vs proof of a required condition |
| Task vs Run | Reusable job contract vs one execution |
| Run vs Attempt | Logical execution vs retry/sub-operation |
| Health vs Correctness | Service availability vs validity of result |
| Unknown vs Failed | Not enough evidence to determine result vs known execution failure |

A mapping between two products must state whether the terms are equivalent, narrower, broader or non-equivalent. Same spelling is not proof of same semantics.

### 7.1 Known semantic collisions in the current products

These are not hypothetical naming edge cases. The product models already use overlapping words for different things:

| Word | Caime meaning | WeRhythm meaning | Recurrsive Analyzer meaning | Rule for interoperability |
|---|---|---|---|---|
| Connection | A relationship between two people; central to Caime's product model | A configured link to an external provider/system | A technical/database connection or external access path where used | Never exchange an unqualified `Connection` reference across products. Say `PersonRelationshipRef` for Caime's domain concept and `ProviderConnectionRef` for an integration link; keep existing local identifiers unchanged. |
| Action | A person-centred action/request/commitment/meeting or activity | A process-owned operation to satisfy an Outcome; it may cause an external effect | A user/team action on an Opportunity or a proposed remediation | Carry a typed command/operation reference at boundaries; do not assume a generic Action payload or lifecycle. |
| Outcome | A person-relevant result or commitment context where the product uses that language | A required business-state predicate of a Transition, with verification and possible waiver | A follow-up observation on whether a Finding/Opportunity remains detected, changed or regressed | Use `ProcessOutcomeRef` for WeRhythm; keep Analyzer follow-up status/product terms local. Never map a disappeared finding to a verified business outcome. |
| Decision | A decision identified or discussed in communication, with its relationship/context | An authorized process decision/approval with actor, authority and audit | A user's recorded disposition of an Opportunity | Distinguish `CommunicationDecisionRef`, `ProcessDecisionRef` and `AssessmentDispositionRef`; they are not interchangeable authorities. |
| Memory | User-controlled personal/conversation memory with Caime's own privacy and access rules | Operational history/evidence and assistant conversation state within WeRhythm's own boundary | Cached extraction facts, graph snapshots and model explanations with Analyzer-specific lifecycle | Never share or sync memory by suite membership. A portable memory claim requires its owner, scope, purpose, provenance, retention and explicit authorization. |
| Fact | Relationship/message-derived or user-confirmed information inside Caime's domain | A domain assertion on an Entity, grounded in observation or decision, with its own validity/supersession rules | A typed extracted software/code fact used by deterministic rules | `Fact` remains context-owned. Exchange a Claim/Evidence reference or a documented projection, not another product's Fact row/type. |

The example reference names above describe contract semantics only. They are not approved code symbols, schema names or rename instructions. When the exact mapping is unknown, mark it non-equivalent or unmapped rather than guessing.

## 8. Cross-product reference and mapping

A portable reference should identify:
- owner product and bounded context;
- resource type;
- opaque stable identifier;
- contract/schema version where needed.

A reference conveys **identity**, not access. Resolving it requires an authorized API call or scoped artifact access. Do not expose internal database keys as public semantics, and do not embed a product name into every local ID simply to simulate global identity.

Where two contexts map an identity (for example, a person in Caime and an employee record in WeRhythm), keep the mapping explicit, source-backed, scoped and reversible. Never silently merge identities because names or email addresses match.


### 8.1 A minimal exchange vocabulary—not a universal object model

When two product contexts exchange information, the contract should carry the minimum semantics needed for the receiver to interpret and authorize use. The following are **conceptual contract shapes**, not a mandatory TypeScript package, database schema or JSON document shared by every product.

| Portable shape | Minimum meaning | What remains local |
|---|---|---|
| Resource Reference | Owning product/context, resource type, opaque ID, contract reference | Table names, storage IDs and local object hierarchy |
| Principal Context | Authenticated caller, optional actor/on-behalf-of relation, purpose, requested scope, tenant/security boundary and authority reference for one authorized exchange | Global identity database, login, role model, consent UX or automatic suite-wide identity federation |
| Claim Reference | Claim identifier, subject reference, asserted predicate/value or controlled locator, origin/standing/freshness and time semantics | Product-specific Fact/State/Relationship model |
| Evidence Reference | Evidence owner, source/version/span or artifact locator, method, integrity metadata and access/retention rules | Local evidence tables, file storage and UI presentation |
| Command Contract | Command identity, target resource, operation, typed parameters, caller/authority reference, idempotency and expiry | Provider-specific request format and business process step |
| Event Contract | Immutable event identity, source/context, type, subject, occurred time, schema reference and correlation/causation | Product-owned event payload and broker/delivery implementation |
| Domain Result Reference | Owning context, product-specific result type and identifier, verification/evaluation method version, current standing and evidence reference | Product-specific result lifecycle and reconciliation rules; a process Outcome and an assessment follow-up are not one shared type |

The exchange must not assume that the receiver can dereference every reference. Access is resolved by an authorized operation at the owning product; an identifier is never a bearer permission. If a payload includes a value rather than a reference, it must state why copying is allowed, which purpose permits it, who may see it, how long it may be retained, and how correction/deletion is propagated.

**Do not define all these shapes up front as one shared package.** Start with the smallest contract a real integration needs. Publish a schema only when there is an actual producer and consumer, a named owner, test vectors, compatibility policy and a documented failure behavior.

## 9. Shared event and schema semantics

For externally consumed events:
- use an immutable event type that names the publisher's bounded context and a past-tense occurrence;
- separate the envelope version from the event payload schema version;
- include a stable event id and source, affected subject, event time and schema reference;
- include causation/correlation and trace context where meaningful;
- keep secrets and sensitive personal payloads out of routing/context attributes;
- publish only the fields an authorized subscriber needs;
- define duplicate, ordering, replay, expiry and deletion expectations.

CloudEvents 1.0.2 is a candidate common envelope. Its standard context attributes include specversion, id, source, type, subject and time ([CloudEvents specification](https://github.com/cloudevents/spec)). Neursive should keep sensitive data out of event context/routing attributes; use an authorized, scoped retrieval path when a subscriber needs protected content. AsyncAPI can describe the message-driven operations and channels without dictating a runtime topology ([AsyncAPI 3.1.0](https://www.asyncapi.com/docs/reference/specification/v3.1.0)).

For HTTP, publish product-owned OpenAPI descriptions. OpenAPI 3.2.1 defines its Schema Object as a superset of JSON Schema Draft 2020-12 with an OAS-specific dialect. Declare the dialect and test the actual toolchain; keep 3.1.2 where an existing generator or validator requires it until compatibility is demonstrated. Shared schema definitions should be versioned and tested rather than copied informally ([OpenAPI 3.2.1](https://spec.openapis.org/oas/v3.2.1)).

## 10. Ontology governance

Every new shared term requires:
1. a problem demonstrating why two or more contexts need to understand it;
2. a plain-language definition and non-examples;
3. an owning context and semantic steward;
4. mappings to existing product terms;
5. authority/provenance/time semantics, where applicable;
6. serialization and compatibility requirements;
7. conformance tests with positive, negative and ambiguous cases;
8. a deprecation and migration path.

The owning product may extend a shared concept locally but cannot silently change the shared meaning. A shared term may be deprecated, but existing product APIs and data remain compatible through an explicit migration.

### Anti-patterns

- Entity as a universal catch-all for every human, account, record, system or process.
- State used interchangeably with Fact, Observation, Status and desired state.
- Agent used interchangeably with Principal, Actor, Model and Persona.
- Connection used for an integration connector, network socket, relationship and database connection without qualification.
- A single success flag for request, action, effect, outcome and process completion.
- A single confidence score with no declared calibration basis.
- Treating memory acceptance as proof that a statement is objectively true.
- Putting every domain object into a global graph or vector index.
- Converting local terms into shared types without evidence that the semantics match.

## 11. Validation checklist

Before a concept becomes shared, test:
- Can two products explain it in the same sentence without losing their domain?
- Does it preserve the difference between identity, authority and permission?
- Can a consumer tell the source, time, scope, standing and owner?
- Does it represent unknown, stale, disputed and partial states honestly?
- Can the producer evolve its internal schema without breaking the concept?
- Is the term needed by real contracts, or only by an architecture diagram?
- Is there a clear owner and a test that prevents semantic drift?

**Source limit:** this is a target ontology proposal based on read-only product-document and selected repository inspection. It is not an implementation, a universal truth model or evidence that all product owners/Masters have ratified the mappings.


## 12. Plugin packaging is not a shared business ontology

A **Plugin** is a distribution bundle, not a universal business-domain entity. The published Agent Plugins 1.0.0 standard defines a portable package format for Agent Skills and MCP server configuration; it does not define a universal capability, workflow, connector, permission or execution ontology.

Keep these distinctions explicit where the host domain requires them:

- Plugin package ≠ installed host instance.
- Agent Skill ≠ policy, consent or authority.
- MCP server ≠ provider authorization grant.
- Connector ≠ Provider Connection ≠ Grant.
- Capability ≠ Tool interface ≠ Operation execution.
- Workflow definition ≠ running process instance.
- Package compatibility ≠ execution or permission compatibility.

Product-specific schemas and lifecycle states remain local. A manifest or package component may declare a requirement, but it cannot grant authority. The host must authenticate the actor, check its own policy and current grants, constrain the resource and action, and record the result.

See [NEURSIVE-EXTENSIBILITY.md](NEURSIVE-EXTENSIBILITY.md) for the standard-first package approach and deferred Neursive discovery decision.
