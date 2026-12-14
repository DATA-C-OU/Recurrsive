# Recurrsive portfolio charter

**Decision date:** 2026-12-14  
**Owner:** DATA C  
**Status:** Portfolio architecture selected; this charter records the product boundaries and current evidence. Public suite-brand rollout remains blocked on trademark clearance.  
**Scope:** Connectors, Brains, Analyzers and Rhythms as four standalone products in one suite.

## 1. The decision

DATA C's suite is named **Recurrsive**.

The suite consists of four independent products:

1. **Recurrsive Connectors** — connect applications and agents to outside systems with controlled access and accountable effects.
2. **Recurrsive Brains** — provide reusable intelligence, context, memory and reasoning.
3. **Recurrsive Analyzers** — inspect a defined subject, evaluate evidence and track whether a change altered the assessment.
4. **Recurrsive Rhythms** — coordinate processes, transitions and recurring operations over time.

The working descriptor (not yet approved as public marketing copy) is **Connect. Understand. Improve.**

This is a portfolio decision, not a claim that all four products are built, launched, validated or legally cleared. Each product has to earn its own customer value and readiness. The name Recurrsive is selected strategically; no public launch, trademark filing, large-scale rename or new product mark is authorized by this document.

The owner reports that the Recurrsive.com and Clibba.com domains are held. Domain ownership is not trademark clearance and does not establish a right to use a mark.

## 2. What the suite is

Recurrsive is a family of independent software products that connect systems, provide intelligence, analyze evidence and coordinate processes.

The suite is **not** one mandatory application, one shared workflow, one database, one account system or one runtime that every customer must adopt. It is a product family with a coherent portfolio identity and explicit interoperability contracts.

A customer must be able to buy, deploy, operate, secure, upgrade and receive support for any one product without buying or deploying the other three. A product may embed a shared library or use a hosted common capability, but it must not require a separately licensed sister product or depend on that product's uptime to deliver its primary value. Any embedded shared capability must have a clear support and upgrade boundary.

The suite can offer optional cross-product experiences and bundles. Neither is a prerequisite for standalone use.

## 3. Product charters

The following boundaries are the portfolio contract. They define what each product is responsible for and what it must leave to another product. Where a product has not yet been specified or validated, the scope below is a design direction, not a statement of shipped capability.

### 3.1 Connectors

**Promise:** Give applications, services and agents reliable, permissioned access to outside systems, with an honest record of what happened.

**Owns:**
- System and provider descriptions, capabilities, typed input/output contracts, adapter kits and their declared/tested/certified status.
- Credential custody, grants, actor identity at the integration boundary, mandates, scope checks, budgets and approval of one exact external effect when required.
- Guarded egress, inbound signals/webhooks, safe retries, rate limits, circuit breaking and provider health.
- Durable recording of a change before it is sent; idempotency where the provider supports it; treatment of a lost answer as unknown; read-back after the provider's settle window; and evidence-backed receipts.
- A conformance suite and reference runtime so providers are described and tested through data and reusable primitives rather than product-specific branches.

**Does not own:**
- The business reason an application wants a change.
- Multi-step business workflows, process lifecycle, or orchestrating a process's human approval chain. Its approval is for one exact external effect, not a multi-step business decision.
- An agent's memory, reasoning or product decisions.
- A data warehouse, general analytics store or a universal business ontology.
- A promise that every provider is equally tested. Availability and trust level must be visible per operation and kit.

A small declarative desired-state layer may keep a state true only where the state can be read back and a person can override it. It must not grow into a workflow engine.

**Standalone test:** A developer or organization can connect a system, define authority, execute and verify a supported operation, inspect its evidence and operate it without adopting Brains, Analyzers or Rhythms.

**Source-derived design direction:** The December 13 Girih proposal describes a separate product with its own repository, 21 primitives, kits, conformance and outcome evidence. Its key principle is that a new system or adopting product is data in a manifest, not a special branch in code. It explicitly rejects one lossy connector interface for every adopter and a workflow engine inside the gateway.

**Commercial hypothesis (not validated):** The Girih design proposes an open-source runtime, SDK, kits and conformance tools, with paid hosted service and certification/evidence capabilities. No price, willingness to pay or external market demand is established. Outside design partners must validate the hosted proposition before it is priced or opened broadly.

**Naming:** The product family is Connectors. The underlying runtime should use neutral technical names such as `integration-kernel` or `effect-gateway`. Girih is a proposal in the supplied design document, not an approved product name.

### 3.2 Brains

**Promise:** Make intelligence reusable, contextual and accountable, rather than embedding a different opaque AI layer in every application.

**Proposed scope owns:**
- Context assembly, retrieval, knowledge and memory with explicit ownership, purpose, retention and access boundaries.
- Reasoning and structured interpretation that can explain which inputs and sources support an answer.
- Model/provider adaptation, task selection, evaluation and operational controls for quality, latency, privacy and cost.
- Reusable intelligence interfaces that products can call without inheriting a particular model vendor or a product-specific persona.

**Does not own:**
- The authority to access a customer's systems or hold provider credentials.
- The authority to execute external effects or declare that an external action succeeded.
- Workflow state, approvals or process orchestration.
- Deterministic measurements, analyzer rules, scores or evidence verdicts that belong to an Analyzer's defined evaluation model.
- Unbounded autonomy or permission to turn model output into an unreviewed business action.

A Brain may interpret evidence and recommend an action. It must preserve provenance and uncertainty. An inference is not an observation, a fact, a permission or proof of success. External actions must pass through the product that owns the relevant authority and execution contract.

**Standalone test:** A customer can use the intelligence capability with its own sources and supported interfaces, without adopting the other Recurrsive products. It must have a defined memory model, an intelligible answer/provenance model, measurable quality and a usable way to control data and cost.

**Current status:** A full product specification now exists in [`docs/BRAINS.md`](BRAINS.md). It is a product definition, not an implementation, deployment, external customer validation or pricing evidence. Its initial developer-facing customer segment is a hypothesis to test; no willingness to pay or market demand is established. Brains is not yet a standalone product in market.

### 3.3 Analyzers

**Promise:** Turn evidence about a defined subject into explainable findings, priorities and outcomes that can be checked.

**Owns:**
- Subject inventory and evidence acquisition within its declared scope.
- Typed facts, relationships and analysis models.
- Deterministic evaluation, findings, confidence/basis, prioritization and explicit unknowns.
- Explanation of why a result exists and what evidence supports it.
- Outcome tracking that distinguishes a code change from a finding no longer detected, including regressions and unknowns. A finding disappearing is not, by itself, proof that the underlying problem is solved or that the change was beneficial.

**Does not own:**
- General-purpose agent behavior or a model that invents findings, scores or measurements.
- External credentials or unrestricted execution against other systems.
- Workflow orchestration or a business process engine.
- Broad telemetry collection or a general-purpose data warehouse unless a future product definition explicitly adds and validates that capability.

**Initial product:** The existing Recurrsive software-analysis product is the first product in this family. Its current promise remains narrow and evidence-bounded: for TypeScript, JavaScript and Python repositories, tell a software team what to fix first, show the evidence and check on a later analysis whether the finding remains. Its strategy explicitly says it is not a linter/SAST replacement, not an observability platform, not a coding assistant and not a broad engineering-delivery analytics platform.

The suite decision does not expand that product's current language support, data coverage, market claims or capabilities. A future Analyzer may inspect a different subject, but it needs its own proposition, evidence model and validation.

**Standalone test:** A customer can submit or connect a supported subject, obtain a reproducible assessment with evidence and limitations, and follow the outcome without requiring Brains, Connectors or Rhythms. Optional integrations may enrich the analysis but cannot be a hidden prerequisite.

### 3.4 Rhythms

**Promise:** Turn intentions, events and schedules into controlled processes whose transitions and resulting states remain visible over time.

**Owns:**
- Process definitions, lifecycle states, transitions, triggers, schedules, orchestration and process-level human approvals.
- Operational ownership, hand-offs, time-based behavior and exception handling.
- Process-level retries, reconciliation and desired-state behavior, including explicit handling of manual overrides and drift.
- Process history, operational visibility and evidence that the intended process state was reached.

**Does not own:**
- Provider credential custody, low-level connector transport, provider-specific idempotency or the proof of an individual external effect. Those belong to Connectors. A process approval is not a substitute for a Connector mandate or an approval bound to one exact effect.
- General intelligence, long-term knowledge or model reasoning. Those belong to Brains.
- General system inspection, independent assessments or deterministic diagnostic findings. Those belong to Analyzers.
- A claim that a task was completed merely because a workflow step or agent returned success.

A Rhythm can coordinate an action through Connectors, use a Brain for bounded interpretation and consume an Analyzer's findings. Each integration is optional and uses a versioned contract. Rhythms must retain a supported standalone execution path when the Connectors product is not separately deployed or licensed.

**Standalone test:** A customer can define, operate and inspect a process—including its lifecycle, approval, exception and reconciliation behavior—without adopting Brains or Analyzers, and without needing a separate Connectors subscription to make the primary process work.

**Mapping of existing work:** The December 2 WeRhythm design separated a connection kernel from operational control: connections, capabilities, attempts, sync and egress belong in the Connectors boundary; rhythms, transitions, reconciliation, directory and approvals belong in the Rhythms boundary. This is a portfolio mapping, not permission to mechanically rename, merge or move existing repositories. The current WeRhythm product and code must be inventoried before a product-name, repository or migration decision. Do not claim that WeRhythm has already become Recurrsive Rhythms.

## 4. How products work together

The products can form a useful sequence without becoming one product:

1. An Analyzer observes a subject and produces an evidence-backed finding.
2. A Brain can interpret the finding and help a person reason about options, while preserving source and uncertainty.
3. A Rhythm can turn an approved decision into a process with clear ownership, transitions and reconciliation.
4. Connectors can perform and verify the external effects required by that process.

Not every use case needs all four. A customer may use Connectors alone to integrate systems, Brains alone to reason over its own information, Analyzers alone to assess a codebase, or Rhythms alone to manage a process.

The proof boundary differs by product:

- **Connectors proves an external effect:** the outside system's own record or an authorized read-back supports the receipt. A lost or unreadable answer remains unknown or unverifiable; a workflow step or model response cannot confirm it.
- **Rhythms records process-state evidence:** the process checks whether the intended state was reached, its transitions and exceptions were handled, and—where required—the state was kept or reconciled over time. A sequence of accepted API calls alone is not proof that the business process succeeded.
- **Analyzers reports a declared assessment:** its evidence and evaluation support the finding, and a later analysis reports whether that finding remains detected, changes or regresses. The absence of a finding is not, by itself, proof that the underlying problem is solved or the change is good. It does not certify an unrelated external effect or business outcome.
- **Brains explains and reasons:** it identifies its sources, assumptions and uncertainty and is evaluated for quality. Its output is not, by itself, an observation, permission, measurement or proof.

A product must never assume that another product's output is authoritative merely because it came from the suite. Contracts must distinguish an observation, an inference, a decision, an authorized effect, an attempted effect and a confirmed outcome.

## 5. Shared foundations and hard boundaries

Shared foundations are standards and reusable implementations, not a mandatory central runtime.

The suite should standardize where common meaning creates real interoperability:
- Versioned API, SDK, event and webhook conventions.
- Identity references and explicit actor/principal/tenant boundaries, without forcing one account database or identity provider.
- Provenance, timestamps, source references, uncertainty and evidence standing.
- Capability/action descriptions, risk and reversibility where applicable.
- Security, privacy, consent, retention, audit and deletion expectations.
- Accessibility, localization, error/empty/loading states and a coherent visual language.
- Compatibility, conformance, lifecycle, release and deprecation rules.

The suite must not mandate:
- One shared database, cross-product data lake or unrestricted shared memory.
- One account, login, deployment, control plane or billing relationship for all products.
- One generic interface that erases meaningful differences between product domains.
- Cross-product data sharing without explicit authority and purpose.
- A central AI layer that can bypass a product's deterministic evaluation or permission checks.
- A central workflow engine hidden inside Connectors or Brains.

Each product owns its domain model, application behavior, data access decisions, API surface, release lifecycle, product documentation and customer support. Shared packages are versioned independently and may be adopted incrementally. A product may keep its own runtime where that is the better engineering and operational choice.

Dependencies should be acyclic. Connectors must not import business workflows; Brains must not control external authority; Analyzers must not rely on model judgments for deterministic verdicts; Rhythms must not duplicate connector custody or become a second intelligence engine.


### Competitive position across the four product families

**Decision:** Do not position Recurrsive as a suite that is better than every alternative at every capability. The four families sit in different markets with different buying criteria. A single competitor ranking or one suite-wide benchmark would be misleading. Compete product by product for a declared customer job, and test whether optional cross-product use creates additional value without weakening standalone independence.

The landscape below is based on official vendor product pages and documentation reviewed on 14 December 2026. These sources establish the capabilities vendors document; they do not establish comparative performance or customer outcomes.

| Product family | Relevant alternatives and documented strengths | Recurrsive's differentiation hypothesis — not yet proven |
|---|---|---|
| **Connectors** | [Nango](https://nango.dev/platform/auth) documents managed authentication across 1,800+ APIs, token refresh and secure credential handling; its [MCP/tools offering](https://nango.dev/platform/mcp/) documents a large ready-made tool catalog. [Pipedream Connect](https://pipedream.com/connect) documents managed auth, prebuilt tools/triggers and a managed runtime. [Merge Unified](https://docs.merge.dev/merge-unified/overview) offers hundreds of normalized customer-facing integrations across product categories. | Compete on the trustworthiness of an external effect—not the size of the integration catalog: exact authority and purpose, capability-specific contracts, idempotency, explicit unknown states, provider read-back and evidence-backed receipts. This only matters if customers demonstrably need stronger effect assurance than their current platform gives them. The standalone Recurrsive Connectors runtime is not yet evidenced as built or deployed. |
| **Brains** | [LangGraph](https://docs.langchain.com/oss/python/langgraph/overview) provides durable execution and stateful agent orchestration; [Letta](https://docs.letta.com/) focuses on stateful agents and persistent, editable memory; [Zep/Graphiti](https://help.getzep.com/v4/overview) offers temporal context graphs, governed enterprise context, source traceability and hybrid retrieval. | Compete on an inspectable contract for source permissions, claim-level provenance, memory ownership/lifecycle, bounded tasks and task-specific evaluations—not on having “memory” or “RAG” alone. These capabilities already exist in parts of the market. Brains must prove that its combined permission, correction/deletion, provenance and evaluation behavior is materially better for a specific customer job. Brains is specified, not implemented or externally validated. |
| **Analyzers** | [SonarQube](https://www.sonarsource.com/products/sonarqube/) documents broad code-quality/security coverage, pull-request and coding-agent workflows, AI-assisted fixes and more than 45 supported languages/technologies. [CodeScene](https://codescene.com/product/behavioral-code-analysis) documents behavioral hotspot analysis, CodeHealth based on 25+ code smells across 30+ languages, automated reviews and AI-assisted refactoring. [CAST Imaging](https://www.castsoftware.com/imaging/capabilities) maps application structure, data access, call paths and inter-application dependencies; its [MCP server](https://doc.castsoftware.com/imaging/mcp-server/imaging/) exposes architecture and impact information to AI clients. [Semgrep Code](https://semgrep.dev/products/semgrep-code/) combines deterministic SAST with AI-assisted analysis; [GitHub CodeQL](https://docs.github.com/en/code-security/concepts/code-scanning/codeql/codeql-code-scanning) provides semantic code analysis for vulnerabilities and errors. | The current Recurrsive Analyzer's hypothesis is to make repository evidence, explainable work prioritization, human decisions and re-analysis outcomes one coherent loop. This is not proof it is more accurate, useful or economical. It does not currently match the breadth of these platforms, and dedicated AI review products may be stronger for pull-request review and remediation. Its advantage must be shown against the best realistic tool stack for the exact job. |
| **Rhythms** | [Temporal](https://docs.temporal.io/durable-execution) documents durable workflow state, replay and retry behavior across failures. [Camunda](https://docs.camunda.io/docs/components/concepts/processes/) documents BPMN process orchestration across people, systems, microservices and AI agents, including long-running processes, human tasks and recovery. | Compete on business-outcome control: reconcile intended business state against authoritative systems, preserve evidence for each transition and effect, surface drift/unknown/conflict and govern recovery—not merely report that a workflow step or worker returned success. Temporal and Camunda are mature alternatives for durable execution and process orchestration; this distinction must be proven in customer workflows. WeRhythm's mapping to the Rhythms family still requires its designated Master to ratify against the live repository and customer usage. |

#### The portfolio-level thesis

The potential suite advantage is not “four products in one dashboard.” It is a coherent, optional chain in which:
1. Analyzers produce a reproducible assessment with evidence and limitations.
2. Brains can interpret that evidence under explicit source permissions and uncertainty.
3. Rhythms can coordinate an approved process with durable ownership, transitions and reconciliation.
4. Connectors can execute authorized external effects and return evidence from the provider.

A customer may use any one product alone, combine two, use all four, or replace one with a third-party alternative. No product may degrade its standalone behavior when a sister product is absent. The shared contracts—identity references, purpose, permissions, provenance, evidence standing, uncertainty, effect receipts and versioning—must make combination easier without erasing each product's domain meaning.

This is a **portfolio hypothesis**, not a current competitive moat. Similar workflows can be assembled from established alternatives, and the suite has not yet demonstrated that its integrated path reduces engineering effort, improves operational outcomes or costs less than a realistic stack. Shared architecture is not customer value by itself.

#### How to prove it

- Define one primary customer job for each product family and identify the strongest alternative or realistic combination that customers actually use for that job.
- Build a separate benchmark and customer-outcome scorecard for each family. Do not combine API counts, rules, model scores, workflow steps or feature totals into a single “Recurrsive score.”
- Use identical, pinned inputs and fair configuration; independently label correctness and usefulness; disclose unsupported scope, unavailable evidence, setup work, latency, cost and human review burden.
- Pre-register the customer-valued outcome and acceptable trade-offs before each comparison. Choose thresholds from the consequence of error and the smallest commercially meaningful improvement, not from round numbers selected for a roadmap.
- Test suite interoperability separately from standalone product performance. Measure whether customers can connect products without duplicate setup, loss of permissions, contradictory state, additional operational burden or dependence on one central runtime.
- Validate with independent design partners and repeated use in real operating environments. Internal dogfooding, working code, passing CI, signed contracts and a live endpoint are not substitutes for observed external outcomes.

Until this evidence exists, the correct statement is that Recurrsive has a coherent four-product strategy and differentiated hypotheses worth testing—not that the suite or any family outperforms all alternatives.


## 6. Product independence acceptance

A product is not considered standalone because it has a separate name or repository. Before it is marketed as independently deployable and useful, it must demonstrate:

1. Its own clearly stated customer, problem, promise and non-goals.
2. An onboarding path and first meaningful outcome that does not require another suite product.
3. Its own supported deployment or service boundary, data lifecycle, security model and operational ownership.
4. A documented, versioned API or integration surface; sister products are optional consumers, not privileged hard-coded callers.
5. Independent failure behavior: an unavailable sister product does not silently break its primary use case.
6. Separate pricing and support terms, with optional bundles clearly described.
7. Real tests against representative systems and user journeys; product claims match what those tests establish.
8. Accessible, understandable UX across first run, normal use, errors, uncertainty, recovery and deletion.

If a product cannot meet one of these conditions, describe the limitation plainly. Do not claim independence prematurely.

## 7. Current portfolio evidence and maturity

The following is the honest position from the supplied documents and the Recurrsive repository hand-off. It is not a claim that a full audit of every product repository was completed on this date.

| Product | What is evidenced | What is not yet established |
|---|---|---|
| Connectors | A detailed independent product design exists; shared plumbing has been implemented separately in the Caime, WeRhythm and Recurrsive codebases. The Girih proposal defines a general product and primitives. | No dedicated product repository or completed standalone runtime is evidenced by the supplied design; no outside design partner or willingness to pay has been demonstrated. |
| Brains | The product boundary and full specification are recorded in [`docs/BRAINS.md`](BRAINS.md). Existing Caime, WeRhythm and Recurrsive intelligence remains product-specific. | No standalone Brain implementation, deployment, external users, value validation or pricing are evidenced. The target customer and commercial case remain hypotheses. |
| Analyzers | The Recurrsive analyzer has a working repository, CLI, server, dashboard and website, with evidence-led rules and a defined product strategy. | Its strategy states that no team outside its makers has used it. The December 13 product-experience foundation was merged but its production rollout still required deployment and verification in the December 14 repository hand-off. Broader Analyzer promises are not established by the current product. |
| Rhythms | WeRhythm has an existing product and codebase. The December 2 design describes operational control, transitions, reconciliation, approvals and related work. | The exact boundary between the current WeRhythm product and the new Rhythms family has not yet been audited and ratified against its current repository, UX, commercial commitments and real user activity. The December 2 design reports a signed organization whose people had not yet started; this dated statement must be rechecked before public claims. |

Caime remains a separate DATA C product and a potential consumer of Connectors and Brains. It is not automatically absorbed into the Recurrsive suite. The same applies to any other DATA C product: use a product only where its customer problem and contracts fit, not because it shares an owner.

## 8. Name and public-brand gate

**Selected strategic suite name: Recurrsive.** Clibba is not selected. No third name is being adopted now.

Clibba is rejected as the fallback because public screening found the registered **CLOBBA** software mark associated with call analytics and reporting. This is a naming-risk signal, not a legal conclusion that the marks are confusingly similar.

There is also a material clearance issue for Recurrsive itself. Public search results show a US **REQURSIVE** application, serial no. 99680181, filed on 2026-03-03 for SaaS involving hierarchical decomposition of system descriptions in Class 42. Search results also surface a **RECURSIVE SYSTEMS** application, serial no. 50229499, filed on 2026-11-20 for a different software service in Class 42. These records must be retrieved and assessed by counsel in official databases; this document does not determine their present procedural status, ownership, scope or legal effect.

Authoritative starting points:
- [USPTO: checking an application or registration](https://www.uspto.gov/trademarks/apply/check-status-view-documents)
- [USPTO TSDR](https://tsdr.uspto.gov/)
- [USPTO: likelihood of confusion](https://www.uspto.gov/trademarks/search/likelihood-confusion)
- [REQURSIVE search-result record](https://trademarks.justia.com/996/80/reqursive-99680181.html)
- [CLOBBA search-result record](https://trademarks.justia.com/887/36/clobba-88736177.html)

Before any public suite launch or broad product renaming, trademark counsel must search and assess the exact spelling and relevant similar marks in the intended territories and software/service classes, including the US, EU, UK and any launch markets. Counsel must also assess the existing Recurrsive product's use, ownership, domain position and the proposed product-family lockups.

Until that clearance is complete:
- Keep current public product names, domains, URLs, package names and repository names unchanged.
- Do not announce that Recurrsive is legally cleared or registered.
- Do not rename WeRhythm, Caime or any other product by implication.
- Do not publish Girih or another proposed name as the Connectors brand.
- If counsel advises that Recurrsive cannot safely be used, reopen the suite-name decision and develop a new distinctive candidate. Clibba is not the automatic fallback.

## 9. Decisions and next work

**Decided on 2026-12-14**
- The suite is strategically named Recurrsive, subject to legal clearance before public rollout.
- The four standalone product families are Connectors, Brains, Analyzers and Rhythms.
- The existing Recurrsive software analyzer is the first Analyzers product; its current product promise and evidence limits remain unchanged.
- Connectors owns external access and accountable effects; Rhythms owns process orchestration and lifecycle.
- Brains owns reusable intelligence, context, memory and reasoning, but not facts, authority or side effects.
- Analyzers owns evidence-based assessment and outcome verification within a declared scope.
- Each product must satisfy the independence acceptance criteria; optional suite integration does not create mandatory dependencies.
- Clibba is not selected. Girih remains an unapproved proposal for the Connectors product/kernel.

**Next, in order**
1. Obtain formal trademark clearance for Recurrsive and the proposed family lockups before public brand changes.
2. Review [`docs/PRODUCT-REALITY-AUDIT.md`](PRODUCT-REALITY-AUDIT.md) and validate its reuse recommendations with the designated Masters of Caime and WeRhythm before changing either repository.
3. Validate [`docs/BRAINS.md`](BRAINS.md) with external developers and knowledge/security owners; test the first useful journey and evaluation contract before committing to implementation, pricing or public promises.
4. Complete independent product charters and acceptance tests for Connectors and Rhythms, including the standalone path and the provider/effect and process-level responsibilities.
5. Define versioned cross-product contracts and conformance tests only for concepts that genuinely need shared meaning.
6. Design the full suite brand architecture and each product's UX separately, reusing accessibility and design-system principles without cloning one application's navigation or screens across all products.
7. Validate each product with external users and measurable outcomes before claiming product-market fit, broad adoption or customer impact.

## 10. Source basis

Internal source documents reviewed for this charter and its current evidence audit:
- `The effect gateway`, dated 2026-12-10: effect lifecycle, authority, credential custody, attempts, read-back, evidence and receipts.
- `Girih: the shared foundation as a product`, dated 2026-12-13: standalone Connectors foundation, primitives, independent adoption, certification, risks and the proposed Girih name.
- `WeRhythm Connect: the outcome kernel`, originally dated 2026-12-02 and revised in its "From scratch" review dated 2026-12-09: separation of connection kernel and operational control, with the latter's rhythms, transitions and reconciliation.
- `docs/PRODUCT-REALITY-AUDIT.md` (2026-12-14): read-only audit of the current Caime, WeRhythm and Recurrsive repositories, their product/domain boundaries, reusable primitive candidates, authority constraints and evidence gaps.
- `docs/BRAINS.md` (2026-12-14): full standalone product specification for a governed intelligence and knowledge runtime, with source-scoped context, controlled memory, bounded reasoning, evaluation, governance and interoperability boundaries.
- This repository's `docs/STRATEGY.md`, `docs/PRODUCT-EXPERIENCE.md`, `docs/BRAND.md`, `docs/UX-ARCHITECTURE.md`, `docs/ARCHITECTURE.md` and `docs/ROADMAP.md`.

Source claims retain their source dates. Where a statement describes a proposal, a hypothesis or an unverified production state, this charter does not upgrade it into a shipped capability or customer proof.
