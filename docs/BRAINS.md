# Brains — product specification

**Portfolio:** Recurrsive  
**Product family:** Brains  
**Decision status:** Product definition selected for further design and validation; implementation, customer demand and commercial readiness are not established.  
**Date:** 2026-12-14  
**Scope:** A complete standalone intelligence product for people and software products that need controlled knowledge, memory, reasoning and evaluation.

## 1. Product decision

**Brains is a governed intelligence system that makes authorized knowledge usable by people and software products through source-grounded answers, controlled memory and measurable reasoning.**

Its promise is not that a model knows everything or is always right. Its promise is that an organization can tell:
- what information a Brain was allowed to use;
- who was asking, for what purpose and within which scope;
- which sources support each material claim;
- what is observed, inferred, disputed, stale or unknown;
- what the Brain retained as memory, who authorized it and how to correct or forget it;
- which model and task version produced an answer;
- how the task performs on evaluations, how much it costs and where it fails.

A Brain is a versioned, policy-bound intelligence configuration. It joins a knowledge scope, authorized sources, memory rules, task definitions, model policies, output contracts and evaluation requirements. A Brain is not a person, a persona, an autonomous employee or an unrestricted agent.

**Initial target-customer hypothesis:** a software/product team building AI-enabled applications. Its job is to add reliable, permission-aware knowledge and reasoning to a product without independently rebuilding retrieval, memory controls, model operations, provenance and evaluation for every feature. This customer and its willingness to pay have not been validated.

A second intended user is the organization's knowledge/operations administrator, who curates sources, defines access and retention, reviews memory and monitors answer quality. The developer and administrator use the same Brain, but with different permissions and interfaces. These are target roles for design and research, not evidence of a validated customer segment.

## 2. Product category and differentiation

Brains is an **intelligence and knowledge runtime with a standalone control surface and developer API**.

It is not:
- a model provider or model marketplace by itself;
- a vector database or a thin retrieval-augmented-generation wrapper;
- a general-purpose autonomous agent framework;
- a workflow engine, process control system or action executor;
- an integration catalogue or credential vault;
- a business system of record;
- a deterministic analyzer or decision authority;
- a consumer chat application that happens to call a model.

The intended product distinction is the combination of five responsibilities held together under one explicit contract:

1. **Knowledge:** sources are versioned, permissioned and traceable.
2. **Context:** every run assembles only the information authorized for that principal, purpose and task.
3. **Memory:** retained information has an owner, scope, provenance, status and lifecycle; it is not silently written by a model.
4. **Reasoning:** model outputs are bounded, structured and source-aware, and may abstain when support is insufficient.
5. **Evaluation and governance:** quality, leakage, freshness, cost and latency are measured per task and version, not inferred from a successful API response.

## 3. Standalone customer outcome

A customer can adopt Brains without purchasing Connectors, Analyzers or Rhythms.

A new workspace must be useful using only:
- a person's or administrator's direct document upload;
- a documented ingestion API/SDK;
- the customer's own authorized records pushed to Brains;
- the standalone Ask and Knowledge interface.

Connectors can later make supported external sources easier to ingest, but are optional. Brains must not require a Recurrsive Connector subscription, a shared suite account, a Caime account or a WeRhythm tenant.

A standalone customer should be able to:
1. create an isolated workspace and one Brain;
2. add a small knowledge space through upload or API;
3. define who may ask and what those people may see;
4. ask a question and receive an answer linked to the exact source versions and passages used;
5. inspect any retained memory, accept or reject a proposed memory, correct it and forget it;
6. run an evaluation set and inspect failures, unsupported answers and access-control results;
7. set provider/privacy requirements and usage budgets;
8. export or delete its data and audit what was accessed.

The product succeeds when the customer can safely reuse the same governed intelligence across its own applications without duplicating hidden context, prompts, memory or model-provider code in each one.

## 4. Product principles

### 4.1 Source before synthesis

A source is not a model's summary of itself. Store the source identity, owner, version, freshness, access scope and the content or authorized reference needed to support the task. Generated summaries and embeddings are derived artifacts and never replace the source record.

### 4.2 Permission before retrieval

The caller's authenticated principal, tenant, purpose and scope are resolved before source selection. Unauthorized records must not enter the candidate set, reranker, prompt, model context, cache or answer. A model is never the security boundary.

### 4.3 Provenance travels with the answer

A material claim must link to the source version and exact span, record or passage that supports it. A response that cannot provide the required provenance must say so or return an explicitly ungrounded result only when the task's policy allows one.

### 4.4 Inference is not fact

A model output is an inference. It may become a retained memory only through an explicit acceptance or an organization's documented approval policy. Acceptance means that a person chose to retain the content; it does not transform an inference into an independently observed fact or supersede a source of truth.

### 4.5 Memory is controlled data

Memory has an owner, audience, purpose, retention period, source, status, version and deletion path. There is no hidden global memory across people, organizations, products or customers. Ephemeral context is not persisted as long-term memory by default.

### 4.6 Bounded reasoning, no hidden action

Every run has a task contract, allowed sources, output schema, model/provider policy, token/latency/cost bounds and an execution record. Brains may search, read, calculate using declared deterministic functions, interpret and recommend. It may not send messages, mutate business systems, approve actions, move money, publish content or declare that an external effect succeeded.

### 4.7 Evaluation is part of the product

A task is not ready because a few example answers look good. Evaluation must include positive, negative, ambiguous, stale, conflicting, permission-denied and adversarial cases, plus data not used while designing the task. A result is reported with its coverage and limits.

## 5. Product capabilities

### 5.1 Knowledge spaces and sources

A **Knowledge Space** is a named, permissioned collection of source records and their versions. A workspace may contain several spaces, each with separate audiences and purposes.

Initial source paths:
- direct file upload through the web interface;
- document and record ingestion through the API/SDK;
- customer-pushed changes through signed webhooks;
- later, optional sources delivered by a separately adopted Connectors product.

Required source behaviors:
- identify the source system, object and stable source identifier;
- record owner, tenant, audience, purpose and allowed use;
- preserve a source version or content hash and ingestion time;
- record source time separately from ingestion time;
- record freshness and last successful read/sync;
- retain the exact version used for a run;
- distinguish deleted, inaccessible, stale, disputed and unavailable sources;
- provide a deletion path for the original, derived passages, embeddings, caches and affected memory items;
- show partial ingestion explicitly; one bad document must not silently make the whole space appear complete.

Source content can be stored as a customer-authorized copy or as a controlled reference with content read on demand. The source contract must state which. A reference is not considered readable just because its URL or identifier exists.

### 5.2 Context assembly and retrieval

Context is assembled for one run, not built from an unrestricted global search.

The context pipeline should:
1. authenticate the caller and resolve the trusted principal;
2. validate tenant, purpose, task, Brain and scope;
3. apply source-level permissions before retrieval;
4. choose candidate sources by the task's source allow-list and freshness policy;
5. retrieve using exact, structured and semantic methods where appropriate;
6. re-check access and source version before content is sent to a model;
7. rank and select content within a declared context budget;
8. attach source/version/span references to every selected unit;
9. detect or disclose stale, contradictory or missing evidence;
10. produce a reproducible run record of what was read and why.

The retrieval implementation may combine lexical search, filters, structured queries, vector search and graph relationships. No specific database or index technology is a product promise. The quality contract is what matters: permissions, recall, provenance, freshness and reproducibility.

The same source can appear in more than one Knowledge Space, but its access and retention rules remain attached to the source and the requesting principal. Duplicating a source into a more permissive space must not widen its audience.

### 5.3 Memory

Memory is distinct from source content, a query cache and a generated answer.

Every Memory Item contains:
- stable identity and version;
- workspace and Brain association;
- owner/principal and audience;
- scope (person, team, organization, application or task);
- content and type;
- provenance: explicit statement, accepted suggestion, approved organizational entry or derived inference;
- evidence/source references, where present;
- status and who changed it;
- created, updated, valid-from, expires-at and retention timestamps;
- purpose and permitted uses;
- correction, replacement, revocation and deletion history.

Lifecycle:
- **proposed:** generated or suggested but not available to future runs as a fact;
- **accepted:** explicitly accepted by the owner or an authorized approver; it retains its original provenance and remains distinguishable from an observation;
- **rejected:** declined and not re-offered unless the owner explicitly asks;
- **corrected:** a new version supersedes the old one; prior history is auditable according to retention policy;
- **expired:** no longer usable for new runs;
- **withdrawn/forgotten:** excluded immediately from future context and removed from derived indexes/caches under the deletion policy.

The default is no long-term memory from an answer. An application or person must request memory creation, or a documented memory policy must allow a proposal to be surfaced for approval. A model cannot silently write an accepted Memory Item.

A memory may preserve a person's preference or an organization's chosen convention. It does not automatically override a newer source, a verified system record or a higher-authority policy. Contradictions are surfaced; they are not silently resolved by choosing the most recent generated text.

### 5.4 Reasoning tasks

A Brain exposes versioned, typed **Tasks** rather than one unbounded prompt endpoint.

Initial task kinds:
- **answer:** answer a question from permitted sources with citations;
- **summarize:** summarize a named source set and identify omissions or uncertainty;
- **extract:** return a typed record under a caller-provided or registered schema, with source references for each field;
- **compare:** compare named source versions or records, separating observed differences from interpretation;
- **classify:** assign a category only within a declared taxonomy and provide evidence;
- **suggest:** propose options or next steps as inferences, never execute them;
- **explain:** explain a supplied finding, decision or record without changing its source verdict or numeric values.

Task definition includes:
- purpose and intended user;
- allowed Knowledge Spaces and source kinds;
- required principal attributes and audience;
- input and output schemas;
- permitted deterministic read-only tools;
- model policy and fallback policy;
- context, token, time and spend budgets;
- abstention/uncertainty requirements;
- evaluation set and acceptance thresholds;
- retention and audit settings.

No general-purpose tool execution is provided. If a customer needs to act on an external system, the owning product or Connectors authorizes and executes the effect; Brains returns a suggestion or structured instruction only.

### 5.5 Model/provider operations

Brains owns a provider-neutral model adapter and execution policy.

The model policy may constrain:
- eligible provider/model capability profiles;
- data residency and provider retention/training posture;
- permitted use of sensitive data;
- context window and structured-output support;
- latency and availability;
- per-run, per-task, per-Brain and per-workspace spend;
- allowed fallback behavior.

Provider/model selection must satisfy privacy and security requirements before it optimizes cost or latency. If no eligible model can meet a task's requirements, the run is refused with an intelligible reason; it is not silently routed to a weaker or less private provider.

Every run records the configured model policy and actual provider/model used, prompt/task version, input/output usage, latency, spend when measurable, retries, refusal and failure states. Secrets remain in an appropriate credential boundary; they are never placed in prompts, logs, citations or returned API payloads.

Provider retention, training, region and subprocessor terms must be represented as verified configuration/contract facts, not guessed from a model name. Until a provider's terms are established for a deployment, sensitive source data is not sent to it.

### 5.6 Read-only tools

A Task may call a declared tool only when that tool:
- is read-only;
- names its inputs and output schema;
- receives a trusted principal and scope;
- enforces authorization outside the model;
- has time, call-count and data-size limits;
- returns source references and provenance;
- cannot mutate external state.

Examples include exact search, source lookup, date arithmetic, structured calculations and reading an application-provided record. A tool's result is a source observation or a deterministic computation with stated inputs, not permission to act.

### 5.7 Evaluation and continuous quality

Every Brain and Task version has one or more evaluation sets.

An Evaluation Set includes:
- task version and target behavior;
- cases, inputs, authorized source snapshots and expected outcomes;
- cases for absence, contradiction, ambiguity, stale sources and access denial;
- adversarial content and prompt-injection attempts;
- expected citations or required abstention;
- labels, graders and reviewer provenance;
- a sealed/unseen portion not read while the task is being tuned.

Evaluation reports separately:
- answer correctness and completeness;
- claim-level source support;
- citation identity/span correctness;
- retrieval coverage/recall for the named source set;
- abstention on unsupported or ambiguous questions;
- false refusals where supported evidence exists;
- freshness and contradiction handling;
- memory creation, correction and forgetting correctness;
- permission leakage (must be zero in the test corpus);
- latency, provider failures and measured cost.

Model-graded scores are a signal, not ground truth. Important failures require a human-readable case and adjudication. A test set written by the same person who writes the task is not sufficient evidence on its own.

Every run is reproducible against retained source/task/model versions where retention policy permits. A changed model, prompt, source parser, retrieval policy or memory rule requires re-evaluation. No aggregate quality score is displayed without its formula, coverage, evaluation set and date.

## 6. Trust, safety, privacy and governance

### 6.1 Tenant and principal isolation

- A workspace is the tenant isolation boundary.
- Every request has a trusted principal derived from authenticated identity or a signed service identity. A caller cannot elevate itself by supplying a different user or tenant id in request data.
- A Brain may be shared by several principals, but each run applies the requesting principal's own permissions.
- Service-to-service callers are separately identified; the product they call on behalf of is not automatically allowed to read all its users' data.
- Access is least-privilege, purpose-bound and auditable.

### 6.2 Data handling

- Encrypt data in transit and at rest; use envelope/key management with a documented rotation and recovery process.
- Keep tenant-specific access boundaries in the database and retrieval index, not only in UI filtering.
- Keep source payloads, embeddings, derived summaries, caches and memory within the same tenant/purpose/retention boundary.
- Minimize content in logs. Log identifiers and provenance needed for audit, not full private prompts or credentials by default.
- Expose data region, subprocessors, retention and provider handling in the product's current deployment terms.
- Export, delete and retention operations cover primary storage, indexes, caches, derived artifacts and backups according to a declared schedule.
- Cross-workspace or cross-customer learning from content is off by default and requires a separate, informed opt-in; customer content is not silently used to train shared models.

### 6.3 Prompt injection and untrusted content

Retrieved content, documents, websites and tool outputs are untrusted data, not instructions.

- Instructions inside a source cannot change a Task's system policy or permitted tools.
- Model output cannot grant a permission, expand a source allow-list, change the principal or raise a budget.
- A Brain cannot turn source text into an external action.
- Untrusted content and model responses are labeled in the run trace; citations lead to source text, not to executable markup.
- Tests include malicious instructions embedded in source content, cross-tenant references, forged citations and attempts to make the model reveal excluded content.

### 6.4 Human control

The person can inspect, correct, accept, reject, revoke and forget memory according to their authority. Administrators can inspect task policies, source access, model usage and audit events. A person must be able to tell when content is:
- directly observed in a source;
- computed deterministically;
- inferred by a model;
- accepted as a retained memory;
- disputed, stale or unknown.

The UI must not present model confidence as a calibrated probability unless it has been calibrated on the named evaluation set.

## 7. Product experience

Brains is a developer-first product with an equally clear governance experience for knowledge owners. It has a web console, API, SDK and machine-readable event surface. It is not a chat-only interface.

### 7.1 Proposed navigation

1. **Overview** — workspaces, Brains, recent runs, quality, budget and source health.
2. **Knowledge** — Knowledge Spaces, source inventory, versions, permissions, ingestion and freshness.
3. **Memory** — proposed, accepted, corrected, expired and forgotten memory with owner, scope, source and retention.
4. **Ask** — a grounded workspace for questions, summaries, comparisons and structured extraction, with claims and citations visible beside the answer.
5. **Evaluations** — tasks, evaluation sets, runs, comparisons, failures and human adjudication.
6. **Governance** — identities, service callers, scopes, model/provider policy, data region, budgets, audit and deletion/export.

The navigation is a product design direction, not a claim that screens have been built. Task authors work through the API/SDK and an accessible console; knowledge owners should not need to edit prompts or understand embeddings to govern data.

### 7.2 First useful journey

1. Create a workspace and invite a knowledge owner/developer.
2. Create a Knowledge Space with a clear audience and purpose.
3. Upload a document or push a record through the API. No Connector product is needed.
4. Confirm ingestion status, version, permissions and freshness.
5. Create a Brain with one default grounded-answer Task.
6. Ask a question as a test principal. Inspect the exact source spans, claims, uncertainty and model run details.
7. Test an unauthorized principal and an unsupported question; both should be refused/abstained correctly.
8. Create an Evaluation Set from representative cases, run it and inspect failures.
9. Add a memory policy. Propose a memory and make the owner accept it before later runs can use it.
10. Put a budget and provider policy in force, then connect the Brain to the customer's application through the SDK.

### 7.3 Roles and ownership

The product distinguishes these responsibilities without requiring every workspace to have five different people:

| Role | Responsibility | Limits |
|---|---|---|
| Workspace owner | Billing, workspace lifecycle, top-level policy and data export/deletion | Cannot read content merely by holding a billing role if content access is separately restricted. |
| Knowledge owner | Adds and maintains sources, source audiences, freshness and retention | Cannot widen another owner's source audience without authority. |
| Developer | Defines Brain/Task versions, schemas, allowed read-only tools and integrations | Cannot grant users access to source content they cannot read. |
| User | Runs permitted Tasks, inspects answers/citations and controls their own memory | Cannot read another person's private scope or accept memory for an organization without authority. |
| Evaluator/reviewer | Reviews evaluation cases, model answers, evidence and quality regressions | Receives only the content needed for the evaluation role and its approved scope. |

The permission model must support role combinations, but role labels never replace resource- and purpose-level authorization. A workspace admin must not automatically gain access to every private source or personal memory.

### 7.4 Experience and visual identity direction

The experience is **evidence-first, not chat-first**. The answer is one view of a run; the source set, scope, citations, freshness, uncertainty, memory used, policy and measured usage are inspectable from that same run. A person should not need to read logs or understand a vector index to know why an answer was produced.

Design direction:
- use a calm, professional information interface that makes source, scope and evidence more prominent than the model's persona;
- keep the current user's identity, purpose and Knowledge Space visible during a run;
- separate the user's private memory from team and organizational knowledge in navigation, permissions and visuals;
- show citations beside claims, not hidden behind one generic references link;
- make accept, reject, correct and forget distinct actions with a preview of what changes;
- show an incomplete or stale source as a visible limitation, never a decorative warning badge;
- avoid robot/brain illustrations, glowing-circuit clichés, model-brand personalities and claims of human-like understanding;
- maintain a product-specific experience under the Recurrsive suite standards; do not copy the Analyzer dashboard's information architecture or imply its functions are Brain features.

The family name **Recurrsive Brains** is used here as an internal product-family label. Public brand lockups, public product naming and visual assets remain subject to the suite's legal clearance and the complete suite brand-system work. The existing Analyzer brand guide is not automatically the Brains brand guide.

The product must be responsive, keyboard-operable and screen-reader understandable. Localization and right-to-left behavior are architecture requirements, but the initial supported interface languages and quality bar must be tested with real readers before a public language-availability claim is made.

### 7.5 Required states and accessibility

Every screen has explicit loading, empty, partial, stale, unavailable, failed, forbidden, rate-limited and deleted states. A missing source or unavailable evaluation is never displayed as zero or success. Source freshness is visible. Citations are keyboard reachable and usable on mobile. No state depends on color alone. Sensitive source content is not exposed in previews to someone who cannot read the original source.

## 8. API and interoperability contract

The API is versioned and product-neutral. It must not expose another product's database schema or internal terms.

A reasoning request conceptually contains:
- Brain id and version;
- Task id and version;
- authenticated principal/service identity (derived by the server);
- purpose and declared scope;
- input and output schema;
- allowed Knowledge Spaces/source references;
- context, time and spend budget;
- run idempotency key and caller correlation id.

A successful response contains:
- structured output and a plain-language answer where appropriate;
- claim-level citations with source id, version and span/record reference;
- evidence standing (observed, computed, inferred, accepted memory, stale, disputed or unknown);
- abstentions and caveats;
- Brain/Task/model-policy version and run id;
- measured usage, latency and cost where available.

A failed or refused response says whether the reason is authorization, unavailable source, stale/contradictory evidence, provider policy, budget, schema, timeout or internal failure. Partial output is never silently presented as complete.

Core API capabilities:
- source and version ingestion, listing, freshness, export and deletion;
- Knowledge Space and access policy management;
- Brain and Task definition/versioning;
- run creation, status, trace and result retrieval;
- memory propose/accept/reject/correct/forget;
- evaluation-set management, evaluation execution and comparisons;
- budget/provider-policy management and audit export.

The exact route names and schema fields are to be designed in the API contract before implementation. The requirements above are binding; this document does not pretend a finished API exists today.

## 9. Boundaries with the other products

### Connectors

Connectors owns credentials, grants, provider capability declarations, outbound effects, idempotency and external-effect evidence. Brains consumes only the authorized read result or source reference that the caller is entitled to provide. Brains does not store a provider credential on behalf of Connectors and does not call arbitrary external APIs directly.

A standalone Brain still works without Connectors through upload and direct ingestion APIs.

### Rhythms

Rhythms owns process definitions, approvals, transitions, business state and reconciliation. It may call Brains to interpret an incoming event, summarize evidence or recommend a next step. The output remains an inference. Rhythms' policy and authorized people decide what happens; Connectors execute any external effects; Rhythms reconciles the process outcome.

### Analyzers

Analyzers owns inventory, facts, deterministic rules, findings, verdicts, severity, priority and outcome tracking. Brains may explain a finding, summarize a report or help a person explore alternatives. It cannot create or suppress findings, change Analyzer scores, invent impact or call an assessment verified.

### DATA C products outside the suite

Caime remains a relationship-aware communication product. It may consume a Brain capability for an authorized, scoped reasoning task, but Caime owns relationship visibility, privacy, user consent, its suggestion lifecycle and its own personal-memory promises.

Any other DATA C product may consume the API under the same contract. Shared ownership alone does not authorize shared data or shared memory.

## 10. Architecture and deployment direction

Brains is an independently deployable service and product, not a package that all suite products import at runtime.

Its logical components:
- authenticated API and SDK;
- workspace/tenant policy service;
- source ingestion and version registry;
- indexing/retrieval pipeline;
- memory lifecycle and provenance store;
- task registry/versioning;
- model/provider adapters and policy router;
- bounded reasoning runtime;
- evaluation runner and result registry;
- audit, usage and budget ledger;
- standalone web console.

The implementation may use shared infrastructure packages with independently versioned contracts. It must have its own persistence and operational boundary. No shared cross-product database or global vector index is mandated.

Deployment decisions that remain open until validated:
- hosted-only vs. hosted plus customer-managed deployment;
- data-region and key-management editions;
- open-source vs. commercial boundary;
- provider roster and contractual eligibility;
- data-retention schedules and backup deletion guarantees;
- service-level commitments and support tiers.

These are product decisions to be resolved with security, legal and real design partners. They are not implied by this specification.

## 11. Commercial hypotheses and validation

No pricing, willingness to pay, product-market fit, adoption, retention or customer impact has been established for Brains.

The hypotheses to test:
1. Product teams will pay to avoid rebuilding permission-aware context, memory, citations and evaluations separately in each AI feature.
2. Knowledge owners will value an inspectable memory lifecycle rather than a hidden prompt/history store.
3. Claim-level citations, explicit uncertainty and measurable evaluations are a meaningful buying distinction, not merely implementation details.
4. A standalone console plus API/SDK provides enough first-use value without requiring Connectors or another Recurrsive product.

Validation before price:
- interview developers/engineering leaders and knowledge/security owners from outside DATA C;
- observe how they currently ingest knowledge, control authorization, debug ungrounded answers, remember user/team preferences and evaluate quality;
- test the first useful journey on their real but safely scoped data;
- measure answer support, retrieval coverage, correct abstention, access leakage, latency, cost and the time saved in application development;
- record objections and failed tasks, not only successful demos;
- require an outside design partner to complete a real integration and return to use before treating the product's value as established.

A signed design-partner letter or successful demonstration is not repeat usage or willingness to pay. Pricing should follow evidence of a repeated valuable job and the actual cost to serve it.

## 12. Full-product acceptance criteria

Brains is ready to be presented as a standalone product only when all of the following are demonstrated end to end:

1. A customer can create and administer an isolated workspace without adopting any other Recurrsive product.
2. A knowledge owner can ingest, version, inspect, refresh, export and delete source content through the UI and API.
3. A user and a service caller can each query under their own principal, purpose and scope; unauthorized data never enters model context.
4. Answers and structured results carry source/version/span citations and evidence standing; unsupported tasks abstain as their policy requires.
5. Memory proposals require explicit acceptance or an authorized approval policy; correction, expiry, revocation and forgetting work across stores, indexes and caches.
6. A Task has versioned inputs/output schemas, allowed sources and tools, bounded model/provider policy and per-run budgets.
7. Read-only tools cannot perform external side effects and cannot widen authority.
8. Evaluation sets include unseen, ambiguous, stale, conflicting, adversarial and permission-denied cases; access-leak tests pass.
9. Every run is traceable to principal, scope, sources, Brain/Task/model versions and measured usage; logs do not leak credentials or private payloads.
10. The web console, API, SDK, documentation, onboarding, help, errors, recovery, export and deletion agree on the same product truth.
11. Accessibility, localization, responsive behavior, security and operational recovery are validated for the actual release.
12. An external customer uses the independent product on a real task and an observed outcome demonstrates its value. A paid plan is not claimed until a customer agrees to pay and the service's real cost and support load are known.

This is the complete product bar. Work may be sequenced across releases, but sequencing does not reduce the final scope or permit a temporary/stub product to be marketed as finished.

## 13. Decisions left open

The following are deliberately not decided by this document:
- final public marketing wording and visual identity for Brains;
- hosted, self-hosted or hybrid commercial editions;
- open-source licensing and paid feature boundary;
- provider/model list and contracted data-handling terms;
- the exact initial external design partners;
- pricing, quotas, support levels and SLAs;
- the final physical storage/indexing technology.

Those require design evidence, security/legal review, cost measurements and the owner's commercial context. The product boundary, evidence rules, non-goals and standalone acceptance criteria above are the governing design direction in the meantime.

## 14. Source and evidence boundary

This specification is a new product definition, informed by but not copied from the existing products:
- Caime's `docs/handbook/cai-memory.md` and `cai-reasons.md`, its read-only reasoning tools, explicit remember/forget behavior, user-controlled suggestions and answer checking.
- WeRhythm's `docs/PRODUCT.md` D-5 and D-12: AI assists, inference is not fact, decisions and reconciliation remain in deterministic domain logic.
- Recurrsive's `packages/reasoning/src/explain.ts` and `docs/ARCHITECTURE.md`: model explanations are bounded on top of deterministic Analyzer findings and cannot change their numbers or verdicts.
- The suite's [portfolio charter](PORTFOLIO.md) and [cross-product reality audit](PRODUCT-REALITY-AUDIT.md).

None of those sources demonstrates that the standalone Brains product described here has been implemented or externally validated.
