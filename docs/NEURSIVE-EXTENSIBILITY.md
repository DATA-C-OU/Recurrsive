# Neursive — Plugin and extensibility architecture

**Status:** first-principles proposal for owner and designated-Master review  
**Date:** 18 December 2026  
**Scope:** shared packaging, discovery and trust conventions across independently governed host products  
**Decision state:** recommendation only; no package schema, runtime or registry is approved or implemented

## 1. Executive decision

Adopt **Plugin** as the user-facing name for an installable package that adds one or more supported capabilities to a host product.

Design a **shared, host-neutral Plugin composition contract and an optional future Neursive Plugin Directory/aggregator**, reusing the MCP Registry and existing artifact/package registries where they fit. Do not create a competing MCP-server registry or one universal Plugin runtime, permission system, identity provider, database or execution engine.

A Plugin is a **distribution and composition boundary**. It is not:
- a connector;
- a provider account or connection;
- a permission or authorization grant;
- a model tool or callable action;
- a workflow execution;
- a microservice or runtime;
- a promise that every host can run every contribution type.

A Plugin may contain several compatible contributions. Each host product decides which contribution types it supports and retains authority over installation policy, identity, data, permission checks, execution, user experience and removal.

Caime may participate as an independently governed host. Participation in the Neursive Plugin ecosystem does not make Caime a Neursive product or transfer ownership of Caime's domain.

## 2. First-principles user need

People do not primarily want to install a connector, skill, tool, workflow engine or agent framework. They want to add a useful ability and then use it with minimal repeated setup.

A coherent system must therefore support one understandable journey:

1. Discover something that solves a recognizable job.
2. Understand what it adds, who publishes it, where it works and what it needs.
3. Install it into a specific product or workspace.
4. Configure required services and authorize only the necessary access.
5. Use its capabilities through the host product's normal experience.
6. See what it did, what it could not do and what remains uncertain.
7. Update, disable or remove it without corrupting historical records or silently broadening access.

The package should make related pieces convenient to install together. It must not hide their differences or combine their permissions into one blanket trust decision.

## 3. The architecture: five distinct levels

| Level | Concept | Responsibility |
|---|---|---|
| Distribution | **Plugin** | Identifies, packages, versions, publishes and installs related contributions. |
| Package contents | **Contributions** | The typed things the Plugin adds to compatible hosts. |
| Host contract | **Extension points** | The explicit interfaces a product offers for contributions of a given type and version. |
| Host runtime | **Product capabilities** | Executes, presents and governs a contribution using the host's own policies and data. |
| Runtime state | **Installation, configuration, connection, grant and operation** | Records what was installed, configured, authorized and actually invoked. |

These are different abstraction levels, not five services or databases. A first implementation may keep them in one deployable product.

### 3.1 Plugin

A Plugin is a signed, versioned package with stable identity and declared compatibility. It contains one or more contributions and enough metadata for a host to evaluate whether and how to install them.

A Plugin may be:
- skills only, with no external connection;
- an integration package that exposes provider capabilities;
- a workflow template using capabilities already available in the host;
- a combination such as a skill, an integration, workflow templates and an optional UI;
- a host-specific domain extension, such as an analyzer/rule pack, where that host explicitly supports it.

A package does not become portable merely because its manifest is shared. Each contribution must declare the host and extension-point versions it actually supports.

### 3.2 Contributions

Use **Contribution** as the neutral term for a typed component delivered by a Plugin. Contribution types should be deliberately limited and versioned. A proposed initial vocabulary is:

| Contribution type | Meaning | Authority by itself |
|---|---|---|
| Skill | Instructions, references, templates and supporting resources that guide a repeatable task. | None |
| Connector | A provider/protocol adapter that implements a declared integration contract. | None |
| Capability declaration | A typed read, event subscription or effect the host may expose through a connector or native implementation. | None |
| Workflow definition | A declarative template for coordinating steps, decisions, dependencies and expected outcomes. | None |
| Experience component | An optional host-rendered panel, card, form or other UI contribution. | None |
| Domain extension | A host-specific contribution such as an analyzer/rule pack, when the host defines and validates that extension point. | None |

This is a proposed vocabulary, not a requirement that every host support every type. Avoid creating a separate service or package for each contribution type.

### 3.3 Capabilities, tools and operations are not synonyms

- **Capability:** what a host or integration can do, with an explicit contract, input/output shape, scope, risk and verification limits.
- **Tool:** one interface through which a person, application or model invokes a capability. MCP tools are one possible interface.
- **Operation:** one requested or attempted execution, with its authority context, parameters, attempts, result and evidence. Haiky may own a detailed external-operation lifecycle; other products can use their own terms.
- **Workflow definition:** a reusable coordination template. A running process is a host-owned instance with its own state and authority.
- **Action:** do not standardize this overloaded word as a universal Neursive type. Keep precise product-local meanings.

A tool description or manifest claim is not an authorization check. A model-visible tool is not itself the capability's source of authority.

### 3.4 Provider, connector, connection and grant

These four concepts must remain distinct:

- **Provider:** the external service or system, such as Google Workspace.
- **Connector:** the implementation that communicates with a provider or protocol.
- **Connection:** a configured relationship to a particular provider account, endpoint or installation. Use a qualified name such as Provider Connection in shared contracts; user-facing language can be simpler.
- **Grant:** the provider authorization and permitted scope associated with a principal and connection.

Installing a Plugin that includes a Connector does not create a Connection or Grant. Connecting an account does not authorize every capability the Plugin might expose.

## 4. Neursive Plugin ecosystem

The recommended shared Neursive-level responsibility is **composition, discovery and distribution metadata—not execution**.

A future Neursive Plugin Directory should be an aggregator and compatibility experience, not a new universal registry or server runtime. It may index:
- Neursive Plugin composition manifests;
- MCP servers using the official MCP Registry metadata and supported private registries;
- package artifacts hosted in ordinary package registries or publisher-controlled locations;
- private organization catalogs and approved first-party sources.

The official MCP Registry already provides namespace-verified metadata for publicly accessible MCP servers, a `server.json` format, a REST API and links to package registries. It is currently in preview, does not host the actual code/binaries, does not support private servers in its public registry, and expects downstream aggregators to curate its metadata. Neursive should consume that ecosystem where applicable rather than duplicate MCP server records or pretend the MCP Registry is a complete Plugin marketplace. A private registry or package source should remain possible. See the MCP Registry's [scope and ecosystem](https://modelcontextprotocol.io/registry/about).

The Neursive layer has a narrower job that the MCP Registry does not solve by itself: describe a **composed Plugin** that groups compatible contributions (for example, a Skill served over MCP, one or more MCP server integrations, a product-specific workflow template and an optional host experience), maps them to supported host products/extension points, and gives the user one coherent setup and update review.

A future directory may provide:
- package identity and publisher namespace;
- package versions, release history and changelog;
- supported host products and extension-point versions;
- typed contribution references and compatibility;
- artifact integrity/provenance references;
- declared data flows and access requirements;
- security advisories and support information;
- search, categories, curation and source selection.

It must not hold provider credentials, run plugin code, make product authorization decisions, or become the source of truth for a host's installed state. Actual artifacts remain at their referenced package/server sources.

**Do not build a marketplace service merely to complete the architecture diagram.** First define a minimal composition manifest and validate one useful package across more than one host. Build a directory UI and distribution service only when publishers and consumers demonstrate demand.

## 5. Product hosts and responsibility

### 5.1 Caime

From first principles, Caime should be able to host Plugins that add useful personal and organizational capabilities. Plausible contributions include skills, provider integrations, contextual experiences/cards and workflow templates.

Caime must own:
- the Caime user experience and relationship context;
- its people, relationships, conversations, personal context, identity and product permissions;
- which Plugin contributions may appear in which context;
- which data can be shown or shared with a Plugin;
- user-facing consent and review.

A provider connection and a person-to-person relationship are different things. Do not let generic Plugin language collapse them.

Caime should not need to expose every internal product API as a Plugin extension point. Only stable, supported interfaces should be installable.

### 5.2 Haiky

Haiky should be a first-class Plugin host for provider integration packages. A provider Plugin may contribute:
- connector implementation and its immutable version;
- provider capabilities and schemas;
- authentication and scope requirements;
- event/read behavior;
- idempotency and retry semantics;
- side-effect classification;
- verification/read-back behavior and evidence limitations;
- conformance fixtures and operational limits.

Haiky retains control of connector admission, execution isolation, secret brokering, egress, policy, approvals, operations, verification, reconciliation and recovery.

An installed provider Plugin is not trusted merely because its publisher is listed. Executable third-party connectors remain disabled until artifact integrity, publisher admission, isolation, credentials, network restrictions, resource budgets and independent security validation are approved and implemented. A first-party-only initial policy is a sensible proposed default, not a claim that the existing Haiky proposal is owner-approved.

Workflow definitions may also be Plugins, but the workflow's business authorization and process lifecycle remain host-owned.

### 5.3 Recurrsive

A clean-sheet Recurrsive design could support Plugins through deliberately narrow host extension points, for example:
- deterministic analyzer/rule packs;
- evidence-source adapters;
- report or output contributions.

A rule pack must declare its inputs, outputs, scope, evidence, method and version. The same pinned pack and same declared input should produce reproducible results. It must not silently alter core ranking or suppress findings, send source code to a provider, or execute unrestricted code.

Custom analysis packages are a possible product capability, not an assumption that a generic Plugin runtime must be built. The product should add this only when a user problem and a safe contract are demonstrated.

### 5.4 Other Neursive products

An intelligence product may consume Skills, reference resources, connector-backed context and workflow templates. It should not be forced to adopt Haiky's operational authority model or Caime's memory model.

Every product advertises the extension points it actually supports. The absence of a host extension point is a valid compatibility result, not a reason to invent a universal lowest-common-denominator runtime.

### 5.5 Existing products are migration inputs, not design limits

The current implementations must be evaluated against the clean-sheet model; they do not define it.

- Caime's existing Connectors, organization Apps and Connect Kits are candidates for reclassification into Plugin contributions and host extension points. They may be retained, combined, split or replaced after semantic and security review. Their existing names and boundaries are not automatically the target architecture.
- Haiky's proposed connector and operation architecture is a candidate host design, not an approved runtime. Re-derive its Plugin admission and execution boundary against this package model and the accepted security requirements before implementing it.
- Recurrsive's former Plugin/marketplace concept was removed from the current product. Do not resurrect it merely to match a suite-wide naming decision. A bounded Analyzer Pack or evidence-source extension must solve a demonstrated user problem and preserve deterministic evidence.
- A future migration must be contribution-by-contribution and preserve user consent, provider grants, host-owned records, version history and in-flight operations. No bulk renaming or account migration follows from the package model.

The architecture decision comes first. Existing implementations can then be mapped as reuse candidates, compatibility adapters or migration work.

## 6. Installation and authority lifecycle

These stages must be distinct and visible where they matter:

1. **Discover:** view publisher, purpose, compatibility, components, trust status, data flows and requirements.
2. **Review:** inspect contribution changes, requested access, external destinations, execution model and known limitations.
3. **Install:** register the package and its selected contributions in one host. Installation only makes declared contributions available.
4. **Configure:** provide non-secret settings, resource bindings and user choices.
5. **Connect:** establish a Provider Connection where required.
6. **Authorize:** obtain a Grant from the correct person or organization for explicit scopes and purposes.
7. **Enable:** let the host's policy decide which capabilities are available to which actors and contexts.
8. **Invoke:** mediate every invocation through host authentication, policy, resource scope and operation controls.
9. **Update:** present changes in publisher, artifact, components, compatibility, data handling and requested permissions. New or broader access requires renewed authorization where applicable.
10. **Disable or remove:** stop new invocations, revoke plugin-specific credentials/grants where appropriate, handle in-flight operations, and preserve historical records and evidence according to host retention policy.

### User-facing experience

The host may present one **Plugins** area for discovery and management, but the directory should be organized primarily around user jobs and outcomes—not a wall of technical component types.

A Plugin detail view should make these questions easy to answer before installation:
- What useful result does it add, and which host products/surfaces support it?
- Who publishes and supports it? What is verified, and what is not?
- Which components are included (Skills, integrations, workflows, experiences or host-specific extensions)?
- Which external systems, data categories, destinations and processing locations are involved?
- Which permissions or provider scopes are requested, and why?
- Which parts are local, remote or executed by the host? What can change data or trigger an external effect?
- What does it cost, what is retained, and how can it be disabled or removed?

After installation, show separate states for **Installed**, **Configured**, **Connected**, **Authorized** and **Available**. Do not collapse them into one green "Active" state. Explain what remains to be done. Where a package needs more than one account, the user should connect only the accounts they choose.

The installed view should show current version, host, publisher, connections used, capabilities enabled, access granted, recent activity and update differences. Removing a Plugin should explain which connections/grants will be revoked and what historical records remain.

Each product can express this journey in its own language and visual system. The shared contract is about accurate information and lifecycle semantics, not an identical navigation layout.

Installing a Plugin MUST NOT automatically:
- grant access to an account or workspace;
- approve external writes;
- grant the package an unrestricted user or organization identity;
- expose all host data;
- turn a skill's instructions into policy;
- bypass host permissions, age/privacy rules or provider restrictions.

Authority is checked by the host at use time. A registry, publisher, model, skill or connector declaration cannot grant itself authority.

## 7. Trust and security model

A Plugin ecosystem creates a supply-chain and execution boundary. The trust model must distinguish:

1. **Publisher identity:** who claims to publish the package, and what has been verified about that identity.
2. **Artifact integrity:** whether the exact bytes are the reviewed/published version.
3. **Build provenance:** how executable artifacts were produced, where available.
4. **Contribution trust:** what each component can read, change, execute, transmit or render.
5. **Host authorization:** what the current user, tenant, policy and provider Grant allow.
6. **Invocation authority:** whether this specific operation is permitted now.

A single "Verified" badge must never imply all six. MCP's own guidance treats tool behavior annotations as untrusted unless the host trusts the server, and calls out arbitrary code execution, consent and privacy requirements. Use those standards as a baseline, not as a substitute for product-specific enforcement.

### Required controls

- Immutable package versions and content digests; signatures and publisher provenance for distributable artifacts.
- Explicit host compatibility and supported contribution types.
- Per-contribution data and permission declarations, with a human-readable explanation.
- Least-privilege provider scopes and resource-level limits where providers support them.
- Host-side enforcement on every read and effect; manifests and model tool annotations are not enforcement.
- No provider secrets in prompts, skill files, package manifests, normal logs or model context.
- Sandboxed execution for executable contributions, with controlled network egress, scoped secrets, resource limits and revocation. If the host cannot enforce the boundary, it must not run that contribution.
- Clear disclosure of remote processing, data retention, sub-processors and destinations.
- Adversarial tests for prompt injection, malicious package updates, dependency substitution, cross-tenant access, confused-deputy behavior, SSRF, exfiltration and replay.
- Security advisories, emergency disable/revocation and a way to inspect affected installations.

Declarative content is lower risk than executable code, but it is not risk-free: a Skill can contain malicious instructions, misleading reference material or prompt injection. Treat it as untrusted guidance. It cannot override system policy or confer permission.

MCP can be used for supported communication between hosts and servers, including resources, prompts and tools. It is not a Plugin package format, a publisher registry or a substitute for host authorization and effect verification. MCP tool annotations are behavioral hints, not security enforcement. ESIC, if accepted, should describe Haiky's external-operation semantics rather than duplicate generic transport functionality already provided by an adopted protocol.

## 8. Lifecycle, compatibility and historical integrity

Each host defines its own lifecycle semantics for its contributions, but the shared package contract should require:
- explicit supported host and extension-point versions;
- deterministic dependency and compatibility resolution;
- reviewable update diffs;
- no silent widening of permissions;
- rollback or a documented forward-recovery plan;
- clear handling of in-flight workflow/process instances;
- preservation of prior versions and provenance for historical records;
- uninstallation that does not rewrite old messages, reports, decisions or receipts.

A host may pin a workflow instance or record to the Plugin/contribution version that created it. Removing the package must not erase the evidence needed to understand what happened.

## 9. What should be shared—and what must not be

| Share across compatible hosts | Keep product-owned |
|---|---|
| Package identity and version format | Product identity, users, organizations and tenant model |
| Contribution type identifiers and schemas | Host-specific extension-point implementations |
| Compatibility declarations | Runtime and deployment topology |
| Publisher identity and artifact provenance | Authentication session and authorization decisions |
| Permission/data requirement declarations | Provider connections and grants |
| Discovery metadata and release records | Execution, operations, approvals and recovery |
| Lifecycle expectations and security advisories | Product UX, memory, domain records and retention rules |

This is the core architectural decision: **one package/distribution language, multiple autonomous host authorities**.

## 10. Standards and protocol positioning

Do not invent a proprietary transport or duplicate an existing distribution ecosystem just because a Plugin package needs to communicate.

### Model Context Protocol

The current MCP specification (2026-07-28) is a stateless, per-request-negotiated protocol for hosts, clients and servers. It defines Resources, Prompts and Tools, plus optional, independently supported extensions. Use it where it fits; do not assume every host supports every optional extension. See the [current specification](https://modelcontextprotocol.io/specification/2026-07-28).

Relevant building blocks include:
- **Resources, Prompts and Tools:** standard ways to expose context, reusable prompt templates and invocable functions.
- **Skills over MCP:** a finalized optional extension for discovering and reading Agent Skills (`SKILL.md` plus supporting resources) through MCP. Its host/client support is still being implemented. It includes file manifests, digests, origin preservation and renewed approval when a manifest changes. Prefer this or the Agent Skills format over inventing a parallel Skill wire format where compatible.
- **MCP Apps:** an optional UI extension for interactive forms, dashboards and other components rendered in a host-controlled sandbox. Use it where supported instead of designing another generic remote-UI protocol.
- **Tasks:** an optional extension for long-running server-side work. Do not confuse a transport-level task handle with a product's durable business process or workflow definition.
- **MCP Registry:** use its server metadata and package references for MCP server discovery, or a compatible private registry. Do not reproduce that directory as a separate server catalog.

MCP is not a complete Plugin composition manifest, a universal business workflow model, a product identity/permission system, or a substitute for provider-side authorization, operation intent, effect verification and recovery. The protocol itself cannot enforce all of its security principles; hosts must implement consent, authorization and safety controls. Tool behavior annotations are untrusted unless they come from a trusted server.

### Other protocols and contracts

- Use ordinary provider APIs, webhooks and established protocols where they are a better fit.
- Keep provider-specific connector behavior behind a stable host contract.
- Keep operation intent, approval binding, idempotency, effect verification, evidence and recovery as explicit domain semantics. A transport tool call alone does not provide those guarantees.
- Reconcile ESIC with MCP and provider-native semantics before approving any shared integration contract. Prefer MCP for general tool/context transport where adequate; keep ESIC only for the external-operation semantics MCP does not define or where a documented Haiky requirement justifies additional semantics.

The Plugin package should reference established protocols and implementations, not re-specify them.

## 11. Naming recommendation

| Name | Use |
|---|---|
| **Plugins** | User-facing area for discovering, installing and managing packages, where the host supports them. |
| **Plugin** | One versioned installable distribution package. |
| **Contribution** | A typed component included in a Plugin. |
| **Skill** | Reusable task instructions and supporting resources. |
| **Integration** | User-facing connection to an external service. |
| **Connector** | Technical adapter implementation for a provider/protocol. |
| **Provider Connection** | A configured link to a provider account or endpoint. |
| **Grant** | Explicit authorization and scope. |
| **Capability** | A declared host/provider ability with a contract. |
| **Tool** | An invocation interface for a capability. |
| **Operation** | A particular requested/attempted unit of work, where the host's domain uses that concept. |
| **Workflow** | A reusable coordination definition; the running process remains host-owned. |

Use **Neursive Plugins** for the shared ecosystem and, if justified, its Directory/aggregator brand if the owner chooses to establish it. Caime and other independent products may be compatible hosts without becoming Neursive products. Do not call the directory a runtime or imply every listed Plugin works in every host.

## 12. Adoption sequence and gates

1. **Design gate:** owners/Masters approve the package-versus-runtime distinction, contribution vocabulary, trust model and host independence.
2. **Compatibility gate:** choose one real package job that has value in at least two compatible hosts. Test that its user value is genuinely shared and not merely similar branding.
3. **Contract gate:** define the smallest package manifest, contribution schemas, compatibility rules and signing/provenance requirements required by that job.
4. **Host gate:** implement one host extension point end to end, including onboarding, authorization, failures, updates and uninstall.
5. **Cross-host gate:** demonstrate the same package can be discovered and installed in a second host without shared identity, data or runtime assumptions.
6. **Registry gate:** only then build the common directory/registry and publisher workflows.
7. **Ecosystem gate:** third-party executable publishing remains blocked until security, review, abuse response and revocation are independently tested.

Do not build a large manifest, SDK, independent MCP-server registry, marketplace, plugin runtime, billing system or developer portal ahead of these gates.

## 13. Rejected alternatives

- **Everything is a Plugin:** rejected because a connection, grant, capability, tool and operation have different meanings and authority.
- **A universal plugin runtime:** rejected because hosts have different data, security, process and execution semantics.
- **One plugin marketplace per product:** rejected as the long-term target if packages and publishers are genuinely reusable across hosts; initially separate product catalogs may remain while the shared contract is validated.
- **Neursive as a mandatory control plane:** rejected because products must remain independently operable and usable.
- **No shared packaging at all:** rejected as the preferred target because it duplicates publishing, versioning, discovery and trust metadata when the same package can serve several hosts.
- **Arbitrary executable plugins from day one:** rejected due to supply-chain, sandbox, credential and data-exfiltration risks.

## 14. Evidence limits and acceptance criteria

This is a first-principles architecture recommendation informed by current public product documentation and protocol/security references. It is not evidence of user demand, market fit, implementation feasibility in a particular stack, production security or commercial viability.

Accept this model only when:
- a plugin can be installed without granting unintended permissions;
- a skill-only package works without any connector/runtime;
- an integration package can be connected and authorized independently of installation;
- the host refuses undeclared or unauthorized operations;
- a package update that adds a sensitive permission requires a fresh decision;
- a revoked connection prevents future use and handles existing work honestly;
- an unknown external result is not labeled successful or blindly retried;
- removal preserves historical records and evidence;
- the same package can support different hosts without requiring shared identity, database or runtime;
- unsupported contribution types fail clearly rather than silently degrading;
- package integrity, publisher trust and execution permissions are independently testable.

No package format, registry, shared runtime, Plugin marketplace, product rename or code migration is authorized by this document alone.


## 15. Reference standards and current ecosystem sources

These references informed the proposal; they are not blanket endorsements or requirements to adopt every feature.

- [OpenAI — Plugin architecture](https://developers.openai.com/plugins/concepts/plugins): installable packages can combine Skills, MCP servers and optional UI; host capabilities can remain surface-specific.
- [OpenAI — Plugins in ChatGPT](https://help.openai.com/en/articles/20001256-plugins-in-chatgpt): installation, connected apps, workspace configuration and provider permissions remain distinct.
- [Anthropic — Use plugins in Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude): packages can bundle Skills, Connectors and sub-agents; support varies across host surfaces.
- [MCP — Specification 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28): stateless protocol, Resources, Prompts, Tools and optional extensions.
- [MCP — Skills extension](https://modelcontextprotocol.io/extensions/skills/overview): Skill discovery, resource manifests, digest checks, origin preservation and user approval requirements; host support is still being implemented.
- [MCP — Apps extension](https://modelcontextprotocol.io/extensions/apps/overview): host-sandboxed interactive UI contributions.
- [MCP — Registry](https://modelcontextprotocol.io/registry/about): preview metadata registry for public MCP servers, distinct from artifact/package registries and downstream marketplaces.
- [MCP — Security Best Practices](https://modelcontextprotocol.io/docs/2026-07-28/tutorials/security/security_best_practices): confused-deputy, token passthrough, SSRF, scope minimization and related implementation risks.
- [Google Workspace — Scopes](https://developers.google.com/workspace/add-ons/concepts/workspace-scopes): provider authorization should request the narrowest scopes required.
- [Visual Studio Code — Extension runtime security](https://code.visualstudio.com/docs/configure/extensions/extension-runtime-security): executable extensions can inherit host permissions, so publisher trust and actual runtime isolation matter.

Versions and host support must be rechecked before implementation because protocols, registries and SDKs evolve independently.
