# Neursive — Plugin and extensibility architecture

**Status:** first-principles proposal for owner and designated-Master review  
**Date:** 18 December 2026  
**Scope:** shared packaging, discovery and trust conventions across independently governed host products  
**Decision state:** recommendation only; no package schema, runtime or registry is approved or implemented

## 1. Executive decision

Adopt **Plugin** as the user-facing concept for an installable bundle of related capabilities in products that support extensions.

**Do not create a Neursive-specific Plugin package standard, shared registry, directory or marketplace now.** There is already a published, vendor-neutral **Agent Plugins 1.0.0** standard for the portable agent-oriented parts: Agent Skills and MCP server configuration. Neursive should adopt that standard where those components fit, instead of designing a competing manifest and folder layout.

The target has three levels:

1. **Portable agent package:** use Agent Plugins 1.0.0 (`plugin.json`, `skills/`, `mcp.json`) for compatible Skills and MCP server configuration.
2. **Product-native extensions:** use a host's own extension points for capabilities not covered by the portable standard. Keep them explicitly host-specific and namespaced; do not pretend they are portable.
3. **Discovery and distribution:** each host may use its existing or product-local catalog. A future Neursive directory may index compatible packages and host-native extensions only after a real cross-product publishing/discovery need is demonstrated.

A Plugin is a **distribution bundle**, not:
- a connector or provider account;
- a permission or authorization grant;
- a capability or callable tool;
- an operation or running workflow;
- an execution runtime, identity system or shared database.

Installing a Plugin does not connect an account, grant access, approve an effect or make every component available on every host.

Each host retains authority over identity, data, installation policy, user consent, authorization, execution, user experience, lifecycle and removal. Caime may be a compatible host without becoming a Neursive product.

This recommendation deliberately separates what is established by an external standard from what remains an unproven Neursive product/platform opportunity.

## 2. First-principles user need

The user's job is to add a useful capability without repeatedly configuring every underlying piece. A Plugin can bundle the parts that belong together and let a compatible host present one understandable setup journey.

That does not require one universal experience or one universal package type across unrelated products. The host-specific journey should answer:

1. What job does this bundle help complete?
2. Which product surfaces and component types support it?
3. Who publishes it, and what has actually been verified?
4. What data, external services and permissions does it need?
5. What happens when it runs, fails, updates or is removed?

A simple package may contain only a Skill. Another may include a Skill and an MCP server. A product-native extension may require a host-specific package or adapter. Do not add empty abstractions just to make every Plugin look structurally identical.

## 3. The architecture: standard package plus host extension points

### 3.1 Portable Agent Plugins

Use the published [Agent Plugins Specification 1.0.0](https://agent-plugins.org/) for packages whose portable purpose is to bundle agent-oriented components.

Its portable core is intentionally small:
- a root `plugin.json` manifest identifies the package;
- `skills/` contains Agent Skills in the existing `SKILL.md` format;
- `mcp.json` describes MCP server connections;
- namespaced extension directories allow clients to add their own components without redefining the portable core.

The standard does **not** define a universal business workflow engine, connector execution model, product extension API, permission system, runtime, marketplace or registry. It standardizes packaging/discovery for its declared components. A compatible client may support only the components it can safely load.

Neursive should not fork or extend the core manifest with generic `contributions[]`, capability schemas or workflow semantics. Use the standard's extension mechanism only for genuinely host-specific material, with a reverse-domain namespace and an independently versioned host contract.

### 3.2 Product-native extensions

Some useful product capabilities are not Agent Plugins components. Examples may include:
- a provider connector implementation admitted into Haiky's controlled integration runtime;
- a Caime-native conversation card, organization app or UI feature;
- a Recurrsive analyzer/rule pack or evidence-source adapter.

These remain host-specific unless a real, independently adopted standard covers them. A product may package them alongside a portable Skill/MCP server in a Plugin, but the product-native parts must not be treated as portable merely because they share a directory.

### 3.3 Do not flatten important distinctions

Keep these meanings distinct where the relevant product actually needs them:

- **Provider:** external system or service.
- **Connector:** implementation that communicates with a provider or protocol.
- **Provider Connection:** configured link to an account, endpoint or installation.
- **Grant:** bounded authorization and scope.
- **Capability:** declared ability exposed by a host or integration.
- **Tool:** invocation interface, including an MCP Tool, through which a capability can be called.
- **Operation:** a particular requested or attempted execution, with authority, parameters, attempts, result and evidence.
- **Workflow definition:** reusable coordination instructions or a product-native template; a running process remains host-owned.
- **Skill:** task instructions and supporting resources. A Skill is guidance, not policy or authority.

These are semantic distinctions, not a mandate to create one service, database table, repository or API for each.

### 3.4 Package compatibility is not execution compatibility

A package may be discoverable by multiple clients while some of its contents remain unsupported on a particular surface. Compatibility must be reported at the component/surface level. A host must not silently claim full support because it can parse the root manifest.

For example, Agent Plugins 1.0.0 clients can load portable Skills and MCP configuration, while host-specific components live in namespaced directories and are ignored by clients that do not implement those extensions.

## 4. Neursive ecosystem and discovery decision

**Do not establish Neursive Plugins as a separate product or shared marketplace yet.**

Agent Plugins 1.0.0 is a package standard, not a registry. The MCP Registry is a separate metadata catalog for MCP servers, not a general Plugin marketplace. Existing host marketplaces, Git repositories and package registries already provide viable discovery/distribution sources for early validation.

The eventual options are:

1. Product-local catalogs with the host's own installation and lifecycle.
2. A curated Neursive index that links to packages in existing registries and shows which hosts/components support them.
3. A full directory/marketplace with publisher onboarding, reviews, trust signals, release management and policy integrations.

**Start with option 1. Consider option 2 only after at least two products have real, compatible packages and a shared audience benefits from one index. Option 3 requires demonstrated publisher and customer demand.**

If a Neursive index is eventually built, it should aggregate metadata and compatibility information. It must not host or execute arbitrary code, hold provider credentials, make host authorization decisions, or become the source of truth for installed state. It should reuse the Agent Plugins format and MCP Registry metadata rather than invent competing server catalogs.

## 5. Product hosts and responsibility

The following are clean-sheet target hypotheses. They are not commitments that every product must become a generic Plugin host.

### 5.1 Caime

Caime could expose job-oriented Plugins that combine portable Skills/MCP servers with Caime-native experiences where justified. Its product remains responsible for its own people, relationships, conversations, context, identity, sharing and permissions.

Potential host-specific extension points should be evaluated for real user jobs, not created simply to make Caime conform to a suite schema. A provider connection must remain distinct from a person-to-person relationship. Installing a Plugin must never reveal private relationship labels or grant access to conversation data.

### 5.2 Haiky

Haiky could use Agent Plugins to expose its agent-facing capabilities through portable Skills and MCP server configurations. That is distinct from Haiky's internal provider connector system and external-operation lifecycle.

Provider connector implementations may require a Haiky-native, trusted connector contract with provider authentication, grants, execution isolation, egress controls, operation intent, idempotency, receipts, read-back, reconciliation and recovery. They are not automatically Agent Plugins components and must not be loaded as arbitrary third-party code.

A future Haiky connector package/extension format is a separate decision. It must follow Haiky's accepted security model; the existing Haiky specification and open security gates do not authorize arbitrary extension execution.

### 5.3 Recurrsive

Recurrsive can consume portable Skills and MCP servers as an agent-facing product capability where that improves use of the product. That does not mean its analysis engine should load arbitrary Plugins.

A future analyzer/rule pack or evidence-source extension would need a separate, narrow host contract that preserves deterministic inputs/outputs, pinned versions, provenance and reproducibility. Do not force such a domain extension into Agent Plugins 1.0.0 or add it before a real user need is demonstrated.

### 5.4 Other Neursive products

Other products may adopt portable Agent Plugins for Skills and MCP servers when they support those components. Product-native capabilities remain local. A product is not required to implement an extension runtime merely because it belongs to the portfolio.

### 5.5 Existing products are migration evidence, not architectural limits

The target design must be chosen independently of current code. After deciding it, map each existing implementation as:
- reusable as-is;
- reusable behind an adapter;
- needing redesign or replacement;
- intentionally not carried forward.

Caime's current Connectors, organization Apps and Connect Kits are not automatically the target taxonomy. Haiky's proposed connector/operation architecture is not an approved runtime. Recurrsive's historical Plugin/marketplace proposal is not a reason to revive a generic plugin engine.

No bulk migration or renaming follows from this architecture. Any migration must preserve user consent, grants, host-owned records, version history, in-flight operations and historical evidence.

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

After installation, show separate states for **Installed**, **Configured**, **Connected**, **Authorized**, **Enabled** and **Available**. Not every component requires every stage: show **Not required**, **Needs attention** or **Blocked** explicitly where applicable. Do not collapse these states into one green "Active" label. Explain what remains to be done. Where a package needs more than one account, the user should connect only the accounts they choose.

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

This is the core architectural decision: **one portable package standard for compatible agent components, multiple autonomous host authorities, and product-native extension points only where each host needs them**.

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

| Term | Meaning |
|---|---|
| **Plugins** | User-facing area for discovering and managing installable bundles, only where a host supports them. |
| **Plugin** | One installable bundle. Use Agent Plugins 1.0.0 for its portable agent-oriented core where applicable. |
| **Skill** | Agent Skills instructions and supporting resources. |
| **MCP server** | Server exposing MCP Resources, Prompts and/or Tools. |
| **Connector** | Provider/protocol integration implementation inside a host's integration boundary. |
| **Provider Connection** | Configured link to a provider account or endpoint. |
| **Grant** | Explicit, bounded authorization. |
| **Capability** | Declared ability with a host/provider contract. |
| **Tool** | Interface for invoking a capability. |
| **Operation** | One requested/attempted execution where the product uses that lifecycle. |
| **Product extension** | A host-native addition outside the portable Agent Plugins core. |

Do not use Plugin as a synonym for Connector, Connection, Grant, Capability, Tool, Operation or Workflow.

Do not brand a Neursive-wide directory as **Neursive Plugins** yet. The name can be used for a future curated index if the ecosystem evidence justifies one. Caime and other independent products may support Agent Plugins without becoming Neursive products.

## 12. Adoption sequence and gates

1. **Standards gate:** use Agent Plugins 1.0.0 unchanged for compatible Skill/MCP bundles. Verify the current normative schema, conformance requirements and supported components before implementation.
2. **Host capability gate:** for each product, identify which portable components it can securely load and which product-native extension points are genuinely needed.
3. **Real-package gate:** build or adopt one useful package for one host, testing discovery, install, setup, authorization, use, update, disable and removal end to end.
4. **Cross-host gate:** test the same package in a second compatible host. Record which components work, which are host-specific, and whether users benefit from the shared package.
5. **Profile gate:** only if repeated host-specific needs cannot be handled by the standard's namespaced extensions, consider a documented Neursive compatibility profile. Do not fork the portable core.
6. **Directory gate:** only after two or more hosts have real compatible packages and a shared audience needs cross-product discovery, build a small index over existing package sources.
7. **Executable-extension gate:** arbitrary third-party execution remains blocked until publisher trust, artifact provenance, isolation, credentials, egress, resource limits, revocation and incident response are independently tested.

Do not build a Neursive package schema, registry, marketplace, runtime, SDK, billing system or developer portal ahead of those gates.

## 13. Rejected alternatives

- **A new Neursive package standard for Skills and MCP servers:** rejected because Agent Plugins 1.0.0 already defines a vendor-neutral portable package for those components.
- **A universal package that standardizes every product contribution:** rejected because provider connectors, workflows, analyzer packs and UI components have different contracts, authority and execution semantics.
- **A shared Neursive Plugin runtime:** rejected because products have different security, data, process and lifecycle boundaries.
- **A Neursive marketplace now:** deferred because no demonstrated cross-product package catalog, publisher ecosystem or shared audience has established the need.
- **No Plugin bundles anywhere:** rejected because a user-facing bundle can reduce repeated setup and improve distribution on compatible hosts.
- **Arbitrary executable plugins from day one:** rejected due to supply-chain, sandbox, credential and data-exfiltration risks.

## 14. Evidence limits and acceptance criteria

This recommendation is grounded in current public standards and product documentation, but it is not evidence of Neursive user demand, product-market fit, implementation feasibility across all hosts, production security or commercial viability.

Before a host claims support:
- it can validate Agent Plugins 1.0.0 manifests and safely discover the portable components it claims to support;
- unsupported or host-specific components are reported rather than silently treated as active;
- installation does not grant provider access or approve external effects;
- Skill instructions cannot override host policy;
- MCP calls are mediated by host authentication, authorization, user consent and operation controls;
- permission increases on updates trigger an explicit new decision;
- revocation prevents future access and handles in-flight work honestly;
- removal preserves historical records and evidence;
- host-specific extensions are versioned and enforced by the host;
- compatibility claims are tested independently for each supported product/surface.

A Neursive directory is justified only when a real cross-product discovery problem exists and at least two hosts have compatible packages that a shared audience wants to find together.

No Neursive-specific package format, registry, shared runtime, marketplace, product rename or code migration is authorized by this document alone.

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


- [Agent Plugins Specification 1.0.0](https://agent-plugins.org/): published vendor-neutral package format for Agent Skills and MCP server configuration.
- [OpenAI — Plugin architecture](https://developers.openai.com/plugins/concepts/plugins): ChatGPT/Codex package composition and surface-specific component support.
- [OpenAI — Package your plugin](https://developers.openai.com/plugins/build/plugins): portable manifest, fixed component paths and namespaced OpenAI extensions.
- [Anthropic — Claude Code Plugin overview](https://code.claude.com/docs/en/plugins/overview): Claude's own plugin directory format, component model and marketplace distinction.
- [Anthropic — Use plugins in Claude](https://support.claude.com/en/articles/13837440-use-plugins-in-claude): Plugins across Claude surfaces and differing component availability.
- [GitHub — Agent Plugins 1.0 support](https://blog.github.com/changelog/2026-08-12-agent-plugins-1-0-in-vs-code-copilot-cli-and-the-copilot-app/): cross-client adoption by VS Code and Copilot clients.

Versions and host support must be rechecked before implementation because protocols, registries and SDKs evolve independently.
