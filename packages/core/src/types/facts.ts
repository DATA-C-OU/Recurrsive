/**
 * @module @recurrsive/core/types/facts
 *
 * The fact contract: everything the extraction stage knows about a project,
 * in typed form. Analyzers read facts, never untyped entity properties, so a
 * rule can only depend on information an extractor actually produces.
 *
 * Every fact carries a source location so findings can cite exact evidence.
 *
 * @packageDocumentation
 */

/** Where a fact was observed. Lines and columns are 1-based. */
export interface FactLocation {
  /** Repository-relative POSIX path. */
  file: string;
  line: number;
  column: number;
  endLine?: number;
}

/** What a file is for. Rules use this to ignore tests, fixtures and generated code. */
export type FileRole =
  | 'source'
  /** Developer/ops scripts (scripts/, tools/, bin/) — not shipped product code. */
  | 'script'
  | 'test'
  /** Example and demo code (examples/, samples/, demos/): documentation by example, not product code. */
  | 'example'
  | 'fixture'
  | 'generated'
  | 'vendored'
  | 'config'
  | 'docs'
  | 'build'
  | 'migration'
  | 'asset';

export type Language =
  | 'typescript'
  | 'javascript'
  | 'python'
  | 'go'
  | 'sql'
  | 'markdown'
  | 'json'
  | 'yaml'
  | 'toml'
  | 'dockerfile'
  | 'shell'
  | 'other';

export interface FileFact {
  path: string;
  language: Language;
  role: FileRole;
  bytes: number;
  lines: number;
  /** SHA-256 of the content (hex), for incremental analysis. */
  hash: string;
  /** Workspace package (manifest directory) the file belongs to, if any. */
  packageDir?: string;
}

export type SymbolKind = 'function' | 'method' | 'class' | 'interface' | 'type';

export interface SymbolFact {
  id: string;
  kind: SymbolKind;
  name: string;
  /** `path#Class.method` style name, unique within the project. */
  qualifiedName: string;
  loc: FactLocation;
  exported: boolean;
  async: boolean;
  /** Source lines spanned. */
  lineCount: number;
  /** Cognitive complexity (Campbell, SonarSource 2017): breaks in the flow weighted by nesting; 0 for classes and types. */
  complexity: number;
  parameterCount: number;
}

export type ImportKind = 'relative' | 'package' | 'builtin' | 'workspace';

export interface ImportFact {
  file: string;
  specifier: string;
  kind: ImportKind;
  /** npm/PyPI package name for `package`/`workspace` imports (e.g. `@scope/pkg`). */
  packageName?: string;
  /** Repository-relative target file for relative imports when it exists. */
  resolved?: string;
  typeOnly: boolean;
  dynamic: boolean;
  loc: FactLocation;
}

export type HttpFramework = 'fastify' | 'express' | 'hono' | 'koa' | 'nextjs' | 'nestjs' | 'flask' | 'fastapi' | 'django' | 'unknown';

export interface EndpointFact {
  id: string;
  method: string;
  path: string;
  framework: HttpFramework;
  loc: FactLocation;
  /** Name of the enclosing or referenced handler symbol, if known. */
  handler?: string;
  /** A request-schema or validator was attached to the route definition. */
  hasValidation: boolean;
  /** The handler consumes a request body (unknown when the handler is defined elsewhere). */
  readsBody: Presence;
}

/** Whether a protective setting is present at a call site or on its client. */
export type Presence = 'present' | 'absent' | 'unknown';

export interface OutboundCallFact {
  id: string;
  api: 'fetch' | 'axios' | 'got' | 'http' | 'requests' | 'httpx';
  /** URL or host literal when statically known. */
  target?: string;
  timeout: Presence;
  /** The call is inside a try block or has a .catch handler. */
  handled: boolean;
  loc: FactLocation;
  enclosingSymbol?: string;
}

export type LlmProvider =
  | 'openai'
  | 'anthropic'
  | 'google'
  | 'mistral'
  | 'cohere'
  | 'bedrock'
  | 'azure_openai'
  | 'groq'
  | 'ollama'
  | 'vercel_ai'
  | 'langchain'
  | 'llamaindex';

export interface LlmClientFact {
  id: string;
  provider: LlmProvider;
  /** Variable the client is bound to (e.g. `anthropic`), used to link calls. */
  binding?: string;
  timeout: Presence;
  maxRetries?: number;
  loc: FactLocation;
}

export interface LlmCallFact {
  id: string;
  provider: LlmProvider;
  /** API invoked, e.g. `messages.create`, `chat.completions.create`, `generateText`. */
  api: string;
  /** Model literal when statically known. */
  model?: string;
  /** The model argument is computed at runtime (variable, config, env). */
  modelDynamic: boolean;
  /** Output token cap: a literal, `dynamic`, or absent. */
  maxTokens: number | 'dynamic' | 'absent';
  temperature?: number;
  stream: boolean;
  usesTools: boolean;
  /** Timeout on the request or on the client it uses. */
  timeout: Presence;
  /** Inside try/catch or chained .catch(). */
  handled: boolean;
  /** Response text is parsed as JSON in the same function without schema validation. */
  unvalidatedJsonParse: boolean;
  /** Response is validated with a schema (zod, valibot, ajv, pydantic, …). */
  schemaValidated: boolean;
  /** The enclosing function reads the response's token `usage` (cost tracking). */
  readsUsage: boolean;
  loc: FactLocation;
  enclosingSymbol?: string;
}

export interface EnvVarFact {
  name: string;
  hasDefault: boolean;
  loc: FactLocation;
}

export type SecretKind =
  | 'aws_access_key'
  | 'openai_key'
  | 'anthropic_key'
  | 'github_token'
  | 'stripe_secret_key'
  | 'slack_token'
  | 'google_api_key'
  | 'private_key'
  | 'jwt'
  | 'password_assignment';

export interface SecretFact {
  kind: SecretKind;
  /** Redacted preview: first 4 characters and length only. */
  preview: string;
  loc: FactLocation;
}

export type DangerousKind =
  | 'eval'
  | 'new_function'
  | 'child_process_exec'
  | 'sql_interpolation'
  | 'inner_html'
  | 'dangerously_set_inner_html'
  | 'insecure_random_token'
  | 'tls_verification_disabled';

export interface DangerousCallFact {
  kind: DangerousKind;
  /** The risky argument is built from non-literal input. */
  dynamic: boolean;
  /**
   * An interpolated value is visibly derived from request/user input
   * (`req.*`, `body`, `params`, `query`, `input`, …). Interpolated code
   * constants and SQL-fragment builders are not.
   */
  inputDerived: boolean;
  snippet: string;
  loc: FactLocation;
}

export type ErrorHandlingKind = 'empty_catch' | 'catch_ignores_error';

export interface ErrorHandlingFact {
  kind: ErrorHandlingKind;
  loc: FactLocation;
  enclosingSymbol?: string;
}

export interface PerformanceFact {
  kind: 'await_in_loop' | 'sync_io_in_async';
  /** For sync I/O: the API called, e.g. `readFileSync`. */
  detail: string;
  loc: FactLocation;
  enclosingSymbol?: string;
}

export interface AccessibilityFact {
  kind: 'img_without_alt' | 'click_on_non_interactive' | 'anchor_without_href';
  element: string;
  loc: FactLocation;
}

export type Ecosystem = 'npm' | 'pypi' | 'go';

export interface PackageFact {
  /** Manifest path, e.g. `packages/core/package.json`. */
  manifest: string;
  /** Directory of the manifest ('' for the repository root). */
  dir: string;
  ecosystem: Ecosystem;
  name?: string;
  version?: string;
  private: boolean;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  /** The manifest line that declares each dependency (of any of the three kinds), where it could be found. */
  dependencyLines?: Record<string, number>;
  scripts: Record<string, string>;
  /** Lockfile governing this package (own dir or an ancestor workspace root). */
  lockfile?: string;
  /** Declared dependencies that another declared dependency needs as a peer, per its lockfile entry (`d3-dsv` → [`langchain`]). */
  requiredAsPeerBy?: Record<string, string[]>;
  /** This manifest declares workspaces (npm/yarn/pnpm). */
  isWorkspaceRoot: boolean;
}

export type DocKind =
  | 'readme'
  | 'license'
  | 'security'
  | 'contributing'
  | 'changelog'
  | 'code_of_conduct'
  | 'adr'
  | 'codeowners'
  | 'env_example'
  | 'architecture';

export interface DocFact {
  kind: DocKind;
  path: string;
  /** For `env_example`: the variable names it documents. */
  keys?: string[];
}

/** An API description checked into the repository (OpenAPI/Swagger). */
export interface ApiSpecFact {
  path: string;
  /** Operations as `METHOD /path` with `{param}` placeholders. */
  operations: Array<{ method: string; path: string }>;
}

export interface CiFact {
  path: string;
  provider: 'github_actions' | 'gitlab_ci' | 'circleci' | 'azure_pipelines' | 'bitbucket' | 'jenkins';
  jobs: string[];
  runsTests: boolean;
  runsLint: boolean;
  runsTypecheck: boolean;
  /** Third-party actions referenced by tag/branch instead of a commit SHA. */
  unpinnedActions: Array<{ ref: string; line: number }>;
}

export interface ContainerFact {
  path: string;
  baseImages: Array<{ image: string; pinned: 'digest' | 'tag' | 'latest'; line: number }>;
  /** Final stage switches to a non-root USER. */
  nonRootUser: boolean;
  healthcheck: boolean;
}

export interface MigrationFact {
  path: string;
  /** Destructive statements (DROP TABLE/COLUMN, TRUNCATE) with their line. */
  destructive: Array<{ statement: string; line: number }>;
}

export interface ProjectStats {
  files: number;
  sourceFiles: number;
  testFiles: number;
  sourceLines: number;
  /** Files that could not be parsed, with the reason. Never silently dropped. */
  parseErrors: Array<{ file: string; error: string }>;
  durationMs: number;
}

/**
 * A finding the team accepted on purpose, written in the repository: an
 * inline `recurrsive-ignore <rule-id> -- <reason>` comment (it covers its own
 * line when code precedes it, else the next line of code) or a line of
 * `.recurrsiveignore` (`<rule-id> <path pattern> -- <reason>`, patterns in
 * gitignore syntax). A reason is required.
 */
export interface SuppressionFact {
  /** Rule IDs it covers; `*` covers every rule. */
  rules: string[];
  reason: string;
  /** Where it is written. */
  loc: FactLocation;
  scope: { kind: 'line'; file: string; line: number } | { kind: 'path'; pattern: string };
}

/** A suppression that cannot apply, and why (shown so it is fixed, never silently ignored). */
export interface InvalidSuppressionFact {
  loc: FactLocation;
  text: string;
  problem: string;
}

/** All facts extracted from one project snapshot. */
export interface ProjectFacts {
  root: string;
  name: string;
  /** Git HEAD commit when the project is a git repository. */
  commit?: string;
  files: FileFact[];
  symbols: SymbolFact[];
  imports: ImportFact[];
  endpoints: EndpointFact[];
  outbound: OutboundCallFact[];
  llmClients: LlmClientFact[];
  llmCalls: LlmCallFact[];
  envVars: EnvVarFact[];
  secrets: SecretFact[];
  dangerous: DangerousCallFact[];
  errorHandling: ErrorHandlingFact[];
  performance: PerformanceFact[];
  accessibility: AccessibilityFact[];
  packages: PackageFact[];
  docs: DocFact[];
  ci: CiFact[];
  containers: ContainerFact[];
  migrations: MigrationFact[];
  apiSpecs: ApiSpecFact[];
  /** Module path aliases from tsconfig/jsconfig `paths` (e.g. `@/`, `~/`), not packages. */
  pathAliases: string[];
  /** Findings accepted on purpose in the repository (comments and `.recurrsiveignore`). */
  suppressions: SuppressionFact[];
  invalidSuppressions: InvalidSuppressionFact[];
  languages: Partial<Record<Language, number>>;
  frameworks: string[];
  aiProviders: LlmProvider[];
  stats: ProjectStats;
}
